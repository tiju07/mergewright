"""The whole worker path against real Docker sandboxes: fake GitHub API, a local bare git remote,
recorded LLM turns. Issue -> sandbox -> reproduce -> fix -> scan -> push -> draft PR."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest
from sqlalchemy import select

from agent.storage import LocalStore
from app.config import Settings
from app.deps import get_redis, get_sessionmaker
from app.github.app_auth import get_github_app
from app.github.prs import clone
from app.models import Installation, Repo, Run, RunStatus, RunTrigger, Step
from app.runs.tasks import WorkerDeps, execute_run
from devtools.fake_github import FakeState
from evals.seeded.seed_bugs import load_tasks, materialize
from tests.conftest import EnqueueRecorder

pytestmark = pytest.mark.docker
REPLAYS = Path(__file__).parents[1] / "evals" / "seeded" / "replays"
TASK = next(t for t in load_tasks() if t.id == "textkit-chunks-off-by-one")
FAKE_TOKEN_LINE = 'API_TOKEN = "ghp_' + "Zx9" * 12 + '"'


def _git(*args: str, cwd: Path) -> str:
    return subprocess.run(
        ["git", *args], cwd=cwd, check=True, capture_output=True, text=True
    ).stdout


@pytest.fixture
async def world(clean: FakeState, tmp_path: Path, monkeypatch: pytest.MonkeyPatch):  # type: ignore[no-untyped-def]
    seeded = materialize(TASK, tmp_path / "seed")
    remotes = tmp_path / "remotes" / "acme"
    remotes.mkdir(parents=True)
    _git("clone", "--quiet", "--bare", str(seeded), str(remotes / "widgets.git"), cwd=tmp_path)
    replay_dir = tmp_path / "replays"
    replay_dir.mkdir()
    shutil.copy(REPLAYS / f"{TASK.id}.jsonl", replay_dir / "acme__widgets__5.jsonl")
    monkeypatch.setenv("GITHUB_GIT_URL", f"file://{tmp_path / 'remotes'}")
    monkeypatch.setenv("LLM_PROVIDER", "replay")
    monkeypatch.setenv("LLM_REPLAY_DIR", str(replay_dir))
    settings = Settings()
    clean.issues["acme/widgets#5"] = {"title": TASK.title, "body": TASK.body}
    async with get_sessionmaker()() as s:
        s.add(Installation(id=7, account_login="acme", account_type="Organization"))
        await s.flush()
        s.add(Repo(id=42, installation_id=7, full_name="acme/widgets"))
        await s.flush()
        run = Run(
            repo_id=42,
            issue_number=5,
            issue_title=TASK.title,
            trigger=RunTrigger.LABEL,
            triggered_by="alice",
            model="claude-sonnet-5-5",
        )
        s.add(run)
        await s.commit()
        run_id = run.id
    deps = WorkerDeps(
        settings=settings,
        sessions=get_sessionmaker(),
        redis=get_redis(),
        github=get_github_app(),
        enqueue=EnqueueRecorder(),
        store=LocalStore(tmp_path / "artifacts"),
    )
    return deps, run_id, clean, tmp_path, replay_dir


async def _run(run_id) -> Run:  # type: ignore[no-untyped-def]
    async with get_sessionmaker()() as s:
        run = await s.get(Run, run_id)
        assert run is not None
        return run


async def test_issue_to_draft_pr(world) -> None:  # type: ignore[no-untyped-def]
    deps, run_id, gh, tmp, _ = world
    assert await execute_run({"deps": deps}, str(run_id)) == "succeeded"
    run = await _run(run_id)
    assert run.status == RunStatus.SUCCEEDED
    assert run.reproduced
    assert run.tests_passed
    assert run.repro_test_path == "tests/test_chunks_partial.py"
    assert run.pr_url == "https://github.com/acme/widgets/pull/100"
    (pr,) = gh.pulls
    assert pr["draft"] is True
    assert pr["base"] == "main"
    assert pr["head"].startswith("mergewright/issue-5-")
    for section in (
        "## Summary",
        "## Root cause",
        "## Files changed",
        "## Test evidence",
        "Fixes #5",
    ):
        assert section in pr["body"]
    assert "Opened a draft pull request" in gh.comments[-1]["body"]
    # The branch really was pushed, with the fix and the regression test.
    remote = tmp / "remotes" / "acme" / "widgets.git"
    show = _git("show", "--stat", pr["head"], cwd=remote)
    assert "textkit/collections.py" in show
    assert "tests/test_chunks_partial.py" in show
    assert "mergewright[bot]" in _git("log", "-1", "--format=%an", pr["head"], cwd=remote)
    async with get_sessionmaker()() as s:
        steps = list(await s.scalars(select(Step).where(Step.run_id == run_id).order_by(Step.idx)))
    assert [st.idx for st in steps] == list(range(len(steps)))
    assert {st.tool for st in steps} >= {
        "search",
        "view",
        "create_file",
        "run_tests",
        "edit",
        "submit",
    }
    assert run.patch_uri
    assert run.trajectory_uri
    assert Path(run.patch_uri.removeprefix("file://")).read_text().startswith("diff --git")
    traj = Path(run.trajectory_uri.removeprefix("file://")).read_text().splitlines()
    assert any(json.loads(line).get("tool") == "submit" for line in traj)


async def test_scanner_blocks_secret_and_opens_no_pr(world) -> None:  # type: ignore[no-untyped-def]
    deps, run_id, gh, tmp, replay_dir = world
    turns = [json.loads(line) for line in (REPLAYS / f"{TASK.id}.jsonl").read_text().splitlines()]
    sneaky = {
        "tool": "edit",
        "input": {
            "path": "textkit/collections.py",
            "old_str": 'T = TypeVar("T")',
            "new_str": f'T = TypeVar("T")\n{FAKE_TOKEN_LINE}',
        },
    }
    turns.insert(5, sneaky)  # after reproduction, before verification
    (replay_dir / "acme__widgets__5.jsonl").write_text("\n".join(json.dumps(t) for t in turns))
    assert await execute_run({"deps": deps}, str(run_id)) == "blocked"
    run = await _run(run_id)
    assert run.status == RunStatus.BLOCKED
    assert any(f["rule"] == "secret:github-token" for f in run.scanner_findings or [])
    assert gh.pulls == []
    assert "Needs human review" in gh.comments[-1]["body"]
    remote = tmp / "remotes" / "acme" / "widgets.git"
    assert "mergewright/" not in _git("branch", "--list", cwd=remote)


async def test_cancel_before_start_and_unknown_run(world) -> None:  # type: ignore[no-untyped-def]
    from app.runs.cancel import request_cancel

    deps, run_id, gh, _, _ = world
    await request_cancel(deps.redis, run_id)
    assert await execute_run({"deps": deps}, str(run_id)) == "cancelled"
    assert (await _run(run_id)).status == RunStatus.CANCELLED
    assert "was cancelled" in gh.comments[-1]["body"]
    assert gh.pulls == []
    assert await execute_run({"deps": deps}, str(run_id)) == "skipped"  # no longer queued


async def test_clone_leaves_no_credentials_in_git_config(world) -> None:  # type: ignore[no-untyped-def]
    deps, _, _, tmp, _ = world
    repo = await clone(
        deps.settings.github_git_url, "acme/widgets", "main", tmp / "c", token="ghs_secret_token"
    )
    config = (repo / ".git" / "config").read_text()
    assert "ghs_secret_token" not in config
    assert "extraheader" not in config.lower()
