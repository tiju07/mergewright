# 2. Sandbox (`backend/agent/sandbox.py`)

One container per run, created by the worker through the Docker API. It's the security boundary for
everything the agent executes.

## What `Sandbox.start(spec, run_id, repo_dir)` creates

| Setting | Value | Why |
|---|---|---|
| user | `1000:1000` (`agent` in the images) | never root (SWE-bench images override to root) |
| `cap_drop` | `ALL`, plus `no-new-privileges` | no privilege escalation |
| `read_only` | true | the image can't be modified |
| tmpfs | `/workspace` (size = disk quota), `/home/agent`, `/tmp`, all `exec,nosuid` | the only writable places; the size cap is the disk quota |
| `network` | `mergewright-sandbox` only | an `internal` Docker network: its only members are the package proxies |
| limits | `nano_cpus`, `mem_limit` = `memswap_limit` (no swap), `pids_limit`, `nofile` ulimit | resource abuse |
| `init` | true | reaps zombie processes |
| `runtime` | `runc` or `runsc` (gVisor) | `SANDBOX_RUNTIME` |
| env | only `PIP_INDEX_URL`, `PIP_TRUSTED_HOST`, `NPM_CONFIG_REGISTRY`, `CI` | no secrets ever |
| labels | `mergewright.run_id`, `mergewright.expires_at` | the reaper uses them |
| command | `sleep <lifetime>` | container self-terminates even if the worker dies |

`SandboxSpec` holds all of this; `agent/factory.py::sandbox_spec_from_settings` builds it from
settings. `ensure_sandbox_network` creates the internal network if it's missing (CLI/tests) and
refuses to use a same-named network that isn't internal.

## File IO: why it uses exec instead of Docker's archive API

Docker's `put_archive` refuses containers with a read-only root filesystem (even when the target is a
writable tmpfs), and `get_archive` can't see tmpfs mounts at all. So:

- **Writes / uploads** (`_untar_sync`): build a tar in memory, start `tar -x -f - -C <dest>` via
  `exec_create(stdin=True)`, stream the tar into the exec socket, shut down the write side, wait for
  the exit code. Used for the initial repo upload and every `write_file`.
- **Reads** (`_read_sync`): `bash -c` script that exits 21 (directory), 44 (missing) or 27 (too big)
  before `cat`; stdout comes back raw through `exec_start(demux=True)` (`_exec_bytes`).
- **Bulk reads** (`archive_files`): a file list goes to `/tmp/.pp_list`, then `tar -c -T` streams
  every file to stdout in one round trip (used by the repo map).

## Command execution (`exec`)

Every command is wrapped as
`timeout -k 5 <t> bash -c '<cmd>' 2>&1 | head -c 2000000; exit ${PIPESTATUS[0]}`:

- `timeout` inside the container enforces the limit even if the orchestrator is gone; `-k 5` sends
  SIGKILL if SIGTERM is ignored. Exit 124/137 after the deadline → `timed_out=True`.
- `head -c` caps the output *inside* the container so a runaway process can't exhaust worker memory.
- Blocking Docker calls run in `asyncio.to_thread`.

## Paths

`_abs` / `relpath` normalise paths without touching the filesystem and raise `SandboxError` for
anything that escapes the workspace (`../../etc/passwd`). Tools always go through `relpath`.

## Cleanup

- `Sandbox.close()` force-removes the container and its anonymous volumes; callers use
  `try/finally`.
- `reap_expired()` removes any labelled container past `expires_at`. It runs on worker startup and
  every 10 minutes (arq cron in `app/worker.py`).

## Images (`sandbox-images/`)

- `python.Dockerfile`: python 3.13 slim + git + ripgrep + pytest, user `agent` (uid 1000),
  `/workspace` owned by it.
- `node.Dockerfile`: node 24 slim + git + ripgrep + python3, corepack, user `agent`.

Built by `make sandbox-images` (tags `mergewright-sandbox-{python,node}:latest`). In production the
deploy script pulls them from GHCR and retags them locally.

## Proven by

`tests/test_sandbox_docker.py` (real Docker): no secrets in env, DNS and raw-IP egress fail while the
proxy stub is reachable, hardening attributes, memory/pids/disk limits, timeout kill, file round trip,
path escapes, cleanup and the reaper, refusal of non-internal networks.
