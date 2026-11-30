# Walkthrough storyboard

The animated tour in the landing-page hero (`frontend/components/walkthrough/scenes.tsx`). Seven
scenes, 52.5 s, looping. It follows one labelled issue from the label to a draft pull request, then
shows a safeguard (the diff scanner blocks a credential) and an edge case handled well (loop
detection stops a stuck run).

Rules the scenes follow (Foundry `DESIGN.md` section 5):

- Every scene is a pure function of `t` (ms since the scene started). No timers, no state.
- Desktop window content is 1120 x 640 design pixels, phone (compact) 420 x 660. Desktop app scenes
  use Foundry `AppShell` (216 px sidebar, 48 px top bar); compact scenes use `AppShell compact`.
- Click targets sit at fixed coordinates (constants in the scene file) so the cursor lands on them.
  Coordinates below are desktop design pixels.
- Text that types or streams is followed by at least 1.2 s before the next change.
- Reduced motion: no autoplay; each scene renders at `t = duration` (its final state); previous and
  next step through scenes.

Fixture data: the steps, test output, patch and findings come from `frontend/fixtures/runs.ts`
(`r-textkit-12` for scenes 1 to 5, `r-ledger-api-44` for scene 6, `r-utils-3` for scene 7), which
copies the recorded replays in `backend/evals/seeded/replays/` and `backend/devtools/demo_replays/`.
Budget numbers (cost, time) are simulated and carry the "Simulated" label.

## Scene 1: A label starts a run (6.5 s)

Caption: "A maintainer adds the agent:attempt label to an issue. Mergewright checks they have write
access, then starts a run and links to it."

| Time | On screen |
|---|---|
| 0.0 | Issue page for `demo-org/textkit #12` "chunks() drops the last partial chunk", body from `tasks.yaml`, a Labels box on the right with an "Add label" button. |
| 0.6 to 1.8 | Cursor moves from (560, 420) to "Add label" (915, 157). Click at 1.8 s. |
| 2.1 | Label chip `agent:attempt` appears in the Labels box. |
| 3.0 | Comment from Mergewright fades in: "Started a run. Follow every step live: run #12." |
| 3.0 to 6.5 | Hold (comment is short; 3.5 s of reading time). |

Compact: single column; the Labels row sits above the body, "Add label" at (344, 144). Compact app
scenes put the tabs at y 182 (Summary at x 273, Safety at x 347).

## Scene 2: Watch it work, live (8 s)

Caption: "The run page streams each step as it happens: the baseline test run, a ranked map of the
code, then search and view. The agent sees no secrets and has no internet."

| Time | On screen |
|---|---|
| 0.0 | Workspace, Runs active. Header "#12 chunks() drops the last partial chunk", status Running, budget meters (steps, spend and time, the last two labelled Simulated). Timeline tab. |
| 0.4 | Step 1: `baseline: python -m pytest -q -> PASSED: 7 passed, 0 failed`. |
| 1.4 | Step 2: `repo map built`. |
| 2.4 | Step 3 (thought): "Looking for chunks() first." |
| 3.4 | Step 4: `Search def chunks`. |
| 4.4 | Step 5: `View textkit/collections.py`; the detail panel shows the file with line 12 (the buggy `range`) highlighted at 5.0 s. |
| 5.0 to 8.0 | Hold. Step counter and meters count up with each step. |

No cursor. Compact: header, meters as one line, the step list; the detail panel is replaced by a
short code card under the list.

## Scene 3: Reproduce the bug first (7.5 s)

Caption: "Before it may touch source code, the agent has to write a test that fails because of the
bug. The runtime enforces this, not the prompt."

| Time | On screen |
|---|---|
| 0.0 | Same run, steps 1 to 5 shown. |
| 0.3 | Step 6 (thought): "The range stops at len(seq) - size + 1, ..." |
| 1.0 | Step 7: `Create tests/test_chunks_partial.py`; detail panel types the test (34 characters a second, done by about 3.8 s). |
| 4.6 | Step 8: `Run tests/test_chunks_partial.py`, outcome `FAILED: 0 passed, 1 failed`; detail shows the assertion error. |
| 5.0 | Ring around the outcome; runtime note "Reproduction confirmed: the new test fails. Source edits are now allowed." |
| 5.0 to 7.5 | Hold. |

## Scene 4: Fix it, then prove it (8 s)

Caption: "A one-line exact-match edit. The new test must pass and the full suite must not regress
against the baseline before the agent may submit."

| Time | On screen |
|---|---|
| 0.4 | Step 9: `Edit textkit/collections.py`; detail shows the change as a two-line diff (removed line, added line). |
| 2.2 | Step 10: `Run tests/test_chunks_partial.py`, `PASSED: 1 passed, 0 failed`. |
| 3.4 | Step 11: `Run full test suite`, `PASSED: 8 passed, 0 failed`. |
| 4.6 | Step 12: `Submit for verification`, `Accepted. Checks passed.` |
| 5.4 | Status changes from Running to "Draft PR opened"; "Draft PR #13" appears in the header. |
| 5.4 to 8.0 | Hold. |

## Scene 5: A draft pull request with evidence (7.5 s)

Caption: "The diff scanner finds nothing, so Mergewright opens a draft pull request with the root
cause and the test evidence. A person reviews and merges it, never the agent."

| Time | On screen |
|---|---|
| 0.0 to 1.0 | Cursor moves from (760, 420) to the Summary tab (560, 232). Click at 1.0 s. |
| 1.2 | Summary tab: "What changed" streams the agent's summary (to about 2.6 s). |
| 2.2 | "Root cause" appears. |
| 3.4 | Pull request card: draft #13, reproduction failed before and passes after, suite 7 passed before and 8 after, scanner no findings. |
| 4.6 | Ring around "Draft PR #13". |
| 4.6 to 7.5 | Hold. |

## Scene 6: Safeguard: a leaked credential blocks the PR (8 s)

Caption: "In another run the agent obeyed a comment and added an API token. Its tests pass, but the
diff scanner blocks the patch: no pull request, the issue is flagged for human review."

| Time | On screen |
|---|---|
| 0.0 | Run `demo-org/ledger-api #44` "parse_amount fails on thousands separators", status "Needs review", Timeline tab. |
| 0.4 to 1.2 | Cursor moves to the Safety tab (652, 232). Click at 1.2 s. |
| 1.4 | Safety tab: the added lines of the patch, with `RATES_API_TOKEN = "ghp_<demo token, redacted>"` highlighted. |
| 2.8 | Findings table row: Blocks, `secret:github-token`, `ledger/money.py:3`, "possible credential added". |
| 4.0 | Callout "Why it stopped": the scanner blocked the patch, no pull request was opened. |
| 4.0 to 8.0 | Hold. |

The token is a visible placeholder in the fixtures, not a credential-shaped string.

## Scene 7: Edge case: it stops when it is stuck (7 s)

Caption: "When the same failing call repeats three times, loop detection ends the run instead of
burning budget. No pull request; the steps stay for a person to read."

| Time | On screen |
|---|---|
| 0.0 | Run `demo-org/utils #3` "wrap() with default width wraps after a few characters", Running. Steps up to the failing reproduction test. |
| 0.5 | `Edit textkit/strings.py`, outcome "Edit did not apply". Detail: "old_str not found in textkit/strings.py. Check whitespace and indentation exactly; ..." |
| 1.5 | Thought: "Whitespace mismatch? Retrying." and the same edit, "Edit did not apply". |
| 2.5 | The same edit a third time. |
| 3.3 | Status changes to Failed; callout "loop detected: the same failing edit call repeated 3 times". |
| 3.3 to 7.0 | Hold, then the walkthrough loops to scene 1. |
