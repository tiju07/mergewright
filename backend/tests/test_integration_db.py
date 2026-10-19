"""Migrations and readiness against real Postgres and Redis (testcontainers)."""

import uuid
from argparse import Namespace
from collections.abc import AsyncIterator, Iterator
from pathlib import Path

import pytest
from alembic.config import Config
from fastapi.testclient import TestClient
from redis.asyncio import Redis
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from testcontainers.community.postgres import PostgresContainer
from testcontainers.core.container import DockerContainer
from testcontainers.core.wait_strategies import LogMessageWaitStrategy

from alembic import command
from app.deps import db_session, get_redis
from app.main import app
from app.models import Installation, Repo, Run, RunStatus, RunTrigger

pytestmark = pytest.mark.docker
BACKEND = Path(__file__).resolve().parents[1]


@pytest.fixture(scope="module")
def pg_url() -> Iterator[str]:
    with PostgresContainer("postgres:16.15-trixie", driver="asyncpg") as pg:
        url = pg.get_connection_url()
        cfg = Config(BACKEND / "alembic.ini", cmd_opts=Namespace(x=[f"url={url}"]))
        command.upgrade(cfg, "head")
        command.check(cfg)  # models and migrations have not drifted
        yield url


@pytest.fixture(scope="module")
def redis_url() -> Iterator[str]:
    container = DockerContainer("redis:8.8.3-trixie").with_exposed_ports(6379)
    container.waiting_for(LogMessageWaitStrategy("Ready to accept connections"))
    with container as r:
        yield f"redis://{r.get_container_host_ip()}:{r.get_exposed_port(6379)}/0"


@pytest.fixture
async def sessions(pg_url: str) -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    engine = create_async_engine(pg_url)
    yield async_sessionmaker(engine, expire_on_commit=False)
    await engine.dispose()


async def test_one_active_run_per_issue(sessions: async_sessionmaker[AsyncSession]) -> None:
    repo_id = uuid.uuid4().int % 10**9

    def run(status: RunStatus) -> Run:
        return Run(
            repo_id=repo_id,
            issue_number=7,
            issue_title="t",
            trigger=RunTrigger.LABEL,
            model="m",
            status=status,
        )

    async with sessions() as s:
        s.add(Installation(id=repo_id, account_login="acme", account_type="Organization"))
        s.add(Repo(id=repo_id, installation_id=repo_id, full_name="acme/x"))
        await s.flush()
        s.add_all([run(RunStatus.SUCCEEDED), run(RunStatus.FAILED), run(RunStatus.QUEUED)])
        await s.commit()
        s.add(run(RunStatus.RUNNING))
        with pytest.raises(IntegrityError):
            await s.commit()


def test_ready_ok_with_live_dependencies(pg_url: str, redis_url: str) -> None:
    engine = create_async_engine(pg_url)
    maker = async_sessionmaker(engine)

    async def session() -> AsyncIterator[AsyncSession]:
        async with maker() as s:
            yield s

    app.dependency_overrides[db_session] = session
    app.dependency_overrides[get_redis] = lambda: Redis.from_url(redis_url)
    try:
        res = TestClient(app).get("/ready")
    finally:
        app.dependency_overrides.clear()
    assert res.json() == {"status": "ok", "database": True, "redis": True}
