"""Dashboard sessions. The cookie holds only a signed, random session id; the GitHub user token
lives server-side in Redis, never in the browser."""

import json
import secrets
import time
from dataclasses import asdict, dataclass
from typing import Annotated, Any

import httpx2
from fastapi import Depends, Header, HTTPException, Request
from itsdangerous import BadSignature, URLSafeSerializer
from redis.asyncio import Redis

from app.config import Settings, get_settings
from app.deps import get_redis
from app.github.app_auth import http_transport

COOKIE = "pp_session"
REPOS_CACHE_S = 600


@dataclass(slots=True)
class Session:
    user_id: int
    github_id: int
    login: str
    avatar_url: str | None
    access_token: str
    refresh_token: str | None
    expires_at: float | None


def _serializer(settings: Settings) -> URLSafeSerializer:
    if settings.session_secret is None:
        raise HTTPException(503, "SESSION_SECRET is not configured")
    return URLSafeSerializer(settings.session_secret.get_secret_value(), salt="pp-session")


async def create_session(redis: Redis, settings: Settings, session: Session) -> str:
    sid = secrets.token_urlsafe(32)
    await redis.set(f"session:{sid}", json.dumps(asdict(session)), ex=settings.session_ttl_s)
    return str(_serializer(settings).dumps(sid))


def session_id(request: Request, settings: Settings) -> str | None:
    raw = request.cookies.get(COOKIE)
    if not raw:
        return None
    try:
        return str(_serializer(settings).loads(raw))
    except BadSignature:
        return None


async def destroy_session(redis: Redis, request: Request, settings: Settings) -> None:
    if sid := session_id(request, settings):
        await redis.delete(f"session:{sid}")


async def _refresh(
    redis: Redis,
    settings: Settings,
    sid: str,
    sess: Session,
) -> Session | None:
    if not sess.refresh_token or settings.github_client_secret is None:
        return None
    async with httpx2.AsyncClient(transport=http_transport(), timeout=10) as client:
        resp = await client.post(
            f"{settings.github_web_url}/login/oauth/access_token",
            headers={"Accept": "application/json"},
            data={
                "client_id": settings.github_client_id,
                "client_secret": settings.github_client_secret.get_secret_value(),
                "grant_type": "refresh_token",
                "refresh_token": sess.refresh_token,
            },
        )
    data = resp.json() if resp.status_code == 200 else {}
    if "access_token" not in data:
        await redis.delete(f"session:{sid}")
        return None
    sess.access_token = data["access_token"]
    sess.refresh_token = data.get("refresh_token", sess.refresh_token)
    sess.expires_at = time.time() + int(data["expires_in"]) if data.get("expires_in") else None
    await redis.set(f"session:{sid}", json.dumps(asdict(sess)), ex=settings.session_ttl_s)
    return sess


async def optional_session(
    request: Request,
    redis: Annotated[Redis, Depends(get_redis)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> Session | None:
    if settings.session_secret is None:
        return None
    sid = session_id(request, settings)
    if sid is None:
        return None
    raw = await redis.get(f"session:{sid}")
    if raw is None:
        return None
    sess = Session(**json.loads(raw))
    if sess.expires_at and sess.expires_at - 60 < time.time():
        return await _refresh(redis, settings, sid, sess)
    return sess


async def require_session(session: Annotated[Session | None, Depends(optional_session)]) -> Session:
    if session is None:
        raise HTTPException(401, "sign in required")
    return session


def require_csrf_header(x_requested_with: Annotated[str | None, Header()] = None) -> None:
    """State-changing requests must carry a custom header: browsers only send one cross-origin
    after a CORS preflight, which this API never grants."""
    if x_requested_with != "mergewright":
        raise HTTPException(403, "missing X-Requested-With header")


async def accessible_repo_ids(
    redis: Redis,
    settings: Settings,
    sess: Session,
) -> set[int]:
    """Repos the signed-in user can see through any installation of this app (cached 10 min)."""
    key = f"user:{sess.user_id}:repos"
    if cached := await redis.get(key):
        return {int(x) for x in json.loads(cached)}
    ids: set[int] = set()
    headers = {
        "Authorization": f"Bearer {sess.access_token}",
        "Accept": "application/vnd.github+json",
    }
    async with httpx2.AsyncClient(
        base_url=settings.github_api_url, headers=headers, transport=http_transport(), timeout=15
    ) as client:
        installs = (await client.get("/user/installations", params={"per_page": 100})).json()
        for inst in installs.get("installations", []):
            page = 1
            while True:
                data = (
                    await client.get(
                        f"/user/installations/{inst['id']}/repositories",
                        params={"per_page": 100, "page": page},
                    )
                ).json()
                repos: list[dict[str, Any]] = data.get("repositories", [])
                ids |= {int(r["id"]) for r in repos}
                if len(repos) < 100:
                    break
                page += 1
    await redis.set(key, json.dumps(sorted(ids)), ex=REPOS_CACHE_S)
    return ids
