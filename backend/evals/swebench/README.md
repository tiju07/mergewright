# SWE-bench Verified Mini

50 tasks (25 django, 25 sphinx) from SWE-bench Verified, about 5 GB of instance images. Scored by the
official harness; the baseline is mini-swe-agent with the same model and per-task budget.

## Where to run

An **x86_64 Linux** VM with Docker. The published instance images are amd64; Apple Silicon emulation
is slow and unsupported by the harness. Suggested: 8 vCPU, 32 GB RAM, 150 GB disk, Ubuntu 24.04.

```bash
git clone <this repo> && cd mergewright
make sandbox-images                    # builds the network/proxy images used by the sandbox
cd backend && uv sync --group evals
export ANTHROPIC_API_KEY=...           # never commit it
```

## Budget per task (identical for both agents)

`--max-cost 2.00 --max-steps 75 --max-wall 1800` for Mergewright; `agent.cost_limit=2.0`,
`agent.step_limit=75` for mini-swe-agent. Same model (`claude-sonnet-5-5` by default).

## Cost estimate (before any run)

Upper bounds from the budget caps; real spend is lower, and the pilot measures it.

| Run | Tasks | Worst case (cap) |
|---|---|---|
| Pilot: Mergewright + mini-swe-agent on tasks 0–9 | 20 | $40 |
| Full: Mergewright + mini-swe-agent | 100 | $200 |
| Ablations: no reproduce-first, no repo map, no compaction | 150 | $300 |
| **Everything** | 270 | **$540** |

After the pilot, `python -m evals.swebench.estimate` projects the full run from the measured mean
cost per task instead of the cap.

## Steps

```bash
# 1. Pilot (10 tasks each) - then stop and review cost and quality
uv run python -m evals.swebench.make_predictions --variant mergewright --slice 0:10
evals/swebench/run_harness.sh mergewright
evals/swebench/baseline_mini_swe_agent.sh 0:10
uv run python -m evals.swebench.estimate

# 2. Full run (the runner resumes: finished instances are skipped)
uv run python -m evals.swebench.make_predictions --variant mergewright
evals/swebench/run_harness.sh mergewright
evals/swebench/baseline_mini_swe_agent.sh

# 3. Ablations
uv run python -m evals.swebench.make_predictions --variant ablation-no-repro --no-reproduce-first
uv run python -m evals.swebench.make_predictions --variant ablation-no-repomap --no-repo-map
uv run python -m evals.swebench.make_predictions --variant ablation-no-compaction --no-compaction
for v in ablation-no-repro ablation-no-repomap ablation-no-compaction; do evals/swebench/run_harness.sh $v; done

# 4. Summaries and report
uv run python -m evals.swebench.summarize --variant mergewright --label Mergewright
uv run python -m evals.swebench.summarize --variant mini-swe-agent --label mini-swe-agent --source mini
uv run python -m evals.swebench.summarize --variant ablation-no-repro --label "No reproduce-first"
uv run python -m evals.swebench.summarize --variant ablation-no-repomap --label "No repo map"
uv run python -m evals.swebench.summarize --variant ablation-no-compaction --label "No compaction"
uv run python -m evals.report        # EVALS.md, results/summary.json, the /evals page data
```

## Method notes

- The sandbox is the instance image (`/testbed`, `testbed` conda env), with the production tools,
  limits and network isolation; its root filesystem is writable because the images need it.
- The runtime's full-suite gate is off: the Django suite doesn't fit the time budget, and the harness
  checks PASS_TO_PASS regressions. Reproduce-first stays on (except in its ablation).
- No hints: the agent sees `problem_statement` only, never `hints_text`, FAIL_TO_PASS or test patches.
- Reproduction tests are stripped from predictions so the harness's own test patch applies cleanly.
- Failure categories come from our run metrics and the harness's per-instance reports: couldn't
  reproduce, wrong fix, regression, budget, environment, no patch.

## Tear-down

Delete the VM. Locally: `docker image prune -a --filter "reference=swebench/*"` frees the images.
