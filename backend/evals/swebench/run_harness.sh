#!/usr/bin/env bash
# Score predictions with the official SWE-bench harness (x86_64 Linux + Docker).
#   evals/swebench/run_harness.sh <variant> [predictions-file]
set -euo pipefail
variant="${1:?usage: run_harness.sh <variant> [predictions]}"
preds="${2:-../results/raw/swebench/${variant}/predictions.jsonl}"
report_dir="../results/raw/swebench/${variant}/harness"
mkdir -p "$report_dir"
# Pinned harness version, isolated from the app's dependencies.
uvx --from "swebench==5.0.2" swebench eval MariusHobbhahn/swe-bench-verified-mini \
  --split test --predictions "$preds" --run-id "$variant" --workers "${WORKERS:-4}" \
  --timeout 1800 --report-dir "$report_dir"
echo "Harness report written to $report_dir"
