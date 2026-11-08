from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from redis.asyncio import Redis
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import Session, accessible_repo_ids, require_csrf_header, require_session
from app.config import Settings, get_settings
from app.deps import db_session, get_redis
from app.github.app_auth import GitHubNotConfiguredError, get_github_app
from app.github.permissions import can_write
from app.models import Installation, Repo
from app.schemas import InstallationOut, RepoOut, RepoPatch

router = APIRouter(prefix="/api", tags=["repos"])
DB = Annotated[AsyncSession, Depends(db_session)]
SessionDep = Annotated[Session, Depends(require_session)]


@router.get("/repos")
async def list_repos(
    db: DB,
    sess: SessionDep,
    redis: Annotated[Redis, Depends(get_redis)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> list[RepoOut]:
    ids = await accessible_repo_ids(redis, settings, sess)
    rows = await db.scalars(select(Repo).where(Repo.id.in_(ids)).order_by(Repo.full_name))
    return [RepoOut.model_validate(r) for r in rows]


@router.patch("/repos/{repo_id}", dependencies=[Depends(require_csrf_header)])
async def update_repo(
    repo_id: int,
    body: RepoPatch,
    db: DB,
    sess: SessionDep,
    redis: Annotated[Redis, Depends(get_redis)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> RepoOut:
    if repo_id not in await accessible_repo_ids(redis, settings, sess):
        raise HTTPException(404, "repository not found")
    repo = await db.get(Repo, repo_id)
    if repo is None:
        raise HTTPException(404, "repository not found")
    try:
        gh = await get_github_app().installation_client(repo.installation_id)
    except GitHubNotConfiguredError as exc:
        raise HTTPException(503, "GitHub App not configured") from exc
    owner, name = repo.full_name.split("/", 1)
    if not await can_write(gh, owner, name, sess.login):
        raise HTTPException(403, "write access to the repository is required")
    repo.enabled = body.enabled
    await db.commit()
    return RepoOut.model_validate(repo)


@router.get("/installs")
async def list_installs(
    db: DB,
    sess: SessionDep,
    redis: Annotated[Redis, Depends(get_redis)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> list[InstallationOut]:
    ids = await accessible_repo_ids(redis, settings, sess)
    rows = await db.scalars(
        select(Installation)
        .join(Repo, Repo.installation_id == Installation.id)
        .where(Repo.id.in_(ids))
        .distinct()
        .order_by(Installation.account_login)
    )
    return [InstallationOut.model_validate(r) for r in rows]
