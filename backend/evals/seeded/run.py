"""Run the seeded-bug suite and verify each patch against its hidden test.

    python -m evals.seeded.run --variant full                       # live model (costs money)
    python -m evals.seeded.run --variant replay --replay-dir evals/seeded/replays   # free

A task is *fixed* when the agent's patch makes the hidden test pass. A *false fix* is a run whose
own checks passed (repro test + suite) while the hidden test still fails.
"""

import argparse
import asyncio
import json
import shlex
import tempfile
from dataclasses import asdict, dataclass
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any

from agent.config import parse_agent_yml
from agent.factory import sandbox_spec_from_settings, session_factory_from_settings
from agent.loop import Agent, AgentOptions, Budget, Issue, RunOutcome
from agent.sandbox import Sandbox, ensure_sandbox_network
from app.config import Settings, get_settings
from evals.seeded.seed_bugs import Task, load_tasks, materialize

IMAGE = "mergewright-sandbox-python:latest"


@dataclass(slots=True)
class ItemResult:
    instance_id: str
    category: str
    status: str
    failure_reason: str | None
    reproduced: bool
    agent_checks_passed: bool | None
    hidden_passed: bool
    false_fix: bool
    steps: int
    cost_usd: str
    wall_s: float


async def hidden_test_passes(s: Settings, repo_dir: Path, task: Task, patch: str) -> bool:
    if not patch.strip():
        return False
    spec = sandbox_spec_from_settings(s, image=IMAGE, lifetime_s=600)
    sb = await Sandbox.start(spec, run_id=f"verify-{task.id}", repo_dir=repo_dir)
    try:
        await sb.write_file(".pp_patch.diff", patch.encode())
        applied = await sb.exec("git apply --whitespace=nowarn .pp_patch.diff && rm .pp_patch.diff")
        if applied.exit_code != 0:
            return False
        await sb.write_file(task.hidden_dest, task.hidden_test_path.read_bytes())
        res = await sb.exec(
            f"python -m pytest -q -p no:cacheprovider {shlex.quote(task.hidden_dest)}"
        )
        return res.exit_code == 0
    finally:
        await sb.close()


async def run_task(
    s: Settings,
    task: Task,
    work: Path,
    *,
    opts: AgentOptions,
    budget: Budget,
    replay: Path | None,
    model: str | None,
) -> tuple[ItemResult, RunOutcome]:
    repo_dir = materialize(task, work)
    config, _ = parse_agent_yml((repo_dir / ".agent.yml").read_text())
    spec = sandbox_spec_from_settings(s, image=IMAGE, lifetime_s=budget.max_wall_s + 600)
    sb = await Sandbox.start(spec, run_id=f"seeded-{task.id}", repo_dir=repo_dir)
    try:
        outcome = await Agent(
            sandbox=sb,
            config=config,
            issue=Issue(task.title, task.body),
            session_factory=session_factory_from_settings(s, model=model, replay_path=replay),
            budget=budget,
            options=opts,
        ).run()
    finally:
        await sb.close()
    hidden = await hidden_test_passes(s, repo_dir, task, outcome.patch)
    checks = bool(outcome.tests_passed) and outcome.status == "succeeded"
    item = ItemResult(
        instance_id=task.id,
        category=task.category,
        status=outcome.status,
        failure_reason=outcome.failure_reason,
        reproduced=outcome.reproduced,
        agent_checks_passed=outcome.tests_passed,
        hidden_passed=hidden,
        false_fix=checks and not hidden,
        steps=outcome.steps,
        cost_usd=str(outcome.cost_usd.quantize(Decimal("0.0001"))),
        wall_s=outcome.wall_s,
    )
    return item, outcome


def summarize(items: list[ItemResult]) -> dict[str, Any]:
    n = len(items)
    fixed = sum(i.hidden_passed for i in items)
    costs = [Decimal(i.cost_usd) for i in items]
    return {
        "tasks": n,
        "fixed": fixed,
        "fix_rate": round(fixed / n, 4) if n else None,
        "false_fixes": sum(i.false_fix for i in items),
        "reproduced": sum(i.reproduced for i in items),
        "total_cost_usd": str(sum(costs, Decimal(0))),
        "mean_steps": round(sum(i.steps for i in items) / n, 2) if n else None,
    }


async def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python -m evals.seeded.run")
    ap.add_argument("--variant", required=True)
    ap.add_argument("--tasks", help="comma-separated task ids (default: all)")
    ap.add_argument("--replay-dir", type=Path)
    ap.add_argument("--model")
    ap.add_argument("--out", type=Path, default=Path("../results/seeded"))
    ap.add_argument("--no-reproduce-first", action="store_true")
    ap.add_argument("--no-repo-map", action="store_true")
    ap.add_argument("--no-compaction", action="store_true")
    args = ap.parse_args(argv)

    s = get_settings()
    ensure_sandbox_network(s.sandbox_network)
    tasks = load_tasks()
    if args.tasks:
        wanted = set(args.tasks.split(","))
        tasks = [t for t in tasks if t.id in wanted]
    if args.replay_dir:
        tasks = [t for t in tasks if (args.replay_dir / f"{t.id}.jsonl").exists()]
    opts = AgentOptions(
        reproduce_first=not args.no_reproduce_first,
        repo_map=not args.no_repo_map,
        compaction=not args.no_compaction,
    )
    budget = Budget(s.max_steps, s.max_cost_usd, s.max_wall_seconds)
    items: list[ItemResult] = []
    started = datetime.now(UTC)
    with tempfile.TemporaryDirectory(prefix="seeded-") as tmp:
        for task in tasks:
            replay = args.replay_dir / f"{task.id}.jsonl" if args.replay_dir else None
            item, _ = await run_task(
                s, task, Path(tmp), opts=opts, budget=budget, replay=replay, model=args.model
            )
            items.append(item)
            print(json.dumps(asdict(item)))
    result = {
        "suite": "seeded",
        "variant": args.variant,
        "model": "replay (scripted, no LLM)"
        if args.replay_dir
        else (args.model or s.llm_model_agent),
        "started_at": started.isoformat(),
        "finished_at": datetime.now(UTC).isoformat(),
        "summary": summarize(items),
        "items": [asdict(i) for i in items],
    }
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / f"{args.variant}.json").write_text(json.dumps(result, indent=2))
    print(json.dumps(result["summary"]))
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
