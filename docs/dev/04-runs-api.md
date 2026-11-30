# 4. Runs, API and live updates

## Data model (`backend/app/models/__init__.py`, Alembic in `backend/alembic/versions/`)

| Table | Key points |
|---|---|
| `installations` | id = GitHub installation id; `suspended_at` |
| `repos` | id = GitHub repo id; `enabled`; `config` JSONB = `{raw, parsed, errors}` of the last `.agent.yml` read |
| `runs` | UUID; status; trigger; model; steps/tokens/cache reads/cost/wall time; reproduction + test evidence (`suite_summary` JSONB); `scanner_findings` JSONB; `patch_uri`, `trajectory_uri`; `pr_number/url`; `head_branch` + `status_comment_id` (follow-ups); `is_public` |
| `steps` | `(run_id, idx)` unique; kind `tool/thought_summary/system`; args; `output_preview` inline; `output_uri` for the full output |
| `users` | GitHub id, login, avatar |
| `eval_runs`, `eval_items` | reserved for importing eval history (the API reads committed result files today) |

Enums are stored as `VARCHAR + CHECK` (`_enum()`), so adding a status is an ordinary migration.
Migrations: `make revision m="…"` (autogenerate), applied by the `migrate` compose service on start.
The integration test runs `alembic check` to prove models and migrations haven't drifted.

## Run lifecycle

```
queued ──► starting ──► running ──► succeeded        (draft PR opened / follow-up pushed)
   │                        ├──────► failed           (setup, LLM error, loop, verification, crash)
   │                        ├──────► budget_exceeded  (steps, $, or wall time)
   │                        ├──────► blocked          (diff scanner)
   └────────────────────────┴──────► cancelled        (/agent stop or the dashboard button)
```

Active = `queued | starting | running` (`ACTIVE_RUN_STATUSES`); everything else is terminal
(`TERMINAL_STATUSES` in `runs/service.py`).

## The worker job (`app/runs/tasks.py::execute_run`)

1. Load the run; skip unless `queued` (so arq redelivery can't double-run; `max_tries = 1` anyway,
   because a run costs money and posts comments).
2. `starting` → installation token → `repos.get` (default branch) → `_fetch_context`: issue,
   human comments (bots and our app filtered out), review comments for follow-ups, `.agent.yml` from
   the contents API → `RepoConfig` + errors (posted as a comment, saved on `repos.config`).
3. Clone (outside the sandbox), `effective_budget()`, build the `SandboxSpec`, start the sandbox with
   the clone, `running`.
4. Run the `Agent` with `RunRecorder.on_step` (persist + stream) and `RunRecorder.is_cancelled`
   (Redis flag). The session comes from settings; in replay mode `replay_file()` picks
   `<LLM_REPLAY_DIR>/<owner>__<repo>__<issue>.jsonl` or `default.jsonl`.
5. `_finish`: upload patch and trajectory to object storage, then **`safety.decision.decide()`**:
   - `blocked` → "needs human review" comment with the blocking findings;
   - `open_pr` → Haiku narrative, push the branch (new `mergewright/issue-N-<short id>`, or the
     existing head for follow-ups), open the draft PR or comment "pushed a follow-up", comment the link;
   - `no_pr` → comment why (budget, cancel, failure) with the trajectory link.
6. Final status + all fields in one update, publish `done`, Prometheus counters/histograms.
7. A last-resort `except Exception` makes sure a crash still ends in `failed` with a comment and a
   `done` event; nothing is left "running" forever.

`RunRecorder.on_step` writes the full output to `runs/<id>/steps/<idx>.txt` when it differs from the
preview, inserts the `steps` row, updates `runs.steps/cost_usd` for the live meters, and publishes
`step` and `budget` events.

Other worker jobs: `process_webhook` (see [03](03-github.md)), `ping` (queue health),
`reap_sandboxes` (cron). Worker setup lives in `app/worker.py` (also starts the Prometheus endpoint on
`WORKER_METRICS_PORT`).

## Budgets and cancel

- `budgets.effective_budget(settings, config)`: `min()` of repo config and global settings for steps,
  cost and wall time.
- `budgets.spent_today(installation)`: sum of `runs.cost_usd` since UTC midnight.
- `cancel.request_cancel` sets `cancel:<run_id>` (24 h TTL); the loop checks it before every turn,
  so a cancel takes effect after the current step.

## API (`backend/app/api/`)

| Endpoint | Auth | Notes |
|---|---|---|
| `GET /api/runs?repo&status&q&cursor&limit` | optional | keyset pagination on `(created_at, id)`, base64 cursor; `q` matches title or `#number` |
| `GET /api/replays` | public | finished `is_public` runs |
| `GET /api/runs/{id}` | optional | `RunDetail`: includes effective budget and `can_cancel` |
| `GET /api/runs/{id}/steps?cursor&limit` | optional | `cursor` = last step idx |
| `GET /api/runs/{id}/steps/{idx}/output` | optional | full output as `text/plain` + `nosniff` |
| `GET /api/runs/{id}/patch` | optional | `text/x-diff` |
| `GET /api/runs/{id}/steps/stream?after=` | optional | SSE (below) |
| `POST /api/runs/{id}/cancel` | session + CSRF | allowed for whoever triggered it or anyone with write access |
| `GET /api/repos`, `PATCH /api/repos/{id}` | session (+ CSRF) | toggling needs write access on the repo |
| `GET /api/installs`, `GET /api/me` | session / optional | `me` also returns the install URL |
| `GET /api/evals/summary`, `/api/evals/{suite}/{variant}/items` | public | read `results/` files |
| `/health`, `/ready` (DB + Redis), `/metrics` | public | `/metrics` isn't routed through Caddy |

**Visibility** (`runs.py::visibility`): anonymous → `is_public` only; signed in → `is_public OR
repo_id IN accessible_repo_ids`. Every run-scoped endpoint goes through `_visible_run`, so a run you
can't see is a 404, not a 403.

Full outputs and patches are served **by the API**, not via signed object-storage URLs: visibility
rules apply, and the browser never needs cross-origin access to the bucket.

Response models live in `app/schemas/__init__.py`; they generate the OpenAPI schema the frontend's
typed client is built from (`make types`).

## Live updates (SSE)

Producer: the worker publishes JSON `{"event": …, "data": …}` on Redis channel `run:<id>`
(`service.publish`): `step`, `budget`, `status`, `done`.

`stream_steps` (`api/runs.py`):

1. **Subscribe first**, then read the backlog from Postgres (`steps.idx > after`), so nothing published
   in between is lost.
2. Send the backlog as `id: <idx>` / `event: step`, then the current `status`; if the run is already
   terminal, send `done` and close.
3. Forward live messages, dropping any `step` with `idx <= last sent` (the backlog/live overlap).
4. Every 15 s without messages: a `: heartbeat` comment, plus a DB check in case `done` was missed.
5. Resume: `after` query parameter or the standard `Last-Event-ID` header.

The browser side is in [06-frontend.md](06-frontend.md) (`lib/sse.ts`, `lib/hooks/use-run.ts`).

## Observability

- `app/telemetry.py`: structlog (console in dev, JSON otherwise) and an OTLP exporter when
  `OTEL_EXPORTER_OTLP_ENDPOINT` is set. FastAPI is auto-instrumented (health endpoints excluded); the
  agent adds `agent.run`, `gen_ai.chat` (model, token usage) and `execute_tool <name>` spans; the worker
  adds `run.execute`. Traces land in Jaeger (http://localhost:16687).
- Prometheus: `mergewright_webhooks_total{event,outcome}`, `mergewright_runs_total{status}`,
  `mergewright_run_cost_usd`, `mergewright_run_wall_seconds`.
