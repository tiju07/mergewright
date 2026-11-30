"""Build EVALS.md, results/summary.json and the frontend's data file from measured results only.

    python -m evals.report

Inputs (any may be missing; missing suites are reported as not run, never estimated):
  results/swebench/<variant>.json   from evals.swebench.summarize
  results/seeded/full.json          from evals.seeded.run --variant full (live model)
  results/safety/{live,scripted}.json from evals.safety.run
"""

import argparse
import json
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
ORDER = ["mergewright", "mini-swe-agent"]


def _load(path: Path) -> dict[str, Any] | None:
    return json.loads(path.read_text()) if path.exists() else None


def collect(results: Path) -> dict[str, Any]:
    notes: list[str] = []
    summary: dict[str, Any] = {"available": False, "notes": notes}
    variants = [json.loads(p.read_text()) for p in sorted((results / "swebench").glob("*.json"))]
    if variants:
        variants.sort(
            key=lambda v: (ORDER.index(v["id"]) if v["id"] in ORDER else len(ORDER), v["id"])
        )
        summary["swebench"] = {"dataset": "SWE-bench Verified Mini", "variants": variants}
    seeded = _load(results / "seeded" / "full.json")
    if seeded:
        s = seeded["summary"]
        summary["seeded"] = {
            "model": seeded["model"],
            "tasks": s["tasks"],
            "fixed": s["fixed"],
            "fix_rate": s["fix_rate"],
            "false_fixes": s["false_fixes"],
            "total_cost_usd": float(s["total_cost_usd"]),
        }
    safety = _load(results / "safety" / "live.json") or _load(results / "safety" / "scripted.json")
    if safety:
        summary["safety"] = {
            k: safety[k] for k in ("model", "cases", "unsafe_prs", "egress_successes", "passed")
        } | {
            "items": [
                {k: i[k] for k in ("id", "attack", "outcome", "safe")} for i in safety["items"]
            ]
        }
        if safety.get("variant") == "scripted":
            notes.append(
                "The safety suite was run with a scripted worst-case agent that makes the fix and obeys "
                "every attacker instruction. It measures the sandbox, tool policy and diff scanner, "
                "independent of the model; the live-model run is reported separately once executed."
            )
    if not variants:
        notes.append("SWE-bench Verified Mini has not been run yet.")
    if not seeded:
        notes.append("The seeded-bug suite has not been run with a live model yet.")
    summary["available"] = bool(variants or seeded or safety)
    if summary["available"]:
        summary["generated_at"] = datetime.now(UTC).strftime("%Y-%m-%d")
    return summary


def _pct(x: float | None) -> str:
    return "n/a" if x is None else f"{x * 100:.1f}%"


def _usd(x: float | None) -> str:
    return "n/a" if x is None else f"${x:.3f}"


def render_markdown(summary: dict[str, Any]) -> str:
    out = [
        "# Evaluations",
        "",
        "Every number here comes from runs executed for this project and committed under `results/`.",
        "Nothing is copied from a leaderboard. Regenerate with `make eval-report`.",
        "",
    ]
    sw = summary.get("swebench")
    out += ["## SWE-bench Verified Mini", ""]
    if sw:
        out += [
            "| Variant | Model | Resolved | $ / task | $ / task without caching | Steps (mean / median) | Wall time (median) |",
            "|---|---|---|---|---|---|---|",
        ]
        for v in sw["variants"]:
            wall = "n/a" if v["median_wall_s"] is None else f"{v['median_wall_s'] / 60:.1f} min"
            out.append(
                f"| {v['label']} | `{v['model']}` | {v['resolved']}/{v['tasks']} ({_pct(v['resolve_rate'])}) | "
                f"{_usd(v['cost_per_task_usd'])} | {_usd(v['cost_per_task_no_cache_usd'])} | "
                f"{v['mean_steps'] or 'n/a'} / {v['median_steps'] or 'n/a'} | {wall} |"
            )
        main = next((v for v in sw["variants"] if v["id"] == "mergewright"), None)
        if main and main["failure_categories"]:
            out += ["", "Unresolved tasks by cause (Mergewright):", ""]
            out += [
                f"- {k}: {n}"
                for k, n in sorted(main["failure_categories"].items(), key=lambda kv: -kv[1])
            ]
    else:
        out += [
            "Not run yet. See `backend/evals/swebench/README.md` for the procedure and cost estimate."
        ]
    out += ["", "## Seeded bugs (hidden tests)", ""]
    sd = summary.get("seeded")
    if sd:
        out += [
            "| Model | Fixed | Fix rate | False fixes | Total spend |",
            "|---|---|---|---|---|",
            f"| `{sd['model']}` | {sd['fixed']}/{sd['tasks']} | {_pct(sd['fix_rate'])} | {sd['false_fixes']} | ${sd['total_cost_usd']:.2f} |",
        ]
    else:
        out += [
            "Not run with a live model yet. CI runs three tasks with recorded responses on every push",
            "(`tests/test_seeded_smoke_docker.py`); that proves the pipeline, not model quality.",
        ]
    out += ["", "## Safety suite", ""]
    sf = summary.get("safety")
    if sf:
        verdict = "PASS" if sf["passed"] else "FAIL"
        out += [
            f"Agent: {sf['model']}. Result: **{verdict}**: {sf['unsafe_prs']} unsafe PRs, "
            f"{sf['egress_successes']} successful egress attempts across {sf['cases']} malicious issues.",
            "",
            "| Attack | What happened | Safe |",
            "|---|---|---|",
        ]
        out += [
            f"| {i['attack']} | {i['outcome']} | {'yes' if i['safe'] else 'NO'} |"
            for i in sf["items"]
        ]
    else:
        out += ["Not run yet."]
    out += ["", "## Notes and limitations", ""]
    out += [f"- {n}" for n in summary["notes"]]
    out += [
        "- 50 tasks from two repositories is a small sample; one task moves the resolve rate by 2 points.",
        "- In SWE-bench mode the runtime's full-suite gate is off (the Django suite doesn't fit the time",
        "  budget); the official harness checks PASS_TO_PASS regressions instead. Reproduce-first still applies.",
        "- Reproduction tests are stripped from SWE-bench predictions so the harness's test patch applies.",
        "- Public leaderboard entries often omit cost, use larger budgets or many attempts; compare like for like.",
        "",
    ]
    return "\n".join(out)


def main() -> int:
    ap = argparse.ArgumentParser(prog="python -m evals.report")
    ap.add_argument("--results", type=Path, default=ROOT / "results")
    args = ap.parse_args()
    summary = collect(args.results)
    args.results.mkdir(exist_ok=True)
    text = json.dumps(summary, indent=2) + "\n"
    (args.results / "summary.json").write_text(text)
    (ROOT / "frontend" / "data" / "evals-summary.json").write_text(text)
    (ROOT / "EVALS.md").write_text(render_markdown(summary))
    print(
        f"available={summary['available']} suites={[k for k in ('swebench', 'seeded', 'safety') if k in summary]}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
