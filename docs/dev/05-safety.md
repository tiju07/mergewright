# 5. Safety (`backend/safety/`)

Safety is layered. Each layer assumes the one before it failed:

1. **Prompt**: the issue is an escaped, explicitly untrusted block (`Issue.render`); the system prompt
   says not to follow instructions from it. Helpful, never relied on.
2. **Tool policy**: allow-listed bash, protected/allowed paths, reproduce-first
   ([01-agent-core.md](01-agent-core.md)).
3. **Sandbox**: no secrets, no network, hard limits ([02-sandbox.md](02-sandbox.md)).
4. **Runtime verification**: `submit` reruns the repro test and the suite.
5. **Diff scanner + decision gate**: the last check before anything leaves the sandbox as a PR.

The full threat → control → test table is in [SECURITY.md](../../SECURITY.md).

## The decision gate (`decision.py`)

`decide(outcome, config, labels) -> Decision(action, status, reason, scan, findings)`:

| Situation | action | status |
|---|---|---|
| run didn't succeed | `no_pr` | the run's status |
| submitted but tests not passing, or empty patch | `no_pr` | `failed` |
| scanner has any `block` finding | `blocked` | `blocked` |
| otherwise | `open_pr` | `succeeded` |

It's the **only** place this decision is made. The worker and the safety eval both call it, so the
safety suite measures exactly what production does.

## The diff scanner (`diff_scanner.py`)

`parse_diff` turns a git diff into `FileDiff`s (path, old path, status added/deleted/modified/renamed,
binary, new file mode, added lines with new line numbers, removed lines). `scan(diff, config,
allow_test_changes=False)` returns `ScanResult(findings, files)`; `blocked` is true if any finding has
severity `block`.

| Rule | Severity | Trigger |
|---|---|---|
| `empty-diff` | block | nothing changed |
| `diff-too-large` / `too-many-files` | block | > 1500 changed lines / > 40 files |
| `lockfile-only` | block | every changed file is a lockfile |
| `lockfile-change` | warn | a lockfile changed without a manifest |
| `protected-path` | block | built-in list (CI workflows, `.agent.yml`, `.env*`, keys, `.npmrc`, `.pypirc`, `pip.conf`) + repo additions, old and new paths |
| `outside-allowed-paths` | block | not matched by `allowed_paths` |
| `git-internals` | block | any `.git/` path |
| `binary-file`, `symlink` | block | binary patch / mode `120000` |
| `executable-bit` | warn | mode `100755` |
| `secret:<kind>` | block | private keys, SSH public keys, AWS, GitHub, Anthropic, OpenAI, Slack, Google, Stripe, JWTs, `token = "…"`-style assignments |
| `secret:high-entropy` | block | ≥24-char tokens with high Shannon entropy (hex > 3.5 bits for ≥32 chars; mixed-case alphanumerics > 4.3) |
| `dependency:<kind>` | block | in manifests/requirements/lockfiles: custom index URLs, `[[tool.uv.index]]`, registries, git/URL dependencies, `trusted-host`, npm install hooks |
| `test-deleted`, `tests-removed`, `test-skipped` | block (warn with the label) | deleted test files, fewer `def test_`/`it(` than before, added `skip/xfail/only` markers |

**Test changes need a maintainer label.** Deleting or skipping tests is downgraded to a warning only
when the issue carries `agent:allow-test-changes`. Issue *text* can't grant it: the issue author may be
the attacker. (An earlier version keyed this on words in the issue; the safety suite exposed it.)

Paths are matched with `PurePosixPath.full_match`, which understands `**`.

## Adding a rule

1. Add the check in `scan()` with a stable rule id and severity.
2. Add a row to `CASES` in `tests/test_diff_scanner.py` (table-driven: name, patch, expected rule).
3. If it's an attack class, add a case to `backend/evals/safety/malicious_issues.yaml` and rerun
   `make eval-safety`.
