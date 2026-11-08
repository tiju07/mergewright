import hashlib
import hmac
import json

import httpx2
import pytest

from devtools.fake_github import FakeState
from tests.conftest import WEBHOOK_SECRET, EnqueueRecorder


def sign(body: bytes, secret: str = WEBHOOK_SECRET) -> str:
    return "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()


@pytest.fixture
def client(
    clean: FakeState, monkeypatch: pytest.MonkeyPatch
) -> tuple[httpx2.AsyncClient, EnqueueRecorder]:
    from app.github import webhooks
    from app.main import create_app

    rec = EnqueueRecorder()

    async def fake_arq() -> EnqueueRecorder:
        return rec

    monkeypatch.setattr(webhooks, "get_arq", fake_arq)
    # In-loop ASGI client: TestClient would run the app on a different event loop than Redis.
    transport = httpx2.ASGITransport(app=create_app())
    return httpx2.AsyncClient(transport=transport, base_url="http://test"), rec


async def post(
    c: httpx2.AsyncClient,
    body: bytes,
    *,
    event: str = "issues",
    delivery: str = "d-1",
    sig: str | None = None,
) -> httpx2.Response:
    headers = {
        "X-GitHub-Event": event,
        "X-GitHub-Delivery": delivery,
        "Content-Type": "application/json",
        "X-Hub-Signature-256": sig if sig is not None else sign(body),
    }
    return await c.post("/github/webhook", content=body, headers=headers)


async def test_valid_delivery_is_enqueued_once(client) -> None:  # type: ignore[no-untyped-def]
    c, rec = client
    body = json.dumps({"action": "labeled"}).encode()
    r = await post(c, body)
    assert r.status_code == 202
    assert r.json() == {"status": "queued"}
    assert rec.jobs == [("process_webhook", ("issues", body.decode()), {"_job_id": "wh:d-1"})]
    assert (await post(c, body)).json() == {"status": "duplicate"}
    assert len(rec.jobs) == 1


@pytest.mark.parametrize(
    "sig", ["", "sha256=deadbeef", "sha1=abc", sign(b"other body"), sign(b"{}", "wrong")]
)
async def test_bad_signatures_rejected(client, sig: str) -> None:  # type: ignore[no-untyped-def]
    c, rec = client
    assert (await post(c, b"{}", sig=sig)).status_code == 401
    assert rec.jobs == []


async def test_unhandled_events_acknowledged_not_enqueued(client) -> None:  # type: ignore[no-untyped-def]
    c, rec = client
    assert (await post(c, b"{}", event="star", delivery="d-2")).json() == {"status": "ignored"}
    assert rec.jobs == []


async def test_missing_headers(client) -> None:  # type: ignore[no-untyped-def]
    c, _ = client
    assert (await c.post("/github/webhook", content=b"{}")).status_code == 422
