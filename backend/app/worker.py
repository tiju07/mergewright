"""arq worker entrypoint: `arq app.worker.WorkerSettings`."""

from typing import Any, ClassVar

from arq.connections import RedisSettings

from app.config import get_settings
from app.telemetry import configure_logging, configure_tracing


async def ping(_ctx: dict[str, Any]) -> str:
    """Liveness probe job; lets operators verify the queue end to end."""
    return "pong"


async def startup(_ctx: dict[str, Any]) -> None:
    settings = get_settings()
    configure_logging(settings)
    configure_tracing(settings, "worker")


class WorkerSettings:
    functions: ClassVar = [ping]
    on_startup = startup
    redis_settings = RedisSettings.from_dsn(get_settings().redis_url)
    # Agent runs are long; arq's 300 s default would kill them mid-flight.
    job_timeout = get_settings().max_wall_seconds + 300
    max_jobs = 2
