# 8. Infrastructure, demo mode and deploy

## Compose stack (`docker-compose.yml`)

| Service | Image / build | Networks | Notes |
|---|---|---|---|
| caddy | `caddy:2.11.7` | edge | `deploy/caddy/Caddyfile`; `/api/*`, `/github/*`, `/health`, `/ready` → api, rest → web |
| web | `frontend/Dockerfile` (standalone Next) | edge | build args: product name, site URL, install URL |
| migrate | backend image | core | `alembic upgrade head`; api and worker wait for it |
| api | `backend/Dockerfile` | core, edge | uvicorn |
| worker | backend image | core | `arq app.worker.WorkerSettings`; **mounts the Docker socket** (+ `group_add: DOCKER_GID`) |
| postgres 16, redis 8 | official | core | host ports 5433/6380 (localhost only) |
| s3 | `rustfs/rustfs:1.0.3` | core | S3-compatible (MinIO no longer ships images) |
| pypi-proxy | `deploy/devpi/Dockerfile` | sandbox, egress | devpi mirror, read-only for users; 60 s upstream timeout |
| npm-proxy | `verdaccio/verdaccio:6.10.6` | sandbox, egress | mirror only, publishing disabled |
| otel-collector, jaeger | official | core | traces |

Networks: `edge` (public side), `core` (internal services), `egress` (proxies → internet) and
`sandbox` = **`mergewright-sandbox`, `internal: true`**: sandboxes join only this one, so the proxies
are the only reachable hosts and external DNS fails.

Backend image: one image for api, worker, migrate, the fake GitHub and the demo seeder; non-root user
`app`; includes git (clones happen in the worker). Secrets reach api/worker only via `.env` and the
read-only `./secrets` mount.

## Configuration (`backend/app/config.py`, `.env.example`)

`Settings` (pydantic-settings) is the single source; every key is in `.env.example` with comments.
GitHub settings are optional so the stack boots before the App exists. Notable switches:
`LLM_PROVIDER` (`anthropic` | `openai_compat` | `replay`), `SANDBOX_RUNTIME` (`runc` | `runsc`),
`GITHUB_*_URL` (point at fakes in demo/e2e), `ARTIFACTS_DIR` (local storage instead of S3).

## Demo mode (`docker-compose.demo.yml`, `make seed`)

The real stack with two substitutions:

- **fake GitHub** (`backend/devtools/fake_github.py`): a small FastAPI app implementing the REST and
  OAuth endpoints the app uses (tokens, permissions, issues, comments, labels, contents, pulls,
  reviews, OAuth authorize/token, `/user`, `/user/installations…`), with state seeded via
  `/_fake/reset` and persisted to the `demo-data` volume. The browser reaches it through Caddy at
  `/fakegh/*` (`deploy/caddy/Caddyfile.demo`); server-side calls go direct
  (`GITHUB_WEB_PUBLIC_URL` vs `GITHUB_WEB_URL`). Its OAuth "authorize" auto-approves as user `demo`.
- **replayed model turns** (`LLM_PROVIDER=replay`, `LLM_REPLAY_DIR=/demo/replays`); runs are labelled
  `recorded replay (no LLM)`.

`devtools/seed_demo.py` (the `seed` service) builds bare git remotes from the seeded fixtures under
`/demo/remotes`, copies replays (`<owner>__<repo>__<issue>.jsonl`), seeds fake GitHub state, sends a
signed `installation` webhook and then `issues.labeled` webhooks for five scenarios (three PRs, one
scanner block, one loop-detection failure). A sixth repo (`demo-org/live`) uses a slowed-down replay
(`delay_ms`) and is only triggered by e2e tests to watch streaming and cancel. Demo mode uses fixed
secrets: **never deploy it.**

## CI (`.github/workflows/ci.yml`)

All third-party actions are pinned to commit SHAs. Jobs:

- **backend**: `uv sync --frozen`, build the sandbox image, ruff (lint + format), mypy strict, pytest
  with coverage `--cov-fail-under=85` on `agent`, `safety`, `app.github` (Docker-backed tests run on
  the Ubuntu runner).
- **frontend**: lint, Prettier, typecheck, Vitest, build.
- **openapi-drift**: `make types` then `git diff --exit-code` on the generated client.
- **e2e**: `make seed`, wait for runs, Playwright (4 devices), Lighthouse CI; reports, screenshots and
  traces uploaded as artifacts.
- **images**: build every image, Trivy (fail on fixable HIGH/CRITICAL).
- **compose**: `docker compose up --wait` + smoke requests.

## Production (`docker-compose.prod.yml`, `deploy/`, `.github/workflows/deploy.yml`)

- Prod override: Caddy on 80/443 with automatic HTTPS (`SITE_ADDRESS`), GHCR images at `VERSION`,
  restart policies, **no other published ports**, Redis AOF.
- `deploy/provision.sh` (once, as root): Docker, optional gVisor, ufw (22/80/443), `mergewright` user,
  clone to `/opt/mergewright`, backup cron.
- `deploy/deploy.sh <tag>`: checkout tag, pull images, pull + retag the sandbox images,
  `up -d --wait`, prune old images.
- `deploy/backup.sh` (nightly 03:17 UTC): `pg_dump` custom format, 14-day retention, optional
  off-site upload (`devtools/upload_backup.py`, `BACKUP_S3_*`).
- Deploy workflow on `v*` tags: build amd64 images → GHCR → SSH `deploy.sh` (secrets
  `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS`; vars `DEPLOY_HOST`, `PUBLIC_BASE_URL`, `INSTALL_URL`).
- `make deploy | backup | destroy` (destroy asks you to type the host name). Full runbook incl.
  restore and tear-down: [docs/deploy.md](../deploy.md).

## Makefile

`make help` lists everything. Groups: stack (`up`, `down`, `logs`, `ps`, `migrate`, `revision`),
quality (`test`, `lint`, `types`), images (`sandbox-images`), local GitHub (`tunnel` via smee),
demo/e2e (`demo`, `seed`, `e2e`), evals (`eval-*`, paid ones ask first), ops (`deploy`, `backup`,
`destroy`).
