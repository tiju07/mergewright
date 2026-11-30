"""Run the agent locally against a repository directory.

    python -m agent.run --repo ./fixture --issue-file issue.md [--replay turns.jsonl]

The issue file's first line is the title; the rest is the body. Output (trajectory, patch,
outcome) goes to --out. Needs a Docker daemon; no GitHub access and no database.
"""

import argparse
import asyncio
import json
import sys
from dataclasses import asdict
from decimal import Decimal
from pathlib import Path

from agent.config import parse_agent_yml
from agent.factory import sandbox_spec_from_settings, session_factory_from_settings
from agent.loop import Agent, AgentOptions, Budget, Issue, StepEvent
from agent.sandbox import Sandbox, ensure_sandbox_network
from app.config import get_settings


def parse_issue(text: str) -> Issue:
    title, _, body = text.strip().partition("\n")
    return Issue(title=title.lstrip("# ").strip(), body=body.strip())


async def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python -m agent.run", description=__doc__)
    ap.add_argument("--repo", type=Path, required=True)
    ap.add_argument("--issue-file", type=Path, required=True)
    ap.add_argument("--out", type=Path, default=Path("runs-local"))
    ap.add_argument("--model")
    ap.add_argument("--image")
    ap.add_argument("--replay", type=Path, help="replay recorded turns instead of calling an LLM")
    ap.add_argument("--record", type=Path, help="record live turns to this JSONL file")
    ap.add_argument("--max-steps", type=int)
    ap.add_argument("--max-cost", type=Decimal)
    ap.add_argument("--max-wall", type=int)
    ap.add_argument("--no-reproduce-first", action="store_true")
    ap.add_argument("--no-repo-map", action="store_true")
    ap.add_argument("--no-compaction", action="store_true")
    ap.add_argument("--quiet", action="store_true")
    args = ap.parse_args(argv)

    s = get_settings()
    repo = args.repo.resolve()
    if not (repo / ".git").exists():
        print(
            f"{repo} is not a git repository (the agent relies on git status/diff)", file=sys.stderr
        )
        return 2
    agent_yml = repo / ".agent.yml"
    config, errors = parse_agent_yml(agent_yml.read_text() if agent_yml.exists() else None)
    for e in errors:
        print(f".agent.yml: {e}", file=sys.stderr)

    model = args.model or s.llm_model_agent
    budget = Budget(
        max_steps=min(args.max_steps or config.max_steps or s.max_steps, s.max_steps * 10),
        max_cost_usd=args.max_cost or config.max_cost_usd or s.max_cost_usd,
        max_wall_s=args.max_wall or config.max_wall_s or s.max_wall_seconds,
    )
    options = AgentOptions(
        reproduce_first=not args.no_reproduce_first,
        repo_map=not args.no_repo_map,
        compaction=not args.no_compaction,
    )
    factory = session_factory_from_settings(
        s, model=model, replay_path=args.replay, record_path=args.record
    )
    ensure_sandbox_network(s.sandbox_network)
    default_image = config.image(
        "mergewright-sandbox-python:latest", "mergewright-sandbox-node:latest"
    )
    spec = sandbox_spec_from_settings(
        s, image=args.image or default_image, lifetime_s=budget.max_wall_s + 600
    )
    run_dir = args.out / f"{repo.name}-{args.issue_file.stem}"
    run_dir.mkdir(parents=True, exist_ok=True)

    async def on_step(ev: StepEvent) -> None:
        if not args.quiet:
            head = ev.tool or ev.kind
            first_line = ev.output_preview.splitlines()[0] if ev.output_preview else ""
            print(f"[{ev.idx:>3}] {head:<15} {first_line[:110]}")

    sandbox = await Sandbox.start(spec, run_id=run_dir.name, repo_dir=repo)
    try:
        outcome = await Agent(
            sandbox=sandbox,
            config=config,
            issue=parse_issue(args.issue_file.read_text()),
            session_factory=factory,
            budget=budget,
            options=options,
            on_step=on_step,
        ).run()
    finally:
        await sandbox.close()

    (run_dir / "patch.diff").write_text(outcome.patch)
    with (run_dir / "trajectory.jsonl").open("w") as fh:
        for event in outcome.trajectory:
            fh.write(json.dumps(event, default=str) + "\n")
    summary = {k: v for k, v in asdict(outcome).items() if k not in ("trajectory", "patch")}
    (run_dir / "outcome.json").write_text(json.dumps(summary, indent=2, default=str))
    print(
        json.dumps(
            {
                k: summary[k]
                for k in (
                    "status",
                    "failure_reason",
                    "steps",
                    "cost_usd",
                    "wall_s",
                    "reproduced",
                    "tests_passed",
                )
            },
            default=str,
        )
    )
    print(f"artifacts: {run_dir}")
    return 0 if outcome.status == "succeeded" and outcome.tests_passed else 1


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
