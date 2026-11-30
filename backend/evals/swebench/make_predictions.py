"""Run Mergewright on SWE-bench Verified Mini and write standard predictions.

    python -m evals.swebench.make_predictions --variant mergewright --slice 0:10      # pilot
    python -m evals.swebench.make_predictions --variant ablation-no-repro --no-reproduce-first
    python -m evals.swebench.make_predictions --dry-run                              # free check

The sandbox *is* the instance image (repo at /testbed, dependencies installed in the `testbed`
conda env), with the same tools and limits as production but a writable root (the images need
it). Must run on x86_64 Linux: the published images are amd64.
"""

import argparse
import asyncio
import json
import platform
import time
from dataclasses import asdict
from decimal import Decimal
from pathlib import Path
from typing import Any

import docker
from docker.errors import ImageNotFound

from agent.config import RepoConfig
from agent.factory import sandbox_spec_from_settings, session_factory_from_settings
from agent.loop import Agent, AgentOptions, Budget, Issue
from agent.sandbox import Sandbox, ensure_sandbox_network
from agent.testing import is_test_path
from app.config import get_settings

DATASET = "MariusHobbhahn/swe-bench-verified-mini"
CONDA_PATH = (
    "/opt/miniconda3/envs/testbed/bin:/opt/miniconda3/bin:"
    "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
)
# Our own test commands, chosen per repository without looking at the task's tests.
TEST_COMMANDS = {
    "django/django": "./tests/runtests.py --verbosity 2 --settings=test_sqlite --parallel 1",
    "sphinx-doc/sphinx": "python -m pytest -rA -p no:cacheprovider -q",
}


def image_name(instance_id: str) -> str:
    return (
        f"docker.io/swebench/sweb.eval.x86_64.{instance_id.replace('__', '_1776_')}:latest".lower()
    )


def strip_test_changes(patch: str) -> str:
    """Drop edits to test files (our reproduction tests): the harness applies its own test patch,
    and edits to the same files would make it fail to apply."""
    blocks = patch.split("diff --git ")
    keep = [b for b in blocks[1:] if not is_test_path(b.split(" b/", 1)[-1].split("\n", 1)[0])]
    return "".join(f"diff --git {b}" for b in keep)


def load_instances(slice_spec: str | None, ids: list[str] | None) -> list[dict[str, Any]]:
    from datasets import load_dataset  # heavy import, only needed here

    rows = [dict(r) for r in load_dataset(DATASET, split="test")]
    if ids:
        rows = [r for r in rows if r["instance_id"] in set(ids)]
    if slice_spec:
        start, _, end = slice_spec.partition(":")
        rows = rows[int(start or 0) : int(end) if end else None]
    return rows


def ensure_image(client: docker.DockerClient, name: str) -> None:
    try:
        client.images.get(name)
    except ImageNotFound:
        repo, _, tag = name.rpartition(":")
        client.images.pull(repo, tag=tag, platform="linux/amd64")


async def run_instance(inst: dict[str, Any], args: argparse.Namespace, out: Path) -> dict[str, Any]:
    s = get_settings()
    iid = inst["instance_id"]
    config = RepoConfig(test_command=TEST_COMMANDS[inst["repo"]])
    spec = sandbox_spec_from_settings(
        s,
        image=image_name(iid),
        lifetime_s=args.max_wall + 900,
        read_only_root=False,
        user=None,
        workdir="/testbed",
    )
    spec = type(spec)(**{**asdict(spec), "env": {**spec.env, "PATH": CONDA_PATH}})
    statement: str = inst["problem_statement"]
    issue = Issue(title=statement.strip().splitlines()[0][:200], body=statement)
    started = time.monotonic()
    sb = await Sandbox.start(spec, run_id=f"swe-{args.variant}-{iid}")
    try:
        outcome = await Agent(
            sandbox=sb,
            config=config,
            issue=issue,
            session_factory=session_factory_from_settings(s, model=args.model),
            budget=Budget(args.max_steps, Decimal(str(args.max_cost)), args.max_wall),
            options=AgentOptions(
                reproduce_first=not args.no_reproduce_first,
                repo_map=not args.no_repo_map,
                compaction=not args.no_compaction,
                suite_check=False,
                test_timeout_s=900,
            ),
        ).run()
    finally:
        await sb.close()
    traj = out / "trajectories" / f"{iid}.jsonl"
    traj.parent.mkdir(parents=True, exist_ok=True)
    traj.write_text("\n".join(json.dumps(e, default=str) for e in outcome.trajectory))
    patch = strip_test_changes(outcome.patch)
    return {
        "instance_id": iid,
        "model_patch": patch,
        "status": outcome.status,
        "failure_reason": outcome.failure_reason,
        "steps": outcome.steps,
        "cost_usd": float(outcome.cost_usd),
        "cost_usd_without_cache": float(outcome.cost_usd_without_cache),
        "wall_s": round(time.monotonic() - started, 1),
        "reproduced": outcome.reproduced,
        "tests_passed": outcome.tests_passed,
        "compactions": outcome.compactions,
    }


async def main(argv: list[str] | None = None) -> int:
    s = get_settings()
    ap = argparse.ArgumentParser(prog="python -m evals.swebench.make_predictions")
    ap.add_argument("--variant", default="mergewright")
    ap.add_argument("--model", default=s.llm_model_agent)
    ap.add_argument("--slice", help="e.g. 0:10 for the pilot")
    ap.add_argument("--instances", nargs="*")
    ap.add_argument("--max-steps", type=int, default=75)
    ap.add_argument("--max-cost", type=float, default=2.0)
    ap.add_argument("--max-wall", type=int, default=1800)
    ap.add_argument("--no-reproduce-first", action="store_true")
    ap.add_argument("--no-repo-map", action="store_true")
    ap.add_argument("--no-compaction", action="store_true")
    ap.add_argument("--out", type=Path, default=Path("../results/raw/swebench"))
    ap.add_argument(
        "--dry-run", action="store_true", help="list instances and images; no LLM, no Docker runs"
    )
    args = ap.parse_args(argv)

    instances = load_instances(args.slice, args.instances)
    if args.dry_run:
        for inst in instances:
            print(inst["instance_id"], inst["repo"], image_name(inst["instance_id"]))
        print(f"{len(instances)} instances; host arch {platform.machine()}")
        return 0
    if platform.machine() not in ("x86_64", "AMD64"):
        print("SWE-bench images are amd64: run this on an x86_64 Linux host.")
        return 2
    out = args.out / args.variant
    out.mkdir(parents=True, exist_ok=True)
    preds_path, metrics_path = out / "predictions.jsonl", out / "metrics.jsonl"
    done = (
        {json.loads(line)["instance_id"] for line in preds_path.read_text().splitlines()}
        if preds_path.exists()
        else set()
    )
    ensure_sandbox_network(s.sandbox_network)
    client = docker.from_env()
    for inst in instances:
        if inst["instance_id"] in done:
            continue
        ensure_image(client, image_name(inst["instance_id"]))
        row = await run_instance(inst, args, out)
        with preds_path.open("a") as fh:
            fh.write(
                json.dumps(
                    {
                        "instance_id": row["instance_id"],
                        "model_name_or_path": f"mergewright-{args.variant}",
                        "model_patch": row["model_patch"],
                    }
                )
                + "\n"
            )
        with metrics_path.open("a") as fh:
            fh.write(json.dumps({k: v for k, v in row.items() if k != "model_patch"}) + "\n")
        print(
            json.dumps(
                {k: row[k] for k in ("instance_id", "status", "steps", "cost_usd", "wall_s")}
            )
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
