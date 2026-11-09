#!/usr/bin/env bash
# Baseline: mini-swe-agent with the same model and the same per-task budget, same harness.
#   MODEL=claude-sonnet-5-5 MAX_COST=2.0 MAX_STEPS=75 evals/swebench/baseline_mini_swe_agent.sh [slice]
set -euo pipefail
slice="${1:-}"
out="../results/raw/swebench/mini-swe-agent"
mkdir -p "$out"
uvx --from "mini-swe-agent==2.4.6" mini-extra swebench \
  --subset MariusHobbhahn/swe-bench-verified-mini --split test ${slice:+--slice "$slice"} \
  --model "anthropic/${MODEL:-claude-sonnet-5-5}" --workers "${WORKERS:-4}" --output "$out" \
  -c swebench.yaml -c "agent.cost_limit=${MAX_COST:-2.0}" -c "agent.step_limit=${MAX_STEPS:-75}"
# mini-swe-agent writes preds.json in the harness's format.
"$(dirname "$0")/run_harness.sh" mini-swe-agent "$out/preds.json"
