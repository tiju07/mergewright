import time

import httpx2
import jwt
from fastapi import FastAPI

from app.github.app_auth import GitHubApp
from app.github.comments import blocked, code, failed
from app.github.permissions import can_write, is_bot, repo_role
from devtools.fake_github import FakeState
from safety.diff_scanner import Finding


async def test_installation_tokens_cached_until_near_expiry(
    clean: FakeState, fake_github: FastAPI
) -> None:
    from app.github.app_auth import get_github_app

    app = get_github_app()
    t1 = await app.installation_token(7)
    t2 = await app.installation_token(7)
    assert t1 == t2
    assert clean.tokens_issued == 1
    app._tokens[7].expires_at = time.time() + 60  # inside the refresh margin
    t3 = await app.installation_token(7)
    assert t3 != t1
    assert clean.tokens_issued == 2
    await app.installation_token(8)
    assert clean.tokens_issued == 3


async def test_app_jwt_is_signed_with_private_key(app_env: dict[str, str]) -> None:
    from cryptography.hazmat.primitives.serialization import load_pem_private_key

    from app.github.app_auth import get_github_app

    seen: list[str] = []

    def handler(req: httpx2.Request) -> httpx2.Response:
        seen.append(req.headers["authorization"])
        return httpx2.Response(201, json={"token": "ghs_x", "expires_at": "2099-01-01T00:00:00Z"})

    base = get_github_app()
    app = GitHubApp(
        base.app_id, base.private_key, api_url="http://gh", transport=httpx2.MockTransport(handler)
    )
    await app.installation_token(1)
    token = seen[0].removeprefix("Bearer ")
    pub = load_pem_private_key(base.private_key.encode(), None).public_key()
    claims = jwt.decode(token, pub, algorithms=["RS256"])  # type: ignore[arg-type]
    assert claims["iss"] == "12345"


async def test_permission_roles(clean: FakeState) -> None:
    from app.github.app_auth import get_github_app

    gh = await get_github_app().installation_client(7)
    clean.permissions.update(
        {"a/b:w": "write", "a/b:m": "maintain", "a/b:x": "admin", "a/b:t": "triage"}
    )
    assert [await can_write(gh, "a", "b", u) for u in ("w", "m", "x", "t", "nobody")] == [
        True,
        True,
        True,
        False,
        False,
    ]
    assert await repo_role(gh, "a", "b", "t") == "triage"


def test_is_bot() -> None:
    assert is_bot({"login": "renovate[bot]", "type": "Bot"}, None)
    assert is_bot({"login": "pp[bot]", "type": "User"}, "pp")
    assert not is_bot({"login": "alice", "type": "User"}, "pp")


def test_comment_escaping() -> None:
    assert code("x`y\nz") == "`x'y z`"
    body = blocked([Finding("secret:aws", "block", "a`b.py", "@everyone ` injected")], "http://r")
    assert "`a'b.py`" in body
    assert "``" not in body
    assert "Reason: `boom`" in failed("failed", "boom", "http://r")
