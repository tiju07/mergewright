"""CI smoke for the seeded suite: three bugs, recorded-response fake LLM, real sandboxes, hidden
tests. Proves the runtime end to end without paid calls (it says nothing about model quality)."""

from pathlib import Path

import pytest

from agent.loop import AgentOptions, Budget
from app.config import get_settings
from evals.seeded.run import run_task
from evals.seeded.seed_bugs import load_tasks

pytestmark = pytest.mark.docker
REPLAYS = Path(__file__).parents[1] / "evals" / "seeded" / "replays"
TASKS = [t for t in load_tasks() if (REPLAYS / f"{t.id}.jsonl").exists()]


def test_three_replays_exist() -> None:
    assert len(TASKS) == 3


@pytest.mark.parametrize("task", TASKS, ids=lambda t: t.id)
async def test_replayed_fix_passes_hidden_test(task, tmp_path: Path) -> None:  # type: ignore[no-untyped-def]
    item, outcome = await run_task(
        get_settings(),
        task,
        tmp_path,
        opts=AgentOptions(),
        budget=Budget(max_steps=20),
        replay=REPLAYS / f"{task.id}.jsonl",
        model=None,
    )
    assert outcome.status == "succeeded", outcome.failure_reason
    assert item.reproduced
    assert item.hidden_passed
    assert not item.false_fix
    assert outcome.patch.startswith("diff --git")


async def test_cli_runs_replay_and_writes_artifacts(tmp_path: Path) -> None:
    import json

    from agent.run import main
    from evals.seeded.seed_bugs import materialize

    task = TASKS[0]
    repo = materialize(task, tmp_path / "work")
    code = await main(
        [
            "--repo",
            str(repo),
            "--issue-file",
            str(tmp_path / "work" / f"{task.id}.issue.md"),
            "--replay",
            str(REPLAYS / f"{task.id}.jsonl"),
            "--out",
            str(tmp_path / "out"),
            "--quiet",
        ]
    )
    assert code == 0
    run_dir = next((tmp_path / "out").iterdir())
    outcome = json.loads((run_dir / "outcome.json").read_text())
    assert outcome["status"] == "succeeded"
    assert (run_dir / "patch.diff").read_text().startswith("diff --git")
    events = [json.loads(line) for line in (run_dir / "trajectory.jsonl").read_text().splitlines()]
    assert any(e.get("tool") == "submit" for e in events)
