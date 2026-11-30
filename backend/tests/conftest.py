"""Shared fixtures: real Postgres + Redis (testcontainers), the in-process fake GitHub, and app
settings pointed at all of them. Containers start lazily, only for tests that ask for them."""

import os
from argparse import Namespace
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx2
import pytest
from alembic.config import Config
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import FastAPI
from sqlalchemy import text
from testcontainers.community.postgres import PostgresContainer
from testcontainers.core.container import DockerContainer
from testcontainers.core.wait_strategies import LogMessageWaitStrategy

from alembic import command
from app.github.app_auth import get_github_app
from devtools.fake_github import FakeState, create_app

BACKEND = Path(__file__).resolve().parents[1]
WEBHOOK_SECRET = "whsec_test"
FAKE_GH = "http://fake-github"


@pytest.fixture(scope="session")
def pg_url() -> Iterator[str]:
    with PostgresContainer("postgres:16.15-trixie", driver="asyncpg") as pg:
        url = pg.get_connection_url()
        cfg = Config(BACKEND / "alembic.ini", cmd_opts=Namespace(x=[f"url={url}"]))
        command.upgrade(cfg, "head")
        command.check(cfg)  # models and migrations have not drifted
        yield url


@pytest.fixture(scope="session")
def redis_url() -> Iterator[str]:
    container = DockerContainer("redis:8.8.3-trixie").with_exposed_ports(6379)
    container.waiting_for(LogMessageWaitStrategy("Ready to accept connections"))
    with container as r:
        yield f"redis://{r.get_container_host_ip()}:{r.get_exposed_port(6379)}/0"


@pytest.fixture(scope="session")
def fake_github() -> FastAPI:
    return create_app()


@pytest.fixture(scope="session")
def app_env(
    pg_url: str, redis_url: str, fake_github: FastAPI, tmp_path_factory: pytest.TempPathFactory
) -> Iterator[dict[str, str]]:
    from app import deps
    from app.config import get_settings
    from app.github import app_auth

    root = tmp_path_factory.mktemp("env")
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pem = root / "app.pem"
    pem.write_bytes(
        key.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        )
    )
    (root / "results").mkdir()
    env = {
        "DATABASE_URL": pg_url,
        "REDIS_URL": redis_url,
        "ENVIRONMENT": "test",
        "GITHUB_APP_ID": "12345",
        "GITHUB_APP_SLUG": "mergewright-test",
        "GITHUB_PRIVATE_KEY_PATH": str(pem),
        "GITHUB_WEBHOOK_SECRET": WEBHOOK_SECRET,
        "GITHUB_CLIENT_ID": "Iv1.test",
        "GITHUB_CLIENT_SECRET": "cs",
        "SESSION_SECRET": "s" * 48,
        "GITHUB_API_URL": FAKE_GH,
        "GITHUB_WEB_URL": FAKE_GH,
        "PUBLIC_BASE_URL": "http://testserver",
        "ARTIFACTS_DIR": str(root / "artifacts"),
        "RESULTS_DIR": str(root / "results"),
        "PUBLIC_DEMO_REPO": "acme/demo",
        "INSTALLATION_DAILY_BUDGET_USD": "10",
        "ANTHROPIC_API_KEY": "",
    }
    old = {k: os.environ.get(k) for k in env}
    os.environ.update(env)
    for fn in (
        get_settings,
        deps.get_engine,
        deps.get_sessionmaker,
        deps.get_redis,
        deps.get_store,
    ):
        fn.cache_clear()
    app_auth.set_http_transport(httpx2.ASGITransport(app=fake_github))
    yield env
    app_auth.set_http_transport(None)
    for k, v in old.items():
        if v is None:
            os.environ.pop(k, None)
        else:
            os.environ[k] = v
    for fn in (
        get_settings,
        deps.get_engine,
        deps.get_sessionmaker,
        deps.get_redis,
        deps.get_store,
    ):
        fn.cache_clear()


@pytest.fixture
async def clean(app_env: dict[str, str], fake_github: FastAPI) -> FakeState:
    """Empty database, empty Redis, fresh fake-GitHub state for each test."""
    from app.deps import get_engine, get_redis

    async with get_engine().begin() as conn:
        await conn.execute(
            text("TRUNCATE users, installations, repos, runs, steps, eval_runs, eval_items CASCADE")
        )
    await get_redis().flushdb()
    get_github_app.cache_clear()  # drop cached installation tokens
    state = FakeState()
    fake_github.state.fake = state
    return state


class EnqueueRecorder:
    def __init__(self) -> None:
        self.jobs: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []

    async def __call__(self, fn: str, *args: Any, **kwargs: Any) -> None:
        self.jobs.append((fn, args, kwargs))

    async def enqueue_job(self, fn: str, *args: Any, **kwargs: Any) -> None:
        await self(fn, *args, **kwargs)
