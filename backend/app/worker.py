"""arq worker entrypoint: `arq app.worker.WorkerSettings`."""

import asyncio
from typing import Any, ClassVar

import structlog
from arq import cron
from arq.connections import RedisSettings
from prometheus_client import start_http_server

from agent.sandbox import reap_expired
from app.config import get_settings
from app.deps import get_redis, get_sessionmaker, get_store
from app.github.app_auth import GitHubNotConfiguredError, get_github_app
from app.runs.tasks import WorkerDeps, execute_run, process_webhook, reap_sandboxes
from app.telemetry import configure_logging, configure_tracing

log = structlog.get_logger()


async def ping(_ctx: dict[str, Any]) -> str:
    """Liveness probe job; lets operators verify the queue end to end."""
    return "pong"


async def startup(ctx: dict[str, Any]) -> None:
    settings = get_settings()
    configure_logging(settings)
    configure_tracing(settings, "worker")
    start_http_server(settings.worker_metrics_port)
    # A crashed worker can leave sandboxes behind; clear any past their lifetime.
    await asyncio.to_thread(reap_expired)

    async def enqueue(fn: str, *args: Any, **kwargs: Any) -> Any:
        return await ctx["redis"].enqueue_job(fn, *args, **kwargs)

    try:
        github = get_github_app()
    except GitHubNotConfiguredError as exc:
        log.warning("worker.github_not_configured", error=str(exc))
        github = None
    ctx["deps"] = WorkerDeps(
        settings=settings,
        sessions=get_sessionmaker(),
        redis=get_redis(),
        github=github,
        enqueue=enqueue,
        store=get_store(),
    )


class WorkerSettings:
    functions: ClassVar = [ping, process_webhook, execute_run]
    cron_jobs: ClassVar = [cron(reap_sandboxes, minute={0, 10, 20, 30, 40, 50})]  # type: ignore[arg-type]
    on_startup = startup
    redis_settings = RedisSettings.from_dsn(get_settings().redis_url)
    # Agent runs are long; arq's 300 s default would kill them mid-flight.
    job_timeout = get_settings().max_wall_seconds + 600
    max_jobs = 2
    # A run must not be retried automatically: it costs money and posts comments.
    max_tries = 1
