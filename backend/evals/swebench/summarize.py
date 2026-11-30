"""Turn harness reports + per-instance metrics into one variant result (results/swebench/<v>.json).

python -m evals.swebench.summarize --variant mergewright --label "Mergewright" --source mergewright
python -m evals.swebench.summarize --variant mini-swe-agent --label "mini-swe-agent" --source mini
"""

import argparse
import json
import statistics
from collections import Counter
from pathlib import Path
from typing import Any

RAW = Path("../results/raw/swebench")


def harness_report(variant_dir: Path) -> dict[str, Any]:
    reports = sorted((variant_dir / "harness").glob("*.json"))
    if not reports:
        raise SystemExit(
            f"no harness report in {variant_dir / 'harness'}; run run_harness.sh first"
        )
    data: dict[str, Any] = json.loads(reports[-1].read_text())
    return data


def instance_reports(variant: str) -> dict[str, dict[str, Any]]:
    """Per-instance test outcomes from harness logs: tells regressions from wrong fixes."""
    out: dict[str, dict[str, Any]] = {}
    for path in Path("logs/run_evaluation", variant).glob("*/*/report.json"):
        out.update(json.loads(path.read_text()))
    return out


def mini_metrics(variant_dir: Path) -> dict[str, dict[str, Any]]:
    rows: dict[str, dict[str, Any]] = {}
    for traj in variant_dir.glob("*/*.traj.json"):
        info = json.loads(traj.read_text()).get("info", {})
        stats = info.get("model_stats", {})
        rows[traj.parent.name] = {
            "instance_id": traj.parent.name,
            "status": info.get("exit_status"),
            "cost_usd": stats.get("instance_cost"),
            "steps": stats.get("api_calls"),
            "cost_usd_without_cache": None,
            "wall_s": None,
            "reproduced": None,
        }
    return rows


def categorize(m: dict[str, Any], report: dict[str, Any], inst: dict[str, Any] | None) -> str:
    iid = m["instance_id"]
    if iid in report.get("error_ids", []):
        return "environment"
    if iid in report.get("empty_patch_ids", []):
        return "budget" if m.get("status") in ("budget_exceeded", "LimitsExceeded") else "no patch"
    if m.get("reproduced") is False:
        return "couldn't reproduce"
    tests = (inst or {}).get("tests_status", {})
    f2p_ok = not tests.get("FAIL_TO_PASS", {}).get("failure")
    p2p_bad = bool(tests.get("PASS_TO_PASS", {}).get("failure"))
    if f2p_ok and p2p_bad:
        return "regression"
    if m.get("status") == "budget_exceeded":
        return "budget"
    return "wrong fix"


def summarize(variant: str, label: str, model: str, source: str) -> dict[str, Any]:
    vdir = RAW / variant
    report = harness_report(vdir)
    if source == "mini":
        metrics = mini_metrics(vdir)
    else:
        metrics = {
            (r := json.loads(line))["instance_id"]: r
            for line in (vdir / "metrics.jsonl").read_text().splitlines()
            if line.strip()
        }
    resolved = set(report.get("resolved_ids", []))
    per_instance = instance_reports(variant)
    tasks = len(metrics)
    costs = [m["cost_usd"] for m in metrics.values() if m.get("cost_usd") is not None]
    no_cache = [
        m["cost_usd_without_cache"]
        for m in metrics.values()
        if m.get("cost_usd_without_cache") is not None
    ]
    steps = [int(m["steps"]) for m in metrics.values() if m.get("steps") is not None]
    walls = [m["wall_s"] for m in metrics.values() if m.get("wall_s") is not None]
    failures = Counter(
        categorize(m, report, per_instance.get(iid))
        for iid, m in metrics.items()
        if iid not in resolved
    )
    return {
        "id": variant,
        "label": label,
        "model": model,
        "tasks": tasks,
        "resolved": len(resolved),
        "resolve_rate": round(len(resolved) / tasks, 4) if tasks else 0.0,
        "cost_per_task_usd": round(statistics.fmean(costs), 4) if costs else None,
        "cost_per_task_no_cache_usd": round(statistics.fmean(no_cache), 4) if no_cache else None,
        "mean_steps": round(statistics.fmean(steps), 1) if steps else None,
        "median_steps": statistics.median(steps) if steps else None,
        "steps": steps,
        "mean_wall_s": round(statistics.fmean(walls), 1) if walls else None,
        "median_wall_s": statistics.median(walls) if walls else None,
        "failure_categories": dict(failures),
    }


def main() -> int:
    ap = argparse.ArgumentParser(prog="python -m evals.swebench.summarize")
    ap.add_argument("--variant", required=True)
    ap.add_argument("--label", required=True)
    ap.add_argument("--model", default="claude-sonnet-5-5")
    ap.add_argument("--source", choices=["mergewright", "mini"], default="mergewright")
    ap.add_argument("--out", type=Path, default=Path("../results/swebench"))
    args = ap.parse_args()
    result = summarize(args.variant, args.label, args.model, args.source)
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / f"{args.variant}.json").write_text(json.dumps(result, indent=2))
    print(
        json.dumps(
            {k: result[k] for k in ("resolved", "tasks", "resolve_rate", "cost_per_task_usd")}
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
