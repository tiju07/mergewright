# 1. Agent core (`backend/agent/`)

The agent core is plain Python with **no imports from `app/`**, so the same code runs in the worker,
the CLI (`python -m agent.run`) and every eval harness.

| File | Owns |
|---|---|
| `loop.py` | `Agent` (the loop), `Issue`, `Budget`, `AgentOptions`, `StepEvent`, `RunOutcome` |
| `llm.py` | `LLMSession` protocol + `AnthropicSession`, `OpenAICompatSession`, `ReplaySession`, `RecordingSession` |
| `factory.py` | builds a session factory and a `SandboxSpec` from `app.config.Settings` |
| `tools/` | the seven tools + `registry.py` (contracts, validation, dispatch) |
| `workflow.py` | reproduce-first enforcement, path policy, `git_changes()` |
| `context.py` | output truncation, ANSI cleaning, working notes, files-viewed digest, compaction prompt |
| `repomap.py` | tree-sitter symbol outlines ranked against the issue |
| `testing.py` | parsing pytest / unittest(Django) / jest / vitest output; suite comparison |
| `sandbox.py` | containers ([02-sandbox.md](02-sandbox.md)) |
| `config.py` | `.agent.yml` model (`RepoConfig`) and parser with human-readable errors |
| `pricing.py` | per-model prices, `Usage`, `cost_usd`, `cost_without_cache` |
| `storage.py` | `LocalStore` / `S3Store` for trajectories, patches, full outputs |
| `prompts/` | `system.md` (cached, stable), `reproduce.md` (first user message), `pr_summary.md` |
| `run.py` | CLI entry point |

## The loop, step by step (`Agent.run` → `_run_inner`)

1. **Setup.** Each `config.setup` command runs in the sandbox (timeout `setup_timeout_s`). A failure
   ends the run as `failed` with the command output in `failure_reason`.
2. **Baseline.** `_baseline()` records `workflow.preexisting` (files already dirty, e.g. egg-info from
   `pip install -e .`, so they're never attributed to the agent), runs the full suite once and stores
   the parsed `TestRun` as `workflow.baseline`. Skipped when `AgentOptions.suite_check=False`
   (SWE-bench).
3. **Repo map.** `build_repo_map()` (if `options.repo_map`) produces a ranked outline.
4. **Session.** The factory gets `(cached_context, first_message, tool_specs)`. `cached_context` is
   `<repository_map>…</repository_map>` + the escaped issue block; `first_message` is
   `prompts/reproduce.md` filled with the test command, baseline summary, workflow rules and budget.
5. **Turn loop.** Each iteration:
   - stop if the cancel flag is set or a budget is exhausted (`_over_budget`: steps, $ or wall time);
   - `session.next_turn()` → `LLMTurn` (tool call or none, text, usage, model, stop reason);
   - cost is added with `pricing.cost_usd` using the model that actually served the turn;
   - refusal → `failed`; text → a `thought_summary` step; no tool call 3× in a row → `failed`;
   - the tool is dispatched through the registry, its result appended to the transcript (plus the
     working-notes block if it changed and a budget warning past 80%), and a `tool` step emitted;
   - `submit` accepted → `succeeded`;
   - the same failing call (tool + args, ignoring `notes`) 3 times within the last 8 failures →
     `failed: loop detected`;
   - if the last turn's prompt was larger than `compact_at_tokens` (default 90k) → compaction.
6. **Patch.** Whatever happened, `_patch()` stages everything except pre-existing paths and takes
   `git diff --cached --binary` from the sandbox.
7. **Hard deadline.** The whole thing runs inside `asyncio.timeout(max_wall_s + 120)` as a backstop.

Every step goes through `_emit`, which attaches a budget snapshot, appends to the in-memory
trajectory and calls `on_step` (the worker uses this to persist and stream; the CLI prints).

## LLM sessions (`llm.py`)

A session **owns its provider-specific transcript**. The loop only calls `next_turn`,
`add_tool_result`, `add_user_text`, `summarize`, `restart`.

`AnthropicSession` request shape (checked by `tests/test_llm.py`):

- `client.beta.messages.create` with `tool_choice={"type":"auto","disable_parallel_tool_use":true}`.
  Forced tool choice (`any`) is rejected by Sonnet/Opus 5.5, so one-tool-per-turn is asked for in the
  prompt and enforced by the loop (no tool → nudge, 3× → stop).
- `thinking={"type":"adaptive"}`, `output_config={"effort": "medium"}` (setting `LLM_EFFORT`).
- Prompt caching: `cache_control` on the system prompt block, on the first user block (repo map +
  issue), and top-level automatic caching for the growing tail.
- `fallbacks="default"` with beta `server-side-fallback-2026-07-01`: a safety-classifier decline is
  re-run server-side on Anthropic's recommended model. Cost then uses the serving model's price.
- **Append-only transcript.** Assistant content is stored verbatim (`model_dump`), thinking blocks
  included, and earlier turns are never edited. Two reasons: edits invalidate the prompt cache, and
  current Claude models reject replayed thinking blocks after a history edit. That's why working
  notes are *appended* to the latest user turn and why compaction restarts instead of trimming.

`OpenAICompatSession` speaks Chat Completions to any gateway (`OPENAI_COMPAT_BASE_URL`).
`ReplaySession` returns recorded turns from JSONL (`{"tool","input","text","usage","model","delay_ms"}`,
plus `{"summary": …}` lines for compaction). `RecordingSession` wraps a live session and writes that
format, so a real run can be turned into a CI fixture.

## Tools (`tools/`)

Every tool is a class with `name`, `description`, a Pydantic `Input` model (`extra="forbid"`) and
`async run(tc, args) -> ToolResult`. All inputs share an optional `notes` field: the model's working
scratchpad. `ToolRegistry.dispatch` validates input (errors go back to the model as tool errors),
updates notes, runs the tool and converts sandbox/file errors into tool errors, so a bad call never
crashes the run.

| Tool | Contract |
|---|---|
| `search(pattern, path_glob?, ignore_case?)` | ripgrep, 50 matches per file, output truncated |
| `view(path, start?, end?)` | numbered lines, ≤400 per call, lists directories, refuses binaries; records the range in `ContextState.viewed` |
| `bash(cmd, timeout_s?)` | allow-listed binaries + argument policy (below); after it runs, premature source changes are reverted |
| `edit(path, old_str, new_str)` | exact, unique match; errors say "not found" or "matches N times at lines …"; returns a numbered snippet |
| `create_file(path, content)` | refuses existing files (use `edit`) |
| `run_tests(selector?)` | runs `.agent.yml`'s command; detects a reproduction (below) |
| `submit(summary, root_cause)` | re-verifies, then ends the run |

**bash policy** (`command_policy_error`): command substitution, redirection, background jobs,
subshells and env assignments are refused; each pipeline segment's binary must be on
`ALLOWED_BINARIES`; `git` only read-only subcommands (no `-c`, no `--output`); `sed` only `-n` without
write/exec commands; `find` without `-exec/-delete`; `npm` limited subcommands; `pip` without index
flags. Refusals return exit code 126 and are never executed. This is defence in depth: `python` and
`node` are allowed, so the sandbox is the real boundary.

**Path policy** (`workflow.path_policy_error`): protected paths (built-in list in
`config.DEFAULT_PROTECTED_PATHS` + repo additions) and anything outside `allowed_paths` are refused at
`edit`/`create_file`, with messages starting `Refused:`.

## Reproduce-first (`workflow.py`, `run_tests.py`, `submit.py`)

- `Workflow.source_edit_error`: while `reproduced` is false, `edit`/`create_file` on a non-test path
  is refused. Test paths are recognised by `testing.is_test_path`.
- `run_tests(selector)` marks the issue **reproduced** only if the selector's file is a *new or
  changed* test file (from `git status`, minus pre-existing) **and** the run failed (not timed out,
  not "no tests collected"). It records `repro_selector` / `repro_path`.
- `bash` can't sneak around it: `revert_premature_source_changes` runs after every bash call and
  checks out (or deletes, if untracked) any changed source file while not yet reproduced.
- `submit` rejects: no changes; never reproduced; repro test still failing; suite regressed versus
  the baseline (new failing ids, or fewer tests ran than at baseline). Rejected submissions keep their
  evidence in `RunOutcome.suite_summary`.
- `AgentOptions(reproduce_first=False)` turns enforcement off for the ablation.

## Context management (`context.py`)

- `truncate`: keeps the head (40%) and tail (60%) of long outputs with an explicit
  `[N lines omitted]` marker; full output still goes to storage.
- `clean`: strips ANSI and control characters before the model sees output.
- `ContextState`: working notes (re-sent only when changed), files viewed with ranges, files changed,
  compaction count.
- **Compaction** (`Agent._compact`): `session.summarize(COMPACTION_INSTRUCTION)` asks for a
  structured summary using the *same* prefix and tools (so it reads from the cache), then
  `session.restart(first_message + summary + files digest + notes)`. The repo map and issue stay in
  the cached first block. Thinking blocks from before the summary are deliberately not carried over.

## Repo map (`repomap.py`)

1. `git ls-files` in the sandbox, filtered to `.py/.js/.jsx/.mjs/.ts/.tsx`, skipping vendored dirs,
   capped at 4000 files; contents fetched in one `tar` round trip (`Sandbox.archive_files`).
2. `extract_symbols` walks the tree-sitter syntax tree for classes, functions, methods, interfaces,
   type aliases, enums, decorated definitions and `const f = () =>` arrow functions (2 levels deep).
3. `rank`: `0.6 × BM25(issue tokens, path + identifier tokens)` + `0.3 × identifier overlap`
   (issue identifiers defined in or used by the file; path hits count) + `0.1 × git recency`
   (from the last 300 commits). Identifiers are split on `_` and camelCase.
4. `render` prints top files with their symbol signatures and line numbers until the character
   budget (12k) is used, then lists the remaining files by directory.

## Test output parsing (`testing.py`)

`parse_test_output` understands the pytest summary line + `FAILED/ERROR id` lines, unittest/Django
(`Ran N tests` + `FAILED (failures=…, errors=…)`, `FAIL: name (module.Class)`), jest (`Tests:` line,
`●` names) and vitest (`Tests` line, `×` names). A non-zero exit with no summary counts as one error
(crash during collection). `compare_suites` prefers per-test ids; it falls back to counts.

## `.agent.yml` (`config.py`)

`RepoConfig` with `extra="forbid"` so typos are caught. `parse_agent_yml` never raises: on any problem
it returns defaults plus readable messages (unknown key, wrong type, missing `{selector}`), which the
worker posts on the issue and the Repositories page shows. Budgets in the file can only tighten the
installation limits (`app/runs/budgets.py::effective_budget`).

## Adding a tool

1. Create `tools/<name>.py` with an `Input(ToolInput)` model and a `Tool` subclass.
2. Register it in `tools/registry.py::default_registry`.
3. Add an icon/description in `frontend/components/runs/step-meta.ts` (`TOOL_ICON`, `describeStep`).
4. Test it with `tests/fakes.py::FakeSandbox` (see `tests/test_agent_tools.py`).
5. If it can change files, route it through `path_policy_error` and `workflow.source_edit_error`.
