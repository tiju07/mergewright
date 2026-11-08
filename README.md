# PatchPilot

A GitHub App that picks up a labelled issue, reproduces the bug with a failing test inside an isolated
sandbox, fixes it, and opens a draft PR with the evidence. It never merges.

> Status: phase 1 (scaffold). The full README, with architecture, eval results and an install guide,
> arrives in phase 6.

## Local stack

Requirements: Docker (with Compose v2), `uv`, `pnpm`, Node 24.

```bash
cp .env.example .env      # defaults boot the stack; GitHub/LLM keys are needed from phase 2-3
make up                   # builds sandbox images + all services, waits for health checks
open http://localhost:8080
```

| Service | Purpose | Local URL |
|---|---|---|
| caddy | TLS / reverse proxy (`/api`, `/github` → api, rest → web) | http://localhost:8080 |
| web | Next.js dashboard | via caddy |
| api | FastAPI | via caddy (`/health`, `/ready`) |
| worker | arq worker; drives sandboxes through the Docker daemon | n/a |
| postgres, redis | state, queue, pub/sub | 127.0.0.1:5433, 127.0.0.1:6380 |
| s3 | S3-compatible store for trajectories and patches (RustFS) | console http://localhost:9001 |
| pypi-proxy, npm-proxy | devpi / verdaccio: the only hosts a sandbox can reach | n/a |
| otel-collector, jaeger | traces | http://localhost:16687 |

`make help` lists all targets. GitHub App setup: [docs/github-app-setup.md](docs/github-app-setup.md).

## Sandbox network model

Sandboxes join only `patchpilot-sandbox`, a Docker `internal` network whose sole members are the two
package proxies. External DNS fails and there is no route off the bridge. The proxies also sit on
an egress network so they can reach PyPI and npm.
