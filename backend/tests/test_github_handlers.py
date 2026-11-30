from decimal import Decimal

import pytest
from sqlalchemy import select

from app.config import get_settings
from app.deps import get_redis, get_sessionmaker
from app.github.app_auth import get_github_app
from app.github.webhooks import Deps, handle_event
from app.models import Installation, Repo, Run, RunStatus, RunTrigger
from app.runs.cancel import is_cancel_requested
from devtools.fake_github import FakeState
from tests import github_payloads as gp
from tests.conftest import EnqueueRecorder


@pytest.fixture
def deps(clean: FakeState) -> tuple[Deps, EnqueueRecorder, FakeState]:
    rec = EnqueueRecorder()
    d = Deps(
        settings=get_settings(),
        sessions=get_sessionmaker(),
        redis=get_redis(),
        github=get_github_app(),
        enqueue=rec,
    )
    return d, rec, clean


async def runs() -> list[Run]:
    async with get_sessionmaker()() as s:
        return list(await s.scalars(select(Run)))


async def test_label_by_writer_queues_run_and_comments(deps) -> None:  # type: ignore[no-untyped-def]
    d, rec, gh = deps
    gh.permissions["acme/widgets:alice"] = "write"
    result = await handle_event(d, "issues", gp.labeled())
    assert result.startswith("queued")
    (run,) = await runs()
    assert (run.status, run.trigger, run.triggered_by, run.issue_number) == (
        RunStatus.QUEUED,
        RunTrigger.LABEL,
        "alice",
        5,
    )
    assert run.model == "claude-sonnet-5-5"
    assert run.is_public is False
    assert rec.jobs[0][0] == "execute_run"
    assert rec.jobs[0][1] == (str(run.id),)
    (comment,) = gh.comments
    assert "is on it" in comment["body"]
    assert f"http://testserver/runs/{run.id}" in comment["body"]
    assert run.status_comment_id == comment["id"]


@pytest.mark.parametrize("role", ["read", "triage"])
async def test_reader_cannot_trigger(deps, role: str) -> None:  # type: ignore[no-untyped-def]
    d, rec, gh = deps
    gh.permissions["acme/widgets:mallory"] = role
    assert (
        await handle_event(d, "issues", gp.labeled(sender="mallory"))
        == "refused: no write permission"
    )
    assert await runs() == []
    assert rec.jobs == []
    assert "write access" in gh.comments[0]["body"]


async def test_bots_and_own_comments_are_ignored(deps) -> None:  # type: ignore[no-untyped-def]
    d, _rec, gh = deps
    assert (
        await handle_event(
            d,
            "issue_comment",
            gp.commented("/agent attempt", sender="mergewright-test[bot]", kind="Bot"),
        )
        == "ignored: bot sender"
    )
    assert (
        await handle_event(
            d, "issue_comment", gp.commented("/agent attempt", sender="dependabot[bot]")
        )
        == "ignored: bot sender"
    )
    assert gh.calls == []


async def test_comment_command_and_hard_flag(deps) -> None:  # type: ignore[no-untyped-def]
    d, _rec, gh = deps
    gh.permissions["acme/widgets:alice"] = "maintain"
    assert (
        await handle_event(d, "issue_comment", gp.commented("Please try\n/agent attempt --hard"))
    ).startswith("queued")
    (run,) = await runs()
    assert run.trigger == RunTrigger.COMMENT
    assert run.model == "claude-opus-5-5"
    assert (
        await handle_event(d, "issue_comment", gp.commented("just a comment"))
        == "ignored: no command"
    )
    assert (
        await handle_event(d, "issue_comment", gp.commented("/agent attempt", on_pr=True))
        == "ignored: attempt on a pull request"
    )


async def test_one_active_run_per_issue(deps) -> None:  # type: ignore[no-untyped-def]
    d, _rec, gh = deps
    gh.permissions["acme/widgets:alice"] = "admin"
    await handle_event(d, "issues", gp.labeled())
    assert await handle_event(d, "issues", gp.labeled()) == "refused: already running"
    assert len(await runs()) == 1
    assert "already working" in gh.comments[-1]["body"]


async def test_daily_budget_cap(deps) -> None:  # type: ignore[no-untyped-def]
    d, _rec, gh = deps
    gh.permissions["acme/widgets:alice"] = "write"
    await handle_event(d, "issues", gp.labeled(number=1))
    async with get_sessionmaker()() as s:
        (run,) = await s.scalars(select(Run))
        run.status, run.cost_usd = RunStatus.SUCCEEDED, Decimal("10.00")
        await s.commit()
    assert await handle_event(d, "issues", gp.labeled(number=2)) == "refused: daily budget"
    assert "spending cap" in gh.comments[-1]["body"]


async def test_disabled_repo_and_other_labels(deps) -> None:  # type: ignore[no-untyped-def]
    d, _rec, gh = deps
    gh.permissions["acme/widgets:alice"] = "write"
    assert await handle_event(d, "issues", gp.labeled(label="bug")) == "ignored: other label"
    await handle_event(d, "installation", gp.installation())
    async with get_sessionmaker()() as s:
        repo = await s.get(Repo, 42)
        assert repo is not None
        repo.enabled = False
        await s.commit()
    assert await handle_event(d, "issues", gp.labeled()) == "refused: repo disabled"


async def test_stop_command_sets_cancel_flag(deps) -> None:  # type: ignore[no-untyped-def]
    d, _rec, gh = deps
    gh.permissions["acme/widgets:alice"] = "write"
    await handle_event(d, "issues", gp.labeled())
    (run,) = await runs()
    assert (await handle_event(d, "issue_comment", gp.commented("/agent stop"))).startswith(
        "cancel requested"
    )
    assert await is_cancel_requested(d.redis, run.id)
    gh.permissions["acme/widgets:mallory"] = "read"
    assert (
        await handle_event(d, "issue_comment", gp.commented("/agent stop", sender="mallory"))
        == "refused: no write permission"
    )


async def test_installation_lifecycle_and_labels(deps) -> None:  # type: ignore[no-untyped-def]
    d, _rec, gh = deps
    assert await handle_event(d, "installation", gp.installation()) == "installation created"
    assert gh.labels["acme/widgets"] == ["agent:attempt"]
    await handle_event(d, "installation", gp.installation("suspend"))
    async with get_sessionmaker()() as s:
        inst = await s.get(Installation, 7)
        assert inst is not None
        assert inst.suspended_at is not None
    gh.permissions["acme/widgets:alice"] = "write"
    assert await handle_event(d, "issues", gp.labeled()) == "ignored: installation suspended"
    removed = {
        "action": "removed",
        "installation": gp.INSTALLATION,
        "sender": gp.user("alice"),
        "repositories_added": [],
        "repositories_removed": [{"id": 42}],
    }
    await handle_event(d, "installation_repositories", removed)
    async with get_sessionmaker()() as s:
        assert await s.get(Repo, 42) is None
    await handle_event(d, "installation", gp.installation("deleted"))
    async with get_sessionmaker()() as s:
        assert await s.get(Installation, 7) is None


async def test_review_change_request_starts_follow_up(deps) -> None:  # type: ignore[no-untyped-def]
    d, _rec, gh = deps
    gh.permissions["acme/widgets:alice"] = "write"
    assert (await handle_event(d, "pull_request_review", gp.review())).startswith("queued")
    (run,) = await runs()
    assert (run.trigger, run.head_branch, run.pr_number, run.issue_number) == (
        RunTrigger.REVIEW,
        "mergewright/issue-5-abcd1234",
        101,
        5,
    )
    assert gh.comments[0]["number"] == 101  # replies on the PR
    assert (await handle_event(d, "pull_request_review", gp.review(state="approved"))).startswith(
        "ignored"
    )
    assert (await handle_event(d, "pull_request_review", gp.review(head="feature/x"))).startswith(
        "ignored"
    )


async def test_public_demo_repo_runs_are_public(deps) -> None:  # type: ignore[no-untyped-def]
    d, _rec, gh = deps
    payload = gp.labeled()
    payload["repository"] = {**gp.REPO, "id": 99, "full_name": "acme/demo"}
    gh.permissions["acme/demo:alice"] = "write"
    await handle_event(d, "issues", payload)
    (run,) = await runs()
    assert run.is_public


async def test_replay_mode_labels_runs_honestly(deps, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    d, _, gh = deps
    d.settings = d.settings.model_copy(update={"llm_provider": "replay"})
    gh.permissions["acme/widgets:alice"] = "write"
    await handle_event(d, "issues", gp.labeled())
    (run,) = await runs()
    assert run.model == "recorded replay (no LLM)"
