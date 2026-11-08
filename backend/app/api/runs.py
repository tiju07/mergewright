"""Runs API: list, detail, steps (paged + SSE), outputs, patch, cancel."""

import base64
import json
import uuid
from collections.abc import AsyncIterator
from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from fastapi.responses import PlainTextResponse, StreamingResponse
from redis.asyncio import Redis
from sqlalchemy import ColumnElement, or_, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from agent.config import parse_agent_yml
from agent.storage import ArtifactStore
from app.auth import (
    Session,
    accessible_repo_ids,
    optional_session,
    require_csrf_header,
    require_session,
)
from app.config import Settings, get_settings
from app.deps import db_session, get_redis, get_sessionmaker, get_store
from app.github.app_auth import GitHubNotConfiguredError, get_github_app
from app.github.permissions import can_write
from app.models import ACTIVE_RUN_STATUSES, Repo, Run, RunStatus, Step
from app.runs.budgets import effective_budget
from app.runs.cancel import request_cancel
from app.runs.service import TERMINAL_STATUSES, channel, publish
from app.schemas import Budget, Page, RunDetail, RunSummary, StepOut

router = APIRouter(prefix="/api", tags=["runs"])
HEARTBEAT_S = 15.0

SettingsDep = Annotated[Settings, Depends(get_settings)]
DB = Annotated[AsyncSession, Depends(db_session)]
RedisDep = Annotated[Redis, Depends(get_redis)]
OptSession = Annotated[Session | None, Depends(optional_session)]


async def visibility(redis: Redis, settings: Settings, sess: Session | None) -> ColumnElement[bool]:
    if sess is None:
        return Run.is_public.is_(True)
    ids = await accessible_repo_ids(redis, settings, sess)
    return or_(Run.is_public.is_(True), Run.repo_id.in_(ids))


def _summary(run: Run, repo: Repo | None, settings: Settings) -> dict[str, Any]:
    full = repo.full_name if repo else None
    return {
        "id": run.id,
        "repo_full_name": full,
        "issue_number": run.issue_number,
        "issue_title": run.issue_title,
        "issue_url": f"{settings.github_web_url}/{full}/issues/{run.issue_number}"
        if full and run.issue_number
        else None,
        "status": run.status,
        "trigger": run.trigger,
        "model": run.model,
        "steps": run.steps,
        "cost_usd": run.cost_usd,
        "wall_s": run.wall_s,
        "pr_number": run.pr_number,
        "pr_url": run.pr_url,
        "is_public": run.is_public,
        "created_at": run.created_at,
        "finished_at": run.finished_at,
    }


def _encode_cursor(run: Run) -> str:
    return base64.urlsafe_b64encode(f"{run.created_at.isoformat()}|{run.id}".encode()).decode()


def _decode_cursor(cursor: str) -> tuple[datetime, uuid.UUID]:
    try:
        ts, rid = base64.urlsafe_b64decode(cursor.encode()).decode().split("|", 1)
        return datetime.fromisoformat(ts), uuid.UUID(rid)
    except (ValueError, UnicodeDecodeError) as exc:
        raise HTTPException(400, "invalid cursor") from exc


@router.get("/runs")
async def list_runs(
    db: DB,
    redis: RedisDep,
    settings: SettingsDep,
    sess: OptSession,
    repo: str | None = None,
    status: RunStatus | None = None,
    cursor: str | None = None,
    q: Annotated[str | None, Query(max_length=200)] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
) -> Page[RunSummary]:
    stmt = (
        select(Run, Repo)
        .outerjoin(Repo, Run.repo_id == Repo.id)
        .where(await visibility(redis, settings, sess))
        .order_by(Run.created_at.desc(), Run.id.desc())
        .limit(limit + 1)
    )
    if repo:
        stmt = stmt.where(Repo.full_name == repo)
    if status:
        stmt = stmt.where(Run.status == status)
    if q:
        stmt = stmt.where(
            Run.issue_title.ilike(f"%{q}%")
            if not q.lstrip("#").isdigit()
            else Run.issue_number == int(q.lstrip("#"))
        )
    if cursor:
        ts, rid = _decode_cursor(cursor)
        stmt = stmt.where(tuple_(Run.created_at, Run.id) < (ts, rid))
    rows = (await db.execute(stmt)).all()
    items = [RunSummary.model_validate(_summary(r, rp, settings)) for r, rp in rows[:limit]]
    return Page[RunSummary](
        items=items, next_cursor=_encode_cursor(rows[limit - 1][0]) if len(rows) > limit else None
    )


@router.get("/replays")
async def list_replays(
    db: DB, settings: SettingsDep, limit: Annotated[int, Query(ge=1, le=100)] = 30
) -> list[RunSummary]:
    """Finished runs on the public demo repo: what visitors can watch."""
    stmt = (
        select(Run, Repo)
        .outerjoin(Repo, Run.repo_id == Repo.id)
        .where(Run.is_public.is_(True), Run.status.in_(TERMINAL_STATUSES))
        .order_by(Run.created_at.desc())
        .limit(limit)
    )
    return [
        RunSummary.model_validate(_summary(r, rp, settings))
        for r, rp in (await db.execute(stmt)).all()
    ]


async def _visible_run(
    db: AsyncSession, redis: Redis, settings: Settings, sess: Session | None, run_id: uuid.UUID
) -> tuple[Run, Repo | None]:
    row = (
        await db.execute(
            select(Run, Repo)
            .outerjoin(Repo, Run.repo_id == Repo.id)
            .where(Run.id == run_id, await visibility(redis, settings, sess))
        )
    ).first()
    if row is None:
        raise HTTPException(404, "run not found")
    return row[0], row[1]


@router.get("/runs/{run_id}")
async def get_run(
    run_id: uuid.UUID, db: DB, redis: RedisDep, settings: SettingsDep, sess: OptSession
) -> RunDetail:
    run, repo = await _visible_run(db, redis, settings, sess, run_id)
    config, _ = parse_agent_yml((repo.config or {}).get("raw") if repo else None)
    b = effective_budget(settings, config)
    can_cancel = (
        sess is not None
        and run.status in ACTIVE_RUN_STATUSES
        and (
            run.triggered_by == sess.login
            or (repo is not None and repo.id in await accessible_repo_ids(redis, settings, sess))
        )
    )
    return RunDetail.model_validate(
        {
            **_summary(run, repo, settings),
            "triggered_by": run.triggered_by,
            "input_tokens": run.input_tokens,
            "output_tokens": run.output_tokens,
            "cache_read_tokens": run.cache_read_tokens,
            "reproduced": run.reproduced,
            "repro_test_path": run.repro_test_path,
            "tests_passed": run.tests_passed,
            "suite_summary": run.suite_summary,
            "failure_reason": run.failure_reason,
            "scanner_findings": run.scanner_findings,
            "started_at": run.started_at,
            "has_patch": bool(run.patch_uri),
            "budget": Budget(
                max_steps=b.max_steps, max_cost_usd=b.max_cost_usd, max_wall_s=b.max_wall_s
            ),
            "can_cancel": can_cancel,
        }
    )


def _step_out(step: Step) -> StepOut:
    return StepOut.model_validate(
        {
            "idx": step.idx,
            "kind": step.kind,
            "tool": step.tool,
            "args": step.args,
            "output_preview": step.output_preview,
            "has_full_output": step.output_uri is not None,
            "exit_code": step.exit_code,
            "duration_ms": step.duration_ms,
            "input_tokens": step.input_tokens,
            "output_tokens": step.output_tokens,
            "created_at": step.created_at,
        }
    )


@router.get("/runs/{run_id}/steps")
async def list_steps(
    run_id: uuid.UUID,
    db: DB,
    redis: RedisDep,
    settings: SettingsDep,
    sess: OptSession,
    cursor: Annotated[int, Query(ge=-1)] = -1,
    limit: Annotated[int, Query(ge=1, le=1000)] = 500,
) -> Page[StepOut]:
    await _visible_run(db, redis, settings, sess, run_id)
    steps = list(
        await db.scalars(
            select(Step)
            .where(Step.run_id == run_id, Step.idx > cursor)
            .order_by(Step.idx)
            .limit(limit + 1)
        )
    )
    items = [_step_out(s) for s in steps[:limit]]
    return Page[StepOut](
        items=items, next_cursor=str(items[-1].idx) if len(steps) > limit else None
    )


@router.get("/runs/{run_id}/steps/{idx}/output", response_class=PlainTextResponse)
async def step_output(
    run_id: uuid.UUID,
    idx: int,
    db: DB,
    redis: RedisDep,
    settings: SettingsDep,
    sess: OptSession,
    store: Annotated[ArtifactStore, Depends(get_store)],
) -> PlainTextResponse:
    """Full tool output. Served by the API (not a bucket URL) so visibility rules apply and the
    browser never needs cross-origin access to object storage."""
    await _visible_run(db, redis, settings, sess, run_id)
    step = (await db.scalars(select(Step).where(Step.run_id == run_id, Step.idx == idx))).first()
    if step is None:
        raise HTTPException(404, "step not found")
    text = (
        (await store.get(step.output_uri)).decode(errors="replace")
        if step.output_uri
        else step.output_preview or ""
    )
    return PlainTextResponse(
        text,
        headers={"Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff"},
    )


@router.get("/runs/{run_id}/patch", response_class=PlainTextResponse)
async def get_patch(
    run_id: uuid.UUID,
    db: DB,
    redis: RedisDep,
    settings: SettingsDep,
    sess: OptSession,
    store: Annotated[ArtifactStore, Depends(get_store)],
) -> PlainTextResponse:
    run, _ = await _visible_run(db, redis, settings, sess, run_id)
    if not run.patch_uri:
        raise HTTPException(404, "no patch yet")
    return PlainTextResponse(
        (await store.get(run.patch_uri)).decode(errors="replace"),
        media_type="text/x-diff",
        headers={"X-Content-Type-Options": "nosniff"},
    )


@router.post("/runs/{run_id}/cancel", status_code=202, dependencies=[Depends(require_csrf_header)])
async def cancel_run(
    run_id: uuid.UUID,
    db: DB,
    redis: RedisDep,
    settings: SettingsDep,
    sess: Annotated[Session, Depends(require_session)],
) -> dict[str, str]:
    run, repo = await _visible_run(db, redis, settings, sess, run_id)
    if run.status not in ACTIVE_RUN_STATUSES:
        raise HTTPException(409, "run is not active")
    allowed = run.triggered_by == sess.login
    if not allowed and repo is not None:
        try:
            gh = await get_github_app().installation_client(repo.installation_id)
        except GitHubNotConfiguredError as exc:
            raise HTTPException(503, "GitHub App not configured") from exc
        owner, name = repo.full_name.split("/", 1)
        allowed = await can_write(gh, owner, name, sess.login)
    if not allowed:
        raise HTTPException(
            403, "only the person who started the run or a maintainer can cancel it"
        )
    await request_cancel(redis, run_id)
    await publish(redis, run_id, "status", {"status": run.status.value, "cancel_requested": True})
    return {"status": "cancel_requested"}


def sse(event: str, data: Any, event_id: int | None = None) -> str:
    head = f"id: {event_id}\n" if event_id is not None else ""
    payload = json.dumps(data, default=str, separators=(",", ":"))
    return f"{head}event: {event}\ndata: {payload}\n\n"


@router.get("/runs/{run_id}/steps/stream", response_class=StreamingResponse)
async def stream_steps(
    run_id: uuid.UUID,
    request: Request,
    db: DB,
    redis: RedisDep,
    settings: SettingsDep,
    sess: OptSession,
    after: Annotated[int, Query(ge=-1)] = -1,
    last_event_id: Annotated[str | None, Header()] = None,
) -> StreamingResponse:
    """Server-sent events: `step`, `status`, `budget`, `done`, `error`, plus heartbeats.
    Resumes after `after` (or Last-Event-ID) so a reconnecting client misses nothing."""
    await _visible_run(db, redis, settings, sess, run_id)
    start = max(after, int(last_event_id) if last_event_id and last_event_id.isdigit() else -1)
    sessions = get_sessionmaker()

    async def gen() -> AsyncIterator[str]:
        pubsub = redis.pubsub()
        await pubsub.subscribe(channel(run_id))  # subscribe before the backlog read: no gap
        last = start
        try:
            async with sessions() as s:
                for step in await s.scalars(
                    select(Step).where(Step.run_id == run_id, Step.idx > start).order_by(Step.idx)
                ):
                    yield sse("step", _step_out(step).model_dump(mode="json"), step.idx)
                    last = step.idx
                run = await s.get(Run, run_id)
            if run is None:
                yield sse("error", {"message": "run disappeared"})
                return
            yield sse(
                "status",
                {
                    "status": run.status.value,
                    "pr_url": run.pr_url,
                    "failure_reason": run.failure_reason,
                },
            )
            if run.status in TERMINAL_STATUSES:
                yield sse("done", {"status": run.status.value, "pr_url": run.pr_url})
                return
            while not await request.is_disconnected():
                msg = await pubsub.get_message(ignore_subscribe_messages=True, timeout=HEARTBEAT_S)
                if msg is None:
                    yield ": heartbeat\n\n"
                    async with sessions() as s:
                        current = await s.get(Run, run_id)
                    if current is not None and current.status in TERMINAL_STATUSES:
                        yield sse(
                            "done", {"status": current.status.value, "pr_url": current.pr_url}
                        )
                        return
                    continue
                ev = json.loads(msg["data"])
                if ev["event"] == "step":
                    if ev["data"]["idx"] <= last:
                        continue
                    last = ev["data"]["idx"]
                    yield sse("step", ev["data"], last)
                else:
                    yield sse(ev["event"], ev["data"])
                if ev["event"] == "done":
                    return
        except ConnectionError:
            return
        finally:
            await pubsub.unsubscribe(channel(run_id))
            await pubsub.aclose()  # type: ignore[no-untyped-call]

    return StreamingResponse(
        gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
