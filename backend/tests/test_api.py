import json
import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from urllib.parse import parse_qs, urlparse

import httpx2
import pytest

from app.config import get_settings
from app.deps import get_redis, get_sessionmaker, get_store
from app.models import Installation, Repo, Run, RunStatus, RunTrigger, Step, StepKind
from devtools.fake_github import FakeState

CSRF = {"X-Requested-With": "mergewright"}


@pytest.fixture
async def api(clean: FakeState) -> httpx2.AsyncClient:
    from app.main import create_app

    clean.users["alice"] = {"id": 1001, "login": "alice", "avatar_url": "https://avatars/alice"}
    clean.users["bob"] = {"id": 1002, "login": "bob", "avatar_url": None}
    clean.user_repos["alice"] = [{"id": 42, "installation_id": 7, "full_name": "acme/widgets"}]
    return httpx2.AsyncClient(
        transport=httpx2.ASGITransport(app=create_app()), base_url="http://testserver"
    )


async def sign_in(c: httpx2.AsyncClient, login: str = "alice", next_path: str = "/runs/x") -> None:
    r = await c.get("/api/auth/github/login", params={"next": next_path})
    assert r.status_code == 302
    loc = urlparse(r.headers["location"])
    assert loc.path == "/login/oauth/authorize"
    q = parse_qs(loc.query)
    assert q["redirect_uri"] == ["http://testserver/api/auth/github/callback"]
    cb = await c.get("/api/auth/github/callback", params={"code": login, "state": q["state"][0]})
    assert cb.status_code == 302, cb.text
    assert cb.headers["location"] == f"http://testserver{next_path}"
    cookie = cb.headers["set-cookie"]
    assert "HttpOnly" in cookie
    assert "SameSite=lax" in cookie


async def seed() -> dict[str, uuid.UUID]:
    now = datetime.now(UTC)
    async with get_sessionmaker()() as s:
        s.add(Installation(id=7, account_login="acme", account_type="Organization"))
        await s.flush()
        s.add_all(
            [
                Repo(id=42, installation_id=7, full_name="acme/widgets", private=True),
                Repo(id=99, installation_id=7, full_name="acme/demo", private=False),
            ]
        )
        await s.flush()
        runs = {
            "private_done": Run(
                repo_id=42,
                issue_number=1,
                issue_title="Private bug",
                trigger=RunTrigger.LABEL,
                triggered_by="alice",
                status=RunStatus.SUCCEEDED,
                model="m",
                created_at=now - timedelta(minutes=3),
                cost_usd=Decimal("0.42"),
                steps=2,
                pr_url="https://github.com/acme/widgets/pull/9",
            ),
            "private_live": Run(
                repo_id=42,
                issue_number=2,
                issue_title="Live one",
                trigger=RunTrigger.COMMENT,
                triggered_by="alice",
                status=RunStatus.RUNNING,
                model="m",
                created_at=now - timedelta(minutes=2),
            ),
            "public_done": Run(
                repo_id=99,
                issue_number=3,
                issue_title="Demo bug",
                trigger=RunTrigger.LABEL,
                triggered_by="tiju",
                status=RunStatus.SUCCEEDED,
                model="m",
                is_public=True,
                created_at=now - timedelta(minutes=1),
            ),
        }
        s.add_all(runs.values())
        await s.flush()
        out_uri = await get_store().put(
            "runs/x/steps/1.txt", b"<script>alert(1)</script> full output"
        )
        s.add_all(
            [
                Step(
                    run_id=runs["private_done"].id,
                    idx=0,
                    kind=StepKind.SYSTEM,
                    output_preview="baseline",
                ),
                Step(
                    run_id=runs["private_done"].id,
                    idx=1,
                    kind=StepKind.TOOL,
                    tool="bash",
                    args={"cmd": "ls"},
                    output_preview="short",
                    output_uri=out_uri,
                    exit_code=0,
                    duration_ms=12,
                ),
                Step(
                    run_id=runs["public_done"].id,
                    idx=0,
                    kind=StepKind.TOOL,
                    tool="view",
                    output_preview="x",
                ),
            ]
        )
        await s.commit()
        return {k: v.id for k, v in runs.items()}


async def test_anonymous_sees_only_public_runs(api: httpx2.AsyncClient) -> None:
    ids = await seed()
    page = (await api.get("/api/runs")).json()
    assert [r["id"] for r in page["items"]] == [str(ids["public_done"])]
    assert (await api.get(f"/api/runs/{ids['private_done']}")).status_code == 404
    assert (await api.get(f"/api/runs/{ids['public_done']}")).status_code == 200
    assert (await api.get("/api/repos")).status_code == 401
    me = (await api.get("/api/me")).json()
    assert me == {
        "user": None,
        "install_url": "http://fake-github/apps/mergewright-test/installations/new",
    }
    replays = (await api.get("/api/replays")).json()
    assert [r["issue_title"] for r in replays] == ["Demo bug"]


async def test_signed_in_user_sees_their_repos_and_pages(api: httpx2.AsyncClient) -> None:
    ids = await seed()
    await sign_in(api)
    assert (await api.get("/api/me")).json()["user"]["login"] == "alice"
    page = (await api.get("/api/runs", params={"limit": 2})).json()
    assert [r["issue_title"] for r in page["items"]] == ["Demo bug", "Live one"]
    nxt = (await api.get("/api/runs", params={"limit": 2, "cursor": page["next_cursor"]})).json()
    assert [r["issue_title"] for r in nxt["items"]] == ["Private bug"]
    assert nxt["next_cursor"] is None
    filtered = (await api.get("/api/runs", params={"status": "running"})).json()["items"]
    assert [r["id"] for r in filtered] == [str(ids["private_live"])]
    assert (await api.get("/api/runs", params={"q": "#1"})).json()["items"][0]["issue_number"] == 1
    assert (await api.get("/api/runs", params={"repo": "acme/demo"})).json()["items"][0][
        "is_public"
    ]
    detail = (await api.get(f"/api/runs/{ids['private_live']}")).json()
    assert detail["can_cancel"] is True
    assert detail["budget"] == {"max_steps": 60, "max_cost_usd": "2.00", "max_wall_s": 1500}
    assert detail["issue_url"] == "http://fake-github/acme/widgets/issues/2"
    assert (await api.get("/api/runs", params={"cursor": "garbage"})).status_code == 400


async def test_other_user_cannot_see_private_runs(api: httpx2.AsyncClient) -> None:
    ids = await seed()
    await sign_in(api, "bob")
    assert (await api.get(f"/api/runs/{ids['private_done']}")).status_code == 404
    assert (await api.get("/api/repos")).json() == []


async def test_steps_output_and_patch(api: httpx2.AsyncClient) -> None:
    ids = await seed()
    await sign_in(api)
    steps = (await api.get(f"/api/runs/{ids['private_done']}/steps")).json()
    assert [s["idx"] for s in steps["items"]] == [0, 1]
    assert steps["items"][1]["has_full_output"] is True
    out = await api.get(f"/api/runs/{ids['private_done']}/steps/1/output")
    assert out.headers["content-type"].startswith("text/plain")
    assert out.headers["x-content-type-options"] == "nosniff"
    assert out.text.startswith("<script>")  # served as inert text; the UI escapes it
    assert (await api.get(f"/api/runs/{ids['private_done']}/steps/0/output")).text == "baseline"
    assert (await api.get(f"/api/runs/{ids['private_done']}/patch")).status_code == 404
    after = (await api.get(f"/api/runs/{ids['private_done']}/steps", params={"cursor": 0})).json()
    assert [s["idx"] for s in after["items"]] == [1]


async def test_sse_backlog_then_done_for_finished_run(api: httpx2.AsyncClient) -> None:
    ids = await seed()
    await sign_in(api)
    r = await api.get(f"/api/runs/{ids['private_done']}/steps/stream", params={"after": 0})
    assert r.headers["content-type"].startswith("text/event-stream")
    events = [blk for blk in r.text.split("\n\n") if blk.strip()]
    assert events[0].startswith("id: 1\nevent: step\ndata: ")
    assert json.loads(events[0].split("data: ", 1)[1])["tool"] == "bash"
    assert events[1].startswith("event: status")
    assert events[2].startswith("event: done")
    resumed = await api.get(
        f"/api/runs/{ids['private_done']}/steps/stream", headers={"Last-Event-ID": "1"}
    )
    assert "event: step" not in resumed.text


async def test_sse_live_events_from_pubsub(api: httpx2.AsyncClient) -> None:
    import asyncio

    from app.runs.service import publish

    ids = await seed()
    await sign_in(api)
    run_id = ids["private_live"]

    async def producer() -> None:
        await asyncio.sleep(0.5)
        step = {
            "run_id": str(run_id),
            "idx": 0,
            "kind": "tool",
            "tool": "view",
            "args": {},
            "output_preview": "x",
            "has_full_output": False,
            "exit_code": 0,
            "duration_ms": 1,
            "input_tokens": 1,
            "output_tokens": 1,
            "created_at": datetime.now(UTC).isoformat(),
        }
        await publish(get_redis(), run_id, "step", step)
        await publish(get_redis(), run_id, "step", step)  # duplicate idx is dropped
        await publish(get_redis(), run_id, "budget", {"steps": 1})
        await publish(get_redis(), run_id, "done", {"status": "succeeded"})

    task = asyncio.create_task(producer())
    r = await api.get(f"/api/runs/{run_id}/steps/stream")
    await task
    kinds = [
        b.split("event: ", 1)[1].split("\n", 1)[0] for b in r.text.split("\n\n") if "event: " in b
    ]
    assert kinds == ["status", "step", "budget", "done"]


async def test_cancel_requires_session_csrf_and_permission(
    api: httpx2.AsyncClient, clean: FakeState
) -> None:
    from app.runs.cancel import is_cancel_requested

    ids = await seed()
    url = f"/api/runs/{ids['private_live']}/cancel"
    assert (await api.post(url, headers=CSRF)).status_code == 401
    await sign_in(api)
    assert (await api.post(url)).status_code == 403  # missing CSRF header
    assert (await api.post(url, headers=CSRF)).status_code == 202  # alice triggered it
    assert await is_cancel_requested(get_redis(), ids["private_live"])
    assert (
        await api.post(f"/api/runs/{ids['private_done']}/cancel", headers=CSRF)
    ).status_code == 409


async def test_repos_list_and_toggle(api: httpx2.AsyncClient, clean: FakeState) -> None:
    await seed()
    await sign_in(api)
    repos = (await api.get("/api/repos")).json()
    assert [r["full_name"] for r in repos] == ["acme/widgets"]
    assert (
        await api.patch("/api/repos/42", json={"enabled": False}, headers=CSRF)
    ).status_code == 403
    clean.permissions["acme/widgets:alice"] = "admin"
    r = await api.patch("/api/repos/42", json={"enabled": False}, headers=CSRF)
    assert r.json()["enabled"] is False
    assert (
        await api.patch("/api/repos/99", json={"enabled": False}, headers=CSRF)
    ).status_code == 404
    assert [i["account_login"] for i in (await api.get("/api/installs")).json()] == ["acme"]


async def test_oauth_errors_and_logout(api: httpx2.AsyncClient) -> None:
    denied = await api.get("/api/auth/github/callback", params={"error": "access_denied"})
    assert denied.headers["location"] == "http://testserver/signin/error?reason=access_denied"
    bad_state = await api.get(
        "/api/auth/github/callback", params={"code": "alice", "state": "forged"}
    )
    assert "state_mismatch" in bad_state.headers["location"]
    open_redirect = await api.get("/api/auth/github/login", params={"next": "//evil.example"})
    assert open_redirect.status_code == 302
    await sign_in(api, next_path="/runs")
    assert (await api.post("/api/auth/logout")).status_code == 403
    assert (await api.post("/api/auth/logout", headers=CSRF)).status_code == 204
    api.cookies.clear()
    assert (await api.get("/api/me")).json()["user"] is None


async def test_open_redirect_guard(api: httpx2.AsyncClient) -> None:
    r = await api.get("/api/auth/github/login", params={"next": "https://evil.example/x"})
    state = parse_qs(urlparse(r.headers["location"]).query)["state"][0]
    assert await get_redis().get(f"oauth:state:{state}") == "/runs"


async def test_evals_summary(api: httpx2.AsyncClient) -> None:
    assert (await api.get("/api/evals/summary")).json()["available"] is False
    results = get_settings().results_dir
    (results / "summary.json").write_text(
        json.dumps({"generated_at": "2026-11-01", "suites": {"seeded": {"fix_rate": 0.8}}})
    )
    (results / "seeded").mkdir(exist_ok=True)
    (results / "seeded" / "full.json").write_text(json.dumps({"items": [{"instance_id": "t1"}]}))
    try:
        s = (await api.get("/api/evals/summary")).json()
        assert s["available"]
        assert s["suites"]["seeded"]["fix_rate"] == 0.8
        assert (await api.get("/api/evals/seeded/full/items")).json() == [{"instance_id": "t1"}]
        assert (await api.get("/api/evals/seeded/nope/items")).status_code == 404
        assert (await api.get("/api/evals/..%2F/x/items")).status_code in (400, 404)
    finally:
        (results / "summary.json").unlink()
