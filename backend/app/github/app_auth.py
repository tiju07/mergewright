"""GitHub App authentication: app JWT -> installation access tokens, cached until near expiry.

Tokens live only in the orchestrator (API/worker). They never enter a sandbox.
"""

import asyncio
import time
from dataclasses import dataclass, field
from datetime import datetime
from functools import lru_cache

import httpx2
from githubkit import AppAuthStrategy, GitHub, TokenAuthStrategy

from app.config import Settings, get_settings

REFRESH_MARGIN_S = 300
# One switch for every outbound GitHub HTTP call (REST, OAuth). Tests point it at the fake.
_transport: httpx2.AsyncBaseTransport | None = None


def set_http_transport(transport: httpx2.AsyncBaseTransport | None) -> None:
    global _transport
    _transport = transport
    get_github_app.cache_clear()


def http_transport() -> httpx2.AsyncBaseTransport | None:
    return _transport


@dataclass(slots=True)
class _Token:
    value: str
    expires_at: float


@dataclass(slots=True)
class GitHubApp:
    app_id: int
    private_key: str
    api_url: str = "https://api.github.com"
    transport: httpx2.AsyncBaseTransport | None = None
    _tokens: dict[int, _Token] = field(default_factory=dict)
    _locks: dict[int, asyncio.Lock] = field(default_factory=dict)

    def app_client(self) -> GitHub[AppAuthStrategy]:
        return GitHub(
            AppAuthStrategy(str(self.app_id), self.private_key),
            base_url=self.api_url,
            async_transport=self.transport,
            auto_retry=False,
        )

    async def installation_token(self, installation_id: int) -> str:
        cached = self._tokens.get(installation_id)
        if cached and cached.expires_at - REFRESH_MARGIN_S > time.time():
            return cached.value
        lock = self._locks.setdefault(installation_id, asyncio.Lock())
        async with lock:
            cached = self._tokens.get(installation_id)
            if cached and cached.expires_at - REFRESH_MARGIN_S > time.time():
                return cached.value
            async with self.app_client() as gh:
                resp = await gh.rest.apps.async_create_installation_access_token(installation_id)
            data = resp.json()
            expires = datetime.fromisoformat(data["expires_at"].replace("Z", "+00:00")).timestamp()
            self._tokens[installation_id] = _Token(data["token"], expires)
            return str(data["token"])

    async def installation_client(self, installation_id: int) -> GitHub[TokenAuthStrategy]:
        token = await self.installation_token(installation_id)
        return token_client(token, self.api_url, self.transport)

    def forget(self, installation_id: int) -> None:
        self._tokens.pop(installation_id, None)


def token_client(
    token: str, api_url: str, transport: httpx2.AsyncBaseTransport | None = None
) -> GitHub[TokenAuthStrategy]:
    return GitHub(
        TokenAuthStrategy(token), base_url=api_url, async_transport=transport, auto_retry=False
    )


class GitHubNotConfiguredError(RuntimeError):
    pass


def load_private_key(settings: Settings) -> str:
    path = settings.github_private_key_path
    if path is None or not path.exists():
        raise GitHubNotConfiguredError(
            "GITHUB_PRIVATE_KEY_PATH is unset or the file is missing (docs/github-app-setup.md)"
        )
    return path.read_text()


@lru_cache
def get_github_app() -> GitHubApp:
    s = get_settings()
    if s.github_app_id is None:
        raise GitHubNotConfiguredError("GITHUB_APP_ID is not set")
    return GitHubApp(
        s.github_app_id, load_private_key(s), api_url=s.github_api_url, transport=_transport
    )
