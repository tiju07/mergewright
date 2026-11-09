# 9. Testing

## Backend (`backend/tests/`, `uv run pytest`)

Docker must be running: some tests start containers (testcontainers for Postgres/Redis/RustFS, and
real sandboxes). Markers: `docker` for those that need a daemon.

### Fixtures and fakes

- `conftest.py`
  - `pg_url` (session): Postgres 16 container, `alembic upgrade head`, then `alembic check` (models
    and migrations agree).
  - `redis_url` (session): Redis 8 container.
  - `fake_github` (session): the devtools fake GitHub app, in process.
  - `app_env` (session): generates an RSA key for the App, sets every env var, clears the cached
    settings/engine/redis/store, and calls `set_http_transport(ASGITransport(fake_github))`.
  - `clean`: truncates tables, flushes Redis, clears cached installation tokens, gives a fresh
    `FakeState` (seed it with `permissions`, `issues`, `users`, `user_repos`).
  - `EnqueueRecorder`: stands in for arq.
- `fakes.py::FakeSandbox`: in-memory files + an `exec` handler; derives `git status --porcelain`
  from changed files, so workflow logic is testable without Docker.
- `github_payloads.py`: minimal webhook payloads.

Use `httpx2.AsyncClient(transport=ASGITransport(app))` for API tests, not FastAPI's `TestClient`:
`TestClient` runs the app on another event loop, which breaks the cached Redis/DB pools.

### What covers what

| Area | Tests |
|---|---|
| Tools, allow-list, workflow | `test_agent_tools.py`, `test_bash_policy.py` |
| Loop stop conditions, compaction, budgets | `test_loop.py` |
| LLM request shapes, append-only history, replay/recording | `test_llm.py` (httpx2 `MockTransport`) |
| Test-output parsing, suite comparison | `test_testing.py` |
| Truncation, ANSI, notes | `test_context.py` |
| `.agent.yml` | `test_agent_config.py`; settings in `test_config.py` |
| Repo map | `test_repomap.py`; pricing in `test_pricing.py` |
| Sandbox isolation (Docker) | `test_sandbox_docker.py` |
| Seeded benchmark integrity / CI smoke | `test_seeded_tasks.py`, `test_seeded_smoke_docker.py` |
| Diff scanner (table-driven) | `test_diff_scanner.py` |
| Webhook route (signature, dedupe) | `test_github_webhook_route.py` |
| Event handlers (permissions, caps, races, installs, follow-ups) | `test_github_handlers.py` |
| API, visibility, pagination, SSE, cancel, OAuth, repos, evals | `test_api.py` |
| App auth, permissions, comment escaping | `test_app_auth.py` |
| Storage (local + RustFS) | `test_storage.py` |
| Whole worker path in Docker (draft PR, scanner block, cancel, no creds in clone) | `test_execute_run_docker.py` |
| Eval tooling (patch stripping, summarise, report) | `test_eval_tooling.py` |
| DB constraints | `test_integration_db.py` |

`test_execute_run_docker.py` is the best single test to read: it builds a bare git remote from a
seeded task, points `GITHUB_GIT_URL` at it, uses a replay, runs `execute_run` and asserts on the pushed
branch, the PR body, the comments and the stored steps.

## Frontend (`frontend/tests/`)

- `pnpm test`: Vitest units for `lib/` (SSE, ANSI, formatters, replay).
- `pnpm e2e` / `make e2e`: Playwright against the demo stack. `helpers.ts` has `signIn`,
  `openRun` (search, then open newest match), `triggerLiveRun` (signs a webhook like GitHub would),
  `expectAccessible` (waits for finite animations to finish, then axe) and `expectNoHorizontalScroll`.
- `pnpm lhci`: Lighthouse budgets (needs the stack running; `CHROME_PATH` can point at Playwright's
  Chromium).

## Writing a new test: quick guide

- Pure logic → unit test with no fixtures.
- Touches tools/workflow → `FakeSandbox`.
- Touches DB/Redis/GitHub → depend on `clean` and seed `FakeState`.
- Needs real isolation or git → mark `docker` and follow `test_execute_run_docker.py`.
- Recording a real model run for a deterministic test: wrap the session with `RecordingSession`
  (`python -m agent.run --record turns.jsonl`) and replay it with `--replay`.
