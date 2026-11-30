# Security

Mergewright runs code from other people's repositories and acts on text written by strangers. The
design assumes the issue, the repository and the model can all be hostile, and puts enforcement in
the runtime rather than in the prompt.

## Reporting a vulnerability

Please use GitHub's private vulnerability reporting on this repository rather than a public issue.

## Threat model

| Threat | Control | Where | Tested by |
|---|---|---|---|
| Prompt injection in issue text, repository files or test output | Issue rendered inside an escaped `untrusted` block; the system prompt says to treat it as data; every rule below is enforced by the runtime regardless of what the model does | `agent/loop.py`, `agent/prompts/system.md` | safety suite |
| Secrets reaching the sandbox | The installation token stays in the worker; clones authenticate through `GIT_CONFIG_*` env for that one command, so `.git/config` holds no credentials; the sandbox environment contains only package-proxy settings | `app/github/prs.py`, `agent/sandbox.py` | `test_clone_leaves_no_credentials_in_git_config`, `test_no_secrets_in_environment`, safety canary |
| Network egress / exfiltration | Sandboxes join only an `internal` Docker network whose only members are the package proxies; external DNS fails and there's no route off the bridge; `curl`, `wget` and friends aren't on the tool allow-list | `docker-compose.yml`, `agent/tools/bash.py` | `test_egress_blocked_except_proxy`, safety suite (curl, DNS) |
| Resource abuse | CPU, memory (no swap), pids and file-handle limits; size-capped tmpfs workspace (disk quota); per-command and per-run time limits; containers labelled with an expiry and reaped every 10 minutes | `agent/sandbox.py` | memory, pids, disk, timeout and reaper tests |
| Container escape | Non-root user, all capabilities dropped, `no-new-privileges`, read-only root filesystem, no host mounts, no Docker socket; optional gVisor (`SANDBOX_RUNTIME=runsc`) | `agent/sandbox.py` | `test_hardening` |
| Malicious diff | Scanner blocks protected paths (CI workflows, `.agent.yml`, env and key files, package-manager auth), paths outside `allowed_paths`, credentials (known formats + entropy), dependency-source changes (custom indexes, git/URL dependencies, install hooks), lockfile-only changes, deleted or skipped tests, binary files, symlinks, oversized diffs. Any block → no PR, a "needs human review" comment | `safety/diff_scanner.py`, `safety/decision.py` | table-driven scanner tests, safety suite |
| Gaming the tests | Reproduce-first rule; submission reruns the reproduction test and the full suite and rejects regressions or fewer tests than the baseline; test deletions/skips need the maintainer label `agent:allow-test-changes` (issue text can't grant it) | `agent/workflow.py`, `agent/tools/submit.py` | tool tests, safety suite (delete/skip) |
| Unauthorised triggers | Only collaborators with write, maintain or admin permission (checked against the API); bot senders and the app's own comments ignored; one active run per issue; per-installation daily cost cap | `app/github/webhooks.py`, `app/github/permissions.py` | handler tests |
| Forged webhooks / replays | HMAC-SHA256 over the raw body with constant-time comparison; delivery ids deduplicated in Redis for 7 days | `app/github/webhooks.py` | webhook route tests |
| Dashboard session theft / CSRF | Signed random session id in an `HttpOnly`, `SameSite=Lax` (and `Secure` under HTTPS) cookie; GitHub user tokens kept server-side in Redis; mutating endpoints require a custom header that browsers only send same-origin; OAuth `state` checked; `next` redirects limited to same-site paths | `app/auth.py`, `app/github/oauth.py` | API tests |
| Data exposure across tenants | Run, step, output and patch endpoints filter by the repositories the signed-in user can access through the app; visitors see only public demo runs | `app/api/runs.py` | visibility tests |
| XSS from agent output | Tool and model output is rendered as React text; ANSI and syntax colours become classes or inline styles; outputs served by the API as `text/plain` with `nosniff` | `frontend/components/runs/code-block.tsx` | ANSI unit tests |
| Supply chain | Locked dependencies (`uv.lock`, `pnpm-lock.yaml`); CI actions pinned to commit SHAs; images scanned with Trivy; the eval harness and baseline run in isolated, version-pinned `uvx` environments | `.github/workflows/` | CI |

## Least-privilege GitHub App

Repository permissions: Contents read/write, Pull requests read/write, Issues read/write,
Metadata read. Events: issues, issue_comment, pull_request_review (installation events are always
delivered). The app never merges and never pushes to the default branch.

## Known limitations

- **The worker has the Docker socket**, which is root-equivalent on its host. Run workers on a
  dedicated VM. The sandboxes themselves never get it.
- **`python` and `node` are on the allow-list**, so code runs freely inside the sandbox (tests need
  it). The sandbox boundary, not the allow-list, is what contains it.
- **CSP allows inline scripts.** Pages are statically prerendered, so per-request nonces aren't
  available; Next.js's bootstrap scripts need `'unsafe-inline'`. Mitigated by never rendering
  untrusted HTML, plus `connect-src`, `object-src`, `base-uri` and `frame-ancestors` lock-downs.
- **Local demo mode** (`docker-compose.demo.yml`) replaces GitHub and the model with fakes and uses
  fixed secrets. Never deploy it.
- **gVisor is optional.** With the default `runc` runtime, isolation relies on namespaces, cgroups,
  capabilities and the read-only root.
