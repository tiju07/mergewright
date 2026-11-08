"""Run lifecycle helpers shared by the API and the worker."""

import json
import uuid
from typing import Any

from redis.asyncio import Redis
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings
from app.models import ACTIVE_RUN_STATUSES, Repo, Run, RunStatus, RunTrigger

TERMINAL_STATUSES = frozenset(set(RunStatus) - set(ACTIVE_RUN_STATUSES))


def channel(run_id: uuid.UUID | str) -> str:
    return f"run:{run_id}"


async def publish(redis: Redis, run_id: uuid.UUID | str, event: str, data: dict[str, Any]) -> None:
    await redis.publish(channel(run_id), json.dumps({"event": event, "data": data}, default=str))


def run_url(settings: Settings, run_id: uuid.UUID | str) -> str:
    return f"{settings.public_base_url.rstrip('/')}/runs/{run_id}"


async def create_run(
    session: AsyncSession,
    *,
    repo: Repo,
    issue_number: int,
    issue_title: str,
    trigger: RunTrigger,
    triggered_by: str,
    model: str,
    is_public: bool,
    head_branch: str | None = None,
    pr_number: int | None = None,
) -> Run | None:
    """Insert a queued run, or return None if the issue already has an active one (enforced by a
    partial unique index, so two simultaneous triggers can't both win)."""
    run = Run(
        repo_id=repo.id,
        issue_number=issue_number,
        issue_title=issue_title[:500],
        trigger=trigger,
        triggered_by=triggered_by,
        status=RunStatus.QUEUED,
        model=model,
        is_public=is_public,
        head_branch=head_branch,
        pr_number=pr_number,
    )
    session.add(run)
    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()
        return None
    return run


async def active_run(session: AsyncSession, repo_id: int, issue_number: int) -> Run | None:
    result = await session.scalars(
        select(Run).where(
            Run.repo_id == repo_id,
            Run.issue_number == issue_number,
            Run.status.in_(ACTIVE_RUN_STATUSES),
        )
    )
    return result.first()
