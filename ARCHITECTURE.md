# Architecture

## Components

| Service | Code | Role |
|---|---|---|
| caddy | `deploy/caddy/Caddyfile` | TLS (automatic HTTPS in production), routes `/api`, `/github`, `/health` to the API and everything else to the web app |
| web | `frontend/` | Next.js 16 dashboard: landing, replays, runs, run detail, repositories, evals |
| api | `backend/app/` | FastAPI: GitHub webhooks, OAuth sign-in, runs API with SSE, repositories, evals |
| worker | `backend/app/worker.py`, `backend/app/runs/tasks.py` | arq jobs: webhook handling and runs; drives sandboxes through the Docker API |
| agent core | `backend/agent/` | Loop, tools, sandbox manager, repo map, LLM sessions. No dependency on the app; also used by the CLI and evals |
| safety | `backend/safety/` | Diff scanner and the single PR decision gate |
| postgres | | installations, repositories, runs, steps, users, eval runs |
| redis | | job queue, webhook delivery dedupe, cancel flags, sessions, live step pub/sub |
| s3 (RustFS) | `backend/agent/storage.py` | trajectories, patches, full tool outputs |
| pypi-proxy, npm-proxy | `deploy/devpi`, `deploy/verdaccio` | the only hosts a sandbox can reach |
| otel-collector, jaeger | `deploy/otel` | traces: one span per run, LLM call and tool call |

## From label to draft PR

```mermaid
sequenceDiagram
  participant GH as GitHub
  participant API as api
  participant R as Redis
  participant W as worker
  participant SB as sandbox
  participant LLM as model API
  GH->>API: issues.labeled (signed webhook)
  API->>API: verify HMAC, dedupe delivery id
  API->>R: enqueue process_webhook
  API-->>GH: 202 (well under a second)
  R->>W: process_webhook
  W->>GH: collaborator permission? (write/maintain/admin)
  W->>W: daily cost cap, one active run per issue (DB unique index)
  W->>GH: comment "on it" + run link
  W->>R: enqueue execute_run
  R->>W: execute_run
  W->>GH: issue, comments, .agent.yml
  W->>W: git clone (token via GIT_CONFIG_* env, never stored)
  W->>SB: start container, copy repo in (no .git credentials, no secrets)
  loop until submit, budget, loop detection or cancel
    W->>LLM: transcript (cached system prompt + repo map + issue)
    LLM-->>W: one tool call
    W->>SB: run the tool under policy
    W->>R: publish step (SSE to browsers)
  end
  W->>SB: git diff
  W->>W: diff scanner, PR decision
  W->>GH: push branch, open draft PR, comment
```

## Agent loop (`backend/agent/loop.py`)

- **Setup and baseline.** Runs `.agent.yml` setup commands, records pre-existing working-tree
  changes, runs the full suite once and keeps the failing test ids as the baseline.
- **Turn.** The session sends the transcript; the model returns one tool call (Anthropic
  `tool_choice: auto` with parallel tool use disabled, because the current models reject forced tool
  choice). The registry validates the arguments with Pydantic, applies policy, runs the tool in the
  sandbox with a timeout, truncates output (head + tail + "N lines omitted") and stores the full
  output in object storage.
- **Stop conditions.** `submit` accepted; step, cost or wall-time budget; three identical failing
  calls (loop detection); three turns without a tool call; a refusal; the cancel flag.
- **Workflow.** `agent/workflow.py` refuses source edits until a new or changed test fails, reverts
  premature source changes made through `bash`, and `submit` reruns the reproduction test and the
  suite. Off switches exist for ablations.
- **Context.** System prompt and repo map + issue are cache breakpoints; the conversation tail uses
  automatic caching. The transcript is append-only. Compaction asks the model for a structured
  summary (with the same prefix, so it reads from cache) and restarts the session from it, the
  working-notes scratchpad and a digest of files viewed and changed.
- **Repo map.** tree-sitter symbol outlines for Python/JS/TS files, ranked by
  0.6 · BM25(issue, path + identifiers) + 0.3 · identifier overlap + 0.1 · git recency, rendered
  within a character budget.

## Data model

```mermaid
erDiagram
  installations ||--o{ repos : has
  repos ||--o{ runs : has
  runs ||--o{ steps : has
  eval_runs ||--o{ eval_items : has
  users
```

`runs` carries status, model, budgets used (steps, tokens, cache reads, cost, wall time),
reproduction and test evidence, scanner findings, artifact URIs and the PR. A partial unique index on
`(repo_id, issue_number) WHERE status IN ('queued','starting','running')` enforces one active run per
issue. `steps` store a preview inline and the full output in object storage.

## Live updates

Each step is written to Postgres, its full output to object storage, and a JSON event is published
on `run:<id>`. `GET /api/runs/{id}/steps/stream` subscribes first, then replays the backlog from
Postgres after the client's last id (`?after=` or `Last-Event-ID`), then forwards live events with
heartbeats; duplicates are dropped by step index. The browser parses the stream from `fetch`
(`frontend/lib/sse.ts`) and reconnects with backoff, resuming from the last id.

## Frontend

Pages are statically prerendered except run detail (streamed). Data comes from a typed client
generated from the API's OpenAPI schema (`make types`; CI fails on drift) through TanStack Query.
Long lists (runs, steps) are virtualised. Shiki, the diff viewer and charts load on demand. Tool and
model output is rendered as text (ANSI colours become classes, syntax colours inline styles): no HTML
from the agent ever reaches the DOM.

## Evaluation harness

The agent core runs unchanged in three harnesses: the CLI (`python -m agent.run`), the seeded-bug and
safety suites (`backend/evals/`), and SWE-bench, where the sandbox is the task's official instance
image. All three share `safety/decision.py` with the worker, so what's measured is what ships.
