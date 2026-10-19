from typing import Annotated, Literal

import structlog
from fastapi import APIRouter, Depends, Response
from prometheus_client import CONTENT_TYPE_LATEST, generate_latest
from pydantic import BaseModel
from redis.asyncio import Redis
from redis.exceptions import RedisError
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.deps import db_session, get_redis

router = APIRouter(tags=["health"])
log = structlog.get_logger()


class Health(BaseModel):
    status: Literal["ok"] = "ok"


class Readiness(BaseModel):
    status: Literal["ok", "degraded"]
    database: bool
    redis: bool


@router.get("/health")
async def health() -> Health:
    return Health()


@router.get("/ready", responses={503: {"model": Readiness}})
async def ready(
    response: Response,
    session: Annotated[AsyncSession, Depends(db_session)],
    redis: Annotated[Redis, Depends(get_redis)],
) -> Readiness:
    try:
        await session.execute(text("SELECT 1"))
        db_ok = True
    except (SQLAlchemyError, OSError) as exc:
        log.warning("ready.database_unavailable", error=str(exc))
        db_ok = False
    try:
        redis_ok = bool(await redis.ping())
    except (RedisError, OSError) as exc:
        log.warning("ready.redis_unavailable", error=str(exc))
        redis_ok = False
    ok = db_ok and redis_ok
    if not ok:
        response.status_code = 503
    return Readiness(status="ok" if ok else "degraded", database=db_ok, redis=redis_ok)


@router.get("/metrics", include_in_schema=False)
async def metrics() -> Response:
    return Response(generate_latest(), media_type=CONTENT_TYPE_LATEST)
