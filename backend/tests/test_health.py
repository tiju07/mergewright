from collections.abc import AsyncIterator

from fastapi.testclient import TestClient
from redis.exceptions import ConnectionError as RedisConnectionError
from sqlalchemy.exc import OperationalError

from app.deps import db_session, get_redis
from app.main import app


class _DeadSession:
    async def execute(self, *_: object) -> None:
        raise OperationalError("SELECT 1", None, ConnectionRefusedError())


class _DeadRedis:
    async def ping(self) -> bool:
        raise RedisConnectionError("refused")


async def _dead_session() -> AsyncIterator[_DeadSession]:
    yield _DeadSession()


def test_health_ok() -> None:
    assert TestClient(app).get("/health").json() == {"status": "ok"}


def test_ready_reports_degraded_dependencies() -> None:
    app.dependency_overrides[db_session] = _dead_session
    app.dependency_overrides[get_redis] = _DeadRedis
    try:
        res = TestClient(app).get("/ready")
    finally:
        app.dependency_overrides.clear()
    assert res.status_code == 503
    assert res.json() == {"status": "degraded", "database": False, "redis": False}


def test_metrics_exposed_in_prometheus_format() -> None:
    res = TestClient(app).get("/metrics")
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("text/plain")
