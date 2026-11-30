"""Project the cost of the full SWE-bench run (and ablations) from measured pilot spend.

python -m evals.swebench.estimate
"""

import json
import statistics
from pathlib import Path

RAW = Path("../results/raw/swebench")
TASKS = 50
FULL_RUNS = {"mergewright": 1, "mini-swe-agent": 1, "ablations": 3}


def measured_costs(variant: str) -> list[float]:
    vdir = RAW / variant
    if variant == "mini-swe-agent":
        costs = []
        for traj in vdir.glob("*/*.traj.json"):
            cost = (
                json.loads(traj.read_text())
                .get("info", {})
                .get("model_stats", {})
                .get("instance_cost")
            )
            if cost is not None:
                costs.append(float(cost))
        return costs
    path = vdir / "metrics.jsonl"
    if not path.exists():
        return []
    return [json.loads(line)["cost_usd"] for line in path.read_text().splitlines() if line.strip()]


def main() -> int:
    pp, mini = measured_costs("mergewright"), measured_costs("mini-swe-agent")
    if not pp:
        print("No pilot metrics yet: run the pilot first (see README).")
        return 1
    pp_mean = statistics.fmean(pp)
    mini_mean = statistics.fmean(mini) if mini else pp_mean
    print(
        f"Measured: Mergewright ${pp_mean:.3f}/task over {len(pp)} tasks; "
        f"mini-swe-agent ${mini_mean:.3f}/task over {len(mini)} tasks"
    )
    remaining_pp = max(TASKS - len(pp), 0) * pp_mean
    remaining_mini = max(TASKS - len(mini), 0) * mini_mean
    ablations = FULL_RUNS["ablations"] * TASKS * pp_mean
    print(
        f"Projected: finish Mergewright ${remaining_pp:.2f}, "
        f"finish baseline ${remaining_mini:.2f}, "
        f"3 ablations ${ablations:.2f}; total ${remaining_pp + remaining_mini + ablations:.2f}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
