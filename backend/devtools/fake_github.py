"""A small fake of the GitHub REST + OAuth endpoints the app uses.

Used in-process by the test suite (via httpx2.ASGITransport) and as a container in the
end-to-end compose profile (`uvicorn devtools.fake_github:app`). Never deployed.

State is seeded and inspected through /_fake/* endpoints.
"""

import asyncio
import base64
import os
import time
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlencode

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, RedirectResponse, Response
from pydantic import BaseModel, Field


class FakeState(BaseModel):
    permissions: dict[str, str] = Field(default_factory=dict)  # "owner/repo:login" -> role
    issues: dict[str, dict[str, Any]] = Field(default_factory=dict)  # "owner/repo#n"
    files: dict[str, str] = Field(default_factory=dict)  # "owner/repo:path" -> text
    labels: dict[str, list[str]] = Field(default_factory=dict)
    comments: list[dict[str, Any]] = Field(default_factory=list)
    pulls: list[dict[str, Any]] = Field(default_factory=list)
    calls: list[str] = Field(default_factory=list)
    users: dict[str, dict[str, Any]] = Field(default_factory=dict)  # oauth code -> user
    user_repos: dict[str, list[dict[str, Any]]] = Field(default_factory=dict)  # login -> repos
    tokens_issued: int = 0


def create_app(state: FakeState | None = None, state_file: Path | None = None) -> FastAPI:
    """`state_file` (demo mode) persists state across restarts; tests keep it in memory."""
    app = FastAPI(title="fake-github")
    if state is None and state_file is not None and state_file.exists():
        state = FakeState.model_validate_json(state_file.read_text())
    app.state.fake = state or FakeState()

    if state_file is not None:

        @app.middleware("http")
        async def persist(
            request: Request, call_next: Callable[[Request], Awaitable[Response]]
        ) -> Response:
            response = await call_next(request)
            if request.method != "GET":
                data = request.app.state.fake.model_dump_json()
                await asyncio.to_thread(state_file.write_text, data)
            return response

    def st(request: Request) -> FakeState:
        s: FakeState = request.app.state.fake
        s.calls.append(f"{request.method} {request.url.path}")
        return s

    @app.post("/_fake/reset")
    async def reset(request: Request, body: FakeState) -> dict[str, str]:
        request.app.state.fake = body
        return {"status": "ok"}

    @app.get("/_fake/state")
    async def dump(request: Request) -> FakeState:
        return request.app.state.fake  # type: ignore[no-any-return]

    @app.post("/app/installations/{installation_id}/access_tokens", status_code=201)
    async def access_token(installation_id: int, request: Request) -> dict[str, Any]:
        s = st(request)
        s.tokens_issued += 1
        expires = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() + 3600))
        return {"token": f"ghs_fake_{installation_id}_{s.tokens_issued}", "expires_at": expires}

    @app.get("/repos/{owner}/{repo}/collaborators/{login}/permission")
    async def permission(owner: str, repo: str, login: str, request: Request) -> dict[str, Any]:
        role = st(request).permissions.get(f"{owner}/{repo}:{login}", "read")
        legacy = {"maintain": "write", "triage": "read"}.get(role, role)
        return {"permission": legacy, "role_name": role, "user": {"login": login}}

    @app.get("/repos/{owner}/{repo}")
    async def get_repo(owner: str, repo: str, request: Request) -> dict[str, Any]:
        st(request)
        return {"id": 1, "full_name": f"{owner}/{repo}", "default_branch": "main", "private": False}

    @app.get("/repos/{owner}/{repo}/issues/{number}")
    async def get_issue(owner: str, repo: str, number: int, request: Request) -> dict[str, Any]:
        issue = st(request).issues.get(f"{owner}/{repo}#{number}")
        if issue is None:
            raise HTTPException(404, "Not Found")
        return {"number": number, "labels": [], "body": "", **issue}

    @app.get("/repos/{owner}/{repo}/issues/{number}/comments")
    async def list_comments(
        owner: str, repo: str, number: int, request: Request
    ) -> list[dict[str, Any]]:
        s = st(request)
        full = f"{owner}/{repo}"
        return [
            c
            for c in s.comments
            if c["repo"] == full and c["number"] == number and not c.get("bot")
        ]

    @app.post("/repos/{owner}/{repo}/issues/{number}/comments", status_code=201)
    async def create_comment(
        owner: str, repo: str, number: int, request: Request
    ) -> dict[str, Any]:
        s = st(request)
        body = (await request.json())["body"]
        cid = len(s.comments) + 1
        s.comments.append(
            {"id": cid, "repo": f"{owner}/{repo}", "number": number, "body": body, "bot": True}
        )
        return {"id": cid, "body": body}

    @app.patch("/repos/{owner}/{repo}/issues/comments/{comment_id}")
    async def update_comment(
        owner: str, repo: str, comment_id: int, request: Request
    ) -> dict[str, Any]:
        s = st(request)
        body = (await request.json())["body"]
        for c in s.comments:
            if c["id"] == comment_id:
                c["body"] = body
        return {"id": comment_id, "body": body}

    @app.post("/repos/{owner}/{repo}/labels", status_code=201)
    async def create_label(owner: str, repo: str, request: Request) -> JSONResponse:
        s = st(request)
        name = (await request.json())["name"]
        existing = s.labels.setdefault(f"{owner}/{repo}", [])
        if name in existing:
            return JSONResponse({"message": "Validation Failed"}, status_code=422)
        existing.append(name)
        return JSONResponse({"name": name}, status_code=201)

    @app.get("/repos/{owner}/{repo}/contents/{path:path}")
    async def contents(owner: str, repo: str, path: str, request: Request) -> dict[str, Any]:
        text = st(request).files.get(f"{owner}/{repo}:{path}")
        if text is None:
            raise HTTPException(404, "Not Found")
        encoded = base64.b64encode(text.encode()).decode()
        return {"type": "file", "encoding": "base64", "content": encoded, "path": path}

    @app.post("/repos/{owner}/{repo}/pulls", status_code=201)
    async def create_pull(owner: str, repo: str, request: Request) -> dict[str, Any]:
        s = st(request)
        data = await request.json()
        number = 100 + len(s.pulls)
        pr = {
            **data,
            "number": number,
            "repo": f"{owner}/{repo}",
            "html_url": f"https://github.com/{owner}/{repo}/pull/{number}",
        }
        s.pulls.append(pr)
        return pr

    @app.get("/repos/{owner}/{repo}/pulls/{number}/reviews")
    async def reviews(owner: str, repo: str, number: int, request: Request) -> list[dict[str, Any]]:
        st(request)
        return [{"id": 1, "state": "CHANGES_REQUESTED", "body": "Please also handle empty input."}]

    @app.get("/repos/{owner}/{repo}/pulls/{number}/comments")
    async def review_comments(
        owner: str, repo: str, number: int, request: Request
    ) -> list[dict[str, Any]]:
        st(request)
        return []

    # ---- OAuth (user-to-server) ----------------------------------------------------------
    @app.get("/login/oauth/authorize")
    async def authorize(request: Request, redirect_uri: str, state: str) -> RedirectResponse:
        st(request)
        return RedirectResponse(
            f"{redirect_uri}?{urlencode({'code': 'demo', 'state': state})}", 302
        )

    @app.post("/login/oauth/access_token")
    async def oauth_token(request: Request) -> dict[str, Any]:
        s = st(request)
        # Parsed by hand to avoid a python-multipart dependency for one form.
        form = {k: v[0] for k, v in parse_qs((await request.body()).decode()).items()}
        if form.get("grant_type") == "refresh_token":
            return {"access_token": "gho_refreshed", "refresh_token": "ghr_2", "expires_in": 28800}
        code = str(form.get("code"))
        if code not in s.users:
            return {"error": "bad_verification_code"}
        return {"access_token": f"gho_{code}", "refresh_token": "ghr_1", "expires_in": 28800}

    def _user_for(request: Request) -> dict[str, Any]:
        s = st(request)
        token = (
            request.headers.get("authorization", "").removeprefix("Bearer ").removeprefix("token ")
        )
        user = s.users.get(token.removeprefix("gho_"))
        if user is None:
            raise HTTPException(401, "Bad credentials")
        return user

    @app.get("/user")
    async def user(request: Request) -> dict[str, Any]:
        return _user_for(request)

    @app.get("/user/installations")
    async def user_installations(request: Request) -> dict[str, Any]:
        u = _user_for(request)
        repos = request.app.state.fake.user_repos.get(u["login"], [])
        ids = sorted({r["installation_id"] for r in repos})
        return {"total_count": len(ids), "installations": [{"id": i} for i in ids]}

    @app.get("/user/installations/{installation_id}/repositories")
    async def user_install_repos(installation_id: int, request: Request) -> dict[str, Any]:
        u = _user_for(request)
        mine = request.app.state.fake.user_repos.get(u["login"], [])
        repos = [r for r in mine if r["installation_id"] == installation_id]
        return {"total_count": len(repos), "repositories": repos}

    return app


_state_file = os.environ.get("FAKE_GITHUB_STATE_FILE")
app = create_app(state_file=Path(_state_file) if _state_file else None)
