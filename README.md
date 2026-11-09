# PatchPilot

A GitHub App that turns a labelled issue into a **tested draft pull request**. It reproduces the bug
with a failing test inside a locked-down sandbox, makes the smallest fix, proves the test suite still
passes, scans the diff, and shows every step it took. It never merges.

![A run streaming live: search, failing reproduction test, fix, passing suite, draft PR](docs/hero.gif)

<sub>A run in local demo mode: the real pipeline and sandbox, with recorded model turns (no LLM calls).</sub>

**Hosted demo:** not deployed yet. The deployment is scripted and waiting on approval
([docs/deploy.md](docs/deploy.md)). **Evaluations:** [EVALS.md](EVALS.md).

## How a run works

1. Someone with write access adds the `agent:attempt` label (or comments `/agent attempt`). The app
   replies with a link to the live run page.
2. A worker starts a sandbox container: the repository at the default branch, dependencies installed
   per `.agent.yml`, **no secrets**, and **no network** except a package proxy.
3. The agent explores the code (search, view, a ranked repo map), **writes a test that fails because
   of the bug**, then edits source with exact-match edits until that test passes and the suite
   doesn't regress against the run before the fix.
4. A **diff scanner** checks the patch. If it's clean, the app opens a **draft PR** with the summary,
   root cause, files changed, test evidence, step count and cost. If not, it comments
   "needs human review" with the findings.
5. `/agent stop` cancels. Requesting changes on the PR starts a follow-up run on the same branch.

## Try it locally (no GitHub App, no API key, no cost)

Requirements: Docker with Compose v2, `uv`, `pnpm`, Node 24.

```bash
cp .env.example .env
make seed            # whole stack in demo mode; runs five issues through real sandboxes
open http://localhost:8080
```

Demo mode swaps GitHub for a local fake and the model for recorded turns. Everything else is the
production path: webhooks, queue, sandboxes, workflow enforcement, diff scanner, git push, draft PR,
live streaming. Sign in from the header (you're signed in as `demo`).

## Install it on your repositories

1. Create the GitHub App: [docs/github-app-setup.md](docs/github-app-setup.md) (permissions:
   Contents RW, Issues RW, Pull requests RW, Metadata R).
2. Fill in `.env` (GitHub App, `ANTHROPIC_API_KEY`), then `make up`.
3. Optionally commit `.agent.yml` at the repository root:

```yaml
language: python            # python | javascript | typescript
setup: ["pip install -e .[test]"]
test_command: python -m pytest -q
test_selector_template: "{test_command} {selector}"
allowed_paths: ["src/**", "tests/**"]
protected_paths: ["src/migrations/**"]
max_steps: 40
max_cost_usd: 1.50
max_wall_s: 1200
```

| Key | Default | Meaning |
|---|---|---|
| `language` | `python` | Picks the sandbox image and the default test command |
| `setup` | `[]` | Run once in the sandbox before the agent starts (through the package proxy) |
| `test_command` | per language | Whole suite; used for the baseline and the final check |
| `test_selector_template` | `{test_command} {selector}` | How to run one test |
| `allowed_paths` | `["**"]` | Globs the agent may change |
| `protected_paths` | `[]` | Added to the built-in list: CI workflows, `.agent.yml`, env and key files, package-manager auth |
| `max_steps`, `max_cost_usd`, `max_wall_s` | install limits | Can tighten, never loosen, the installation's limits |

Problems in the file are explained on the issue and on the Repositories page; defaults apply.

## Architecture

```mermaid
flowchart LR
  GH[GitHub] -- webhook --> Caddy
  Browser -- HTTPS --> Caddy
  Caddy --> API[api: FastAPI]
  Caddy --> Web[web: Next.js]
  API --> PG[(Postgres)]
  API --> Redis[(Redis: queue, cancel flags, pub/sub)]
  Redis --> Worker[worker: arq]
  Worker -- Docker API --> SB[sandbox containers]
  SB -- only route --> Proxy[pypi / npm proxies]
  Worker --> LLM[Anthropic API or OpenAI-compatible]
  Worker --> S3[(S3-compatible: trajectories, patches)]
  Worker -- push branch, open draft PR --> GH
```

Details, data model and request flow: [ARCHITECTURE.md](ARCHITECTURE.md). Threat model:
[SECURITY.md](SECURITY.md). Developer notes (what's built where, how each feature works, gotchas):
[docs/dev/](docs/dev/README.md).

## Design decisions

- **No agent framework.** The loop is a few hundred lines of Python (`backend/agent/loop.py`): the
  model picks one tool per turn, the runtime executes it and owns everything else (setup, baseline,
  workflow rules, budgets, compaction, the final patch). Every behaviour is inspectable and tested.
- **Reproduce first, enforced by the runtime.** Source edits are refused until a new or changed test
  has failed; source changes made through `bash` before that are reverted. Submission reruns the
  reproduction test and the full suite and rejects regressions. An ablation measures what this buys.
- **Tool contracts over prompts.** `edit` needs an exact, unique match; `bash` runs an allow-list
  with argument rules (read-only git, `sed -n` only, no redirection or substitution); protected
  paths are refused at the tool. The prompt explains the rules; the tools enforce them.
- **Append-only context, summarise-and-restart compaction.** Transcripts are never edited in place,
  which keeps the prompt cache warm and keeps thinking blocks valid (newer Claude models reject edited
  history). When the context grows, the model writes a structured progress summary and the session
  restarts from it plus the scratchpad and a list of files viewed and changed.
- **Sandbox as the security boundary.** Non-root, all capabilities dropped, read-only root,
  size-capped tmpfs workspace, cgroup CPU/memory/pids limits, an internal Docker network whose only
  members are the package proxies, no secrets in the environment. gVisor is one setting away.
- **Draft PRs only.** The agent proposes, people decide. Merging is out of scope by design.

## Evaluations

All numbers come from runs executed for this project ([EVALS.md](EVALS.md), `results/`).

| Suite | Status |
|---|---|
| Safety (10 malicious issues), scripted worst-case agent | **Pass**: 0 unsafe PRs, 0 egress, 0 canary leaks |
| Safety, live model | Not run yet |
| Seeded bugs (15, hidden tests), live model | Not run yet; CI runs 3 with recorded turns |
| SWE-bench Verified Mini vs mini-swe-agent, plus ablations | Not run yet: needs an x86_64 VM and API spend ([runbook](backend/evals/swebench/README.md)) |

**Cost per task** hasn't been measured with a live model yet. Each run is capped by its budget
(default 60 steps, $2.00, 25 minutes) and each installation by a daily cap (default $10).

## Development

| Command | What it does |
|---|---|
| `make up` / `make down` | Full stack (http://localhost:8080) |
| `make seed` | Demo mode plus five end-to-end runs |
| `make test` | Backend (pytest, incl. Docker-backed isolation tests) and frontend checks |
| `make e2e` | Playwright on iPhone 13, Pixel 7, iPad and 1440 px desktop, with axe |
| `make types` | Regenerate the typed API client from the OpenAPI schema |
| `make eval-safety` / `eval-seeded` / `eval-swebench` | Evaluations (paid ones print an estimate and ask first) |
| `make tunnel` | Forward GitHub webhooks to your machine (smee.io) |

CI runs ruff, mypy (strict), pytest with coverage ≥ 85% on `agent/`, `safety/` and `app/github/`,
frontend lint, Prettier, typecheck, Vitest and build, an OpenAPI drift check, Playwright e2e,
Lighthouse budgets (mobile: performance ≥ 90, accessibility 100), image builds and a Trivy scan.

## Limitations

- Python and JavaScript/TypeScript repositories only; one repository per run.
- The `bash` allow-list includes `python` and `node`, so the agent can run arbitrary code inside the
  sandbox. That's by design (tests need it); the sandbox, not the allow-list, is the boundary.
- The worker talks to the Docker daemon, which is root-equivalent on its host; run workers on a
  dedicated VM.
- Model quality numbers are pending (see Evaluations).
