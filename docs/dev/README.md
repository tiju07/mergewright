# Developer notes

Internal notes for people working on Mergewright: what is built where, how each feature works, and
why it was built that way. The top-level [README](../../README.md), [ARCHITECTURE.md](../../ARCHITECTURE.md)
and [SECURITY.md](../../SECURITY.md) are the outward-facing summaries; these notes go one level deeper.

| # | Note | Read it when you need to… |
|---|---|---|
| 1 | [Agent core](01-agent-core.md) | change how the agent thinks, acts, or what tools it has |
| 2 | [Sandbox](02-sandbox.md) | touch container isolation, file IO or command execution |
| 3 | [GitHub integration](03-github.md) | work on webhooks, permissions, comments, PRs, sign-in |
| 4 | [Runs, API and live updates](04-runs-api.md) | change the run lifecycle, an endpoint, or SSE |
| 5 | [Safety](05-safety.md) | change what blocks a PR |
| 6 | [Frontend](06-frontend.md) | work on any page, the design tokens or the data layer |
| 7 | [Evaluations](07-evals.md) | run or extend the seeded, safety or SWE-bench suites |
| 8 | [Infrastructure, demo mode and deploy](08-infra.md) | touch compose, CI, the demo stack or production |
| 9 | [Testing](09-testing.md) | add or debug a test |
| 10 | [Gotchas and decisions](10-gotchas.md) | wonder "why is it done this odd way?" |

## The one-paragraph explanation

A maintainer labels a GitHub issue `agent:attempt`. GitHub sends a signed webhook to the **api**,
which verifies it and puts a job on a Redis queue. The **worker** picks it up, checks the person has
write access, creates a `runs` row, comments "on it", then clones the repo and starts a **sandbox**
container with no secrets and no network. The **agent loop** asks the model for one tool call at a
time (search, view, bash, edit, create_file, run_tests, submit) and runs each one in the sandbox under
policy. The runtime forces the order *reproduce → fix → verify*. When the model submits, the runtime
re-checks the tests, the **diff scanner** inspects the patch, and if it's clean the worker pushes a
branch and opens a **draft PR**. Every step is stored and streamed to the **web** dashboard over SSE.

## Repository map

```
backend/
  agent/            the agent core: loop, tools, sandbox, LLM sessions, repo map (no app imports)
  app/              FastAPI app + arq worker: GitHub, runs, API, auth, DB models
  safety/           diff scanner + the single PR decision gate
  evals/            seeded bugs, safety suite, SWE-bench tooling, report generator
  devtools/         fake GitHub, demo seeding, backup upload (never deployed as features)
  alembic/          DB migrations
  tests/            pytest suite (unit, integration with testcontainers, Docker-backed)
frontend/
  app/              Next.js routes (App Router)
  components/       layout/, runs/, evals/, marketing/, ui/ (shadcn)
  lib/              API client, SSE, ANSI, formatters, replay state machine, hooks
  tests/            unit/ (Vitest) and e2e/ (Playwright)
sandbox-images/     base images the agent runs inside (python, node)
deploy/             Caddy, devpi, verdaccio, OTel configs; VM provisioning/deploy/backup scripts
results/            committed eval results (source of truth for EVALS.md and /evals)
docs/               setup guides, deploy runbook, these notes, screenshots, hero GIF
```

## Running things

| Goal | Command |
|---|---|
| Whole stack, real mode (needs `.env` with GitHub App + API key) | `make up` → http://localhost:8080 |
| Whole stack, demo mode (fake GitHub, recorded LLM, $0) | `make seed` |
| One agent run from the terminal against a local repo | `cd backend && uv run python -m agent.run --repo <path> --issue-file issue.md [--replay turns.jsonl]` |
| Backend tests | `cd backend && uv run pytest` (Docker must be running) |
| Frontend checks | `cd frontend && pnpm lint && pnpm typecheck && pnpm test` |
| E2E | `make e2e` (starts demo mode first) |
| Regenerate the typed API client | `make types` |
| Stop everything | `make down` |

Ports on the host (all overridable in `.env`): 8080 web/API via Caddy, 5433 Postgres, 6380 Redis,
9000/9001 S3 + console, 16687 Jaeger.

## Glossary

| Term | Meaning |
|---|---|
| Run | One attempt at one issue. Row in `runs`; status machine in [04](04-runs-api.md). |
| Step | One event in a run: a tool call, a model "thought" text, or a runtime/system event. Row in `steps`. |
| Turn | One model request/response. A turn produces at most one tool call. |
| Repro test | The new/changed test the agent writes that fails before the fix. |
| Baseline | The full test suite result taken before the agent changes anything. |
| Replay | Recorded model turns played back instead of calling an LLM (`ReplaySession`). Used by CI, demo mode and the safety suite. |
| Demo mode | The real stack with a fake GitHub and replayed turns (`docker-compose.demo.yml`). |
| Decision gate | `safety/decision.py::decide`: the one function that says "open PR / blocked / no PR". |
