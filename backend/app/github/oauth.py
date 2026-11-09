"""Sign in with GitHub: the GitHub App's user-to-server OAuth flow."""

import secrets
import time
from typing import Annotated
from urllib.parse import urlencode

import httpx2
from fastapi import APIRouter, Depends, Request
from fastapi.responses import RedirectResponse, Response
from redis.asyncio import Redis
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import COOKIE, Session, create_session, destroy_session, require_csrf_header
from app.config import Settings, get_settings, public_github_url
from app.deps import db_session, get_redis
from app.github.app_auth import http_transport
from app.models import User

router = APIRouter(prefix="/api/auth", tags=["auth"])
STATE_TTL_S = 600


def _safe_next(path: str | None) -> str:
    # Only same-site relative paths: never "//evil.com" or absolute URLs.
    if not path or not path.startswith("/") or path.startswith("//") or "\\" in path:
        return "/runs"
    return path


def _error_redirect(settings: Settings, reason: str) -> RedirectResponse:
    return RedirectResponse(
        f"{settings.public_base_url}/signin/error?{urlencode({'reason': reason})}", 302
    )


@router.get("/github/login")
async def login(
    redis: Annotated[Redis, Depends(get_redis)],
    settings: Annotated[Settings, Depends(get_settings)],
    next: str | None = None,
) -> RedirectResponse:
    if not settings.github_client_id:
        return _error_redirect(settings, "not_configured")
    state = secrets.token_urlsafe(24)
    await redis.set(f"oauth:state:{state}", _safe_next(next), ex=STATE_TTL_S)
    query = urlencode(
        {
            "client_id": settings.github_client_id,
            "redirect_uri": f"{settings.public_base_url}/api/auth/github/callback",
            "state": state,
            "allow_signup": "false",
        }
    )
    return RedirectResponse(f"{public_github_url(settings)}/login/oauth/authorize?{query}", 302)


@router.get("/github/callback")
async def callback(
    redis: Annotated[Redis, Depends(get_redis)],
    settings: Annotated[Settings, Depends(get_settings)],
    db: Annotated[AsyncSession, Depends(db_session)],
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
) -> RedirectResponse:
    if error:
        return _error_redirect(settings, error)
    if not code or not state:
        return _error_redirect(settings, "missing_code")
    next_path = await redis.getdel(f"oauth:state:{state}")
    if next_path is None:
        return _error_redirect(settings, "state_mismatch")
    if settings.github_client_secret is None:
        return _error_redirect(settings, "not_configured")
    async with httpx2.AsyncClient(transport=http_transport(), timeout=15) as client:
        token_resp = await client.post(
            f"{settings.github_web_url}/login/oauth/access_token",
            headers={"Accept": "application/json"},
            data={
                "client_id": settings.github_client_id,
                "code": code,
                "client_secret": settings.github_client_secret.get_secret_value(),
            },
        )
        token = token_resp.json() if token_resp.status_code == 200 else {}
        if "access_token" not in token:
            return _error_redirect(settings, str(token.get("error") or "token_exchange_failed"))
        user_resp = await client.get(
            f"{settings.github_api_url}/user",
            headers={
                "Authorization": f"Bearer {token['access_token']}",
                "Accept": "application/vnd.github+json",
            },
        )
    if user_resp.status_code != 200:
        return _error_redirect(settings, "user_lookup_failed")
    gh_user = user_resp.json()
    user = (await db.scalars(select(User).where(User.github_id == gh_user["id"]))).first()
    if user is None:
        user = User(
            github_id=gh_user["id"], login=gh_user["login"], avatar_url=gh_user.get("avatar_url")
        )
        db.add(user)
    else:
        user.login, user.avatar_url = gh_user["login"], gh_user.get("avatar_url")
    await db.commit()
    expires_in = token.get("expires_in")
    cookie = await create_session(
        redis,
        settings,
        Session(
            user_id=user.id,
            github_id=gh_user["id"],
            login=gh_user["login"],
            avatar_url=gh_user.get("avatar_url"),
            access_token=token["access_token"],
            refresh_token=token.get("refresh_token"),
            expires_at=time.time() + int(expires_in) if expires_in else None,
        ),
    )
    resp = RedirectResponse(f"{settings.public_base_url}{_safe_next(next_path)}", 302)
    resp.set_cookie(
        COOKIE,
        cookie,
        max_age=settings.session_ttl_s,
        httponly=True,
        secure=settings.public_base_url.startswith("https://"),
        samesite="lax",
        path="/",
    )
    return resp


@router.post("/logout", status_code=204, dependencies=[Depends(require_csrf_header)])
async def logout(
    request: Request,
    redis: Annotated[Redis, Depends(get_redis)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> Response:
    await destroy_session(redis, request, settings)
    resp = Response(status_code=204)
    resp.delete_cookie(COOKIE, path="/")
    return resp
