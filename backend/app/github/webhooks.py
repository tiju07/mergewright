"""GitHub webhooks: verify, dedupe, enqueue (fast path), then handle in the worker."""

import hashlib
import hmac
import json
import re
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Annotated, Any

import structlog
from fastapi import APIRouter, Depends, Header, HTTPException, Request
from prometheus_client import Counter
from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.config import Settings, get_settings
from app.deps import get_arq, get_redis
from app.github import comments
from app.github.app_auth import GitHubApp, GitHubNotConfiguredError
from app.github.labels import ensure_trigger_label
from app.github.permissions import can_write, is_bot
from app.models import Installation, Repo, RunTrigger
from app.runs.budgets import spent_today
from app.runs.cancel import request_cancel
from app.runs.service import active_run, create_run, publish, run_url

log = structlog.get_logger()
router = APIRouter(tags=["github"])
HANDLED_EVENTS = frozenset(
    {"issues", "issue_comment", "pull_request_review", "installation", "installation_repositories"}
)
WEBHOOKS = Counter("mergewright_webhooks_total", "Webhook deliveries", ["event", "outcome"])
DEDUPE_TTL_S = 7 * 24 * 3600
COMMAND = re.compile(r"^/agent\s+(attempt|stop)\b(.*)$", re.I | re.M)
BRANCH_PREFIX = "mergewright/"
REPLAY_MODEL_LABEL = "recorded replay (no LLM)"


def verify_signature(secret: str, body: bytes, signature: str | None) -> bool:
    if not signature or not signature.startswith("sha256="):
        return False
    expected = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature.removeprefix("sha256="))


@router.post("/github/webhook", status_code=202)
async def receive(
    request: Request,
    redis: Annotated[Redis, Depends(get_redis)],
    settings: Annotated[Settings, Depends(get_settings)],
    x_github_event: Annotated[str, Header()],
    x_github_delivery: Annotated[str, Header()],
    x_hub_signature_256: Annotated[str | None, Header()] = None,
) -> dict[str, str]:
    if settings.github_webhook_secret is None:
        raise HTTPException(503, "webhook secret not configured")
    body = await request.body()
    if not verify_signature(
        settings.github_webhook_secret.get_secret_value(), body, x_hub_signature_256
    ):
        WEBHOOKS.labels(x_github_event, "bad_signature").inc()
        raise HTTPException(401, "invalid signature")
    if not await redis.set(f"gh:delivery:{x_github_delivery}", "1", nx=True, ex=DEDUPE_TTL_S):
        WEBHOOKS.labels(x_github_event, "duplicate").inc()
        return {"status": "duplicate"}
    if x_github_event not in HANDLED_EVENTS:
        WEBHOOKS.labels(x_github_event, "ignored").inc()
        return {"status": "ignored"}
    arq = await get_arq()
    await arq.enqueue_job(
        "process_webhook", x_github_event, body.decode(), _job_id=f"wh:{x_github_delivery}"
    )
    WEBHOOKS.labels(x_github_event, "queued").inc()
    return {"status": "queued"}


Enqueue = Callable[..., Awaitable[Any]]


@dataclass(slots=True)
class Deps:
    settings: Settings
    sessions: async_sessionmaker[AsyncSession]
    redis: Redis
    github: GitHubApp | None
    enqueue: Enqueue

    @property
    def app(self) -> GitHubApp:
        if self.github is None:
            raise GitHubNotConfiguredError("GitHub App credentials are not configured")
        return self.github


async def handle_event(d: Deps, event: str, payload: dict[str, Any]) -> str:
    action = payload.get("action")
    sender = payload.get("sender") or {}
    if event == "installation":
        return await _installation(d, payload)
    if event == "installation_repositories":
        return await _installation_repositories(d, payload)
    if is_bot(sender, d.settings.github_app_slug):
        return "ignored: bot sender"
    if event == "issues" and action == "labeled":
        if (payload.get("label") or {}).get("name") != d.settings.trigger_label:
            return "ignored: other label"
        if payload["issue"].get("pull_request"):
            return "ignored: label on a pull request"
        labels = {lbl["name"] for lbl in payload["issue"].get("labels", [])}
        return await _trigger(d, payload, RunTrigger.LABEL, hard="agent:hard" in labels)
    if event == "issue_comment" and action == "created":
        if (payload["comment"].get("performed_via_github_app") or {}).get(
            "id"
        ) == d.settings.github_app_id:
            return "ignored: own comment"
        m = COMMAND.search(payload["comment"].get("body") or "")
        if not m:
            return "ignored: no command"
        if payload["issue"].get("pull_request") and m.group(1).lower() == "attempt":
            return "ignored: attempt on a pull request"
        if m.group(1).lower() == "stop":
            return await _stop(d, payload)
        return await _trigger(d, payload, RunTrigger.COMMENT, hard="--hard" in m.group(2))
    if event == "pull_request_review" and action == "submitted":
        return await _review(d, payload)
    return "ignored"


def _split(full_name: str) -> tuple[str, str]:
    owner, name = full_name.split("/", 1)
    return owner, name


async def _upsert_repos(
    session: AsyncSession, installation_id: int, repos: list[dict[str, Any]]
) -> list[Repo]:
    out = []
    for r in repos:
        row = await session.get(Repo, r["id"])
        if row is None:
            row = Repo(
                id=r["id"],
                installation_id=installation_id,
                full_name=r["full_name"],
                private=bool(r.get("private")),
                default_branch=r.get("default_branch") or "main",
            )
            session.add(row)
        else:
            row.full_name, row.installation_id = r["full_name"], installation_id
        out.append(row)
    return out


async def _label_repos(d: Deps, installation_id: int, repos: list[Repo]) -> None:
    gh = await d.app.installation_client(installation_id)
    for repo in repos:
        owner, name = _split(repo.full_name)
        await ensure_trigger_label(
            gh, owner, name, d.settings.trigger_label, d.settings.product_name
        )


async def _installation(d: Deps, p: dict[str, Any]) -> str:
    inst = p["installation"]
    action = p.get("action")
    async with d.sessions() as s:
        row = await s.get(Installation, inst["id"])
        if action == "deleted":
            if row is not None:
                await s.delete(row)
                await s.commit()
            d.app.forget(inst["id"])
            return "installation deleted"
        if row is None:
            row = Installation(
                id=inst["id"],
                account_login=inst["account"]["login"],
                account_type=inst["account"]["type"],
            )
            s.add(row)
        row.suspended_at = datetime.now(UTC) if action == "suspend" else None
        await s.flush()
        repos = await _upsert_repos(s, inst["id"], p.get("repositories") or [])
        await s.commit()
    if action == "created":
        await _label_repos(d, inst["id"], repos)
    return f"installation {action}"


async def _installation_repositories(d: Deps, p: dict[str, Any]) -> str:
    inst = p["installation"]
    async with d.sessions() as s:
        if await s.get(Installation, inst["id"]) is None:
            s.add(
                Installation(
                    id=inst["id"],
                    account_login=inst["account"]["login"],
                    account_type=inst["account"]["type"],
                )
            )
            await s.flush()
        added = await _upsert_repos(s, inst["id"], p.get("repositories_added") or [])
        for r in p.get("repositories_removed") or []:
            row = await s.get(Repo, r["id"])
            if row is not None:
                await s.delete(row)
        await s.commit()
    await _label_repos(d, inst["id"], added)
    return f"repositories +{len(added)} -{len(p.get('repositories_removed') or [])}"


async def _repo_for(d: Deps, s: AsyncSession, p: dict[str, Any]) -> Repo:
    r = p["repository"]
    inst_id = p["installation"]["id"]
    if await s.get(Installation, inst_id) is None:
        s.add(
            Installation(
                id=inst_id, account_login=r["owner"]["login"], account_type=r["owner"]["type"]
            )
        )
        await s.flush()
    (repo,) = await _upsert_repos(s, inst_id, [r])
    await s.commit()
    return repo


async def _trigger(
    d: Deps,
    p: dict[str, Any],
    trigger: RunTrigger,
    *,
    hard: bool,
    issue: dict[str, Any] | None = None,
    head_branch: str | None = None,
    pr_number: int | None = None,
) -> str:
    issue = issue or p["issue"]
    sender = p["sender"]["login"]
    inst_id = p["installation"]["id"]
    gh = await d.app.installation_client(inst_id)
    owner, name = _split(p["repository"]["full_name"])
    number = int(issue["number"])
    reply_to = pr_number or number
    product = d.settings.product_name
    async with d.sessions() as s:
        repo = await _repo_for(d, s, p)
        inst = await s.get(Installation, inst_id)
        if inst is not None and inst.suspended_at is not None:
            return "ignored: installation suspended"
        if not repo.enabled:
            await comments.post(gh, owner, name, reply_to, comments.disabled(product))
            return "refused: repo disabled"
        if not await can_write(gh, owner, name, sender):
            await comments.post(gh, owner, name, reply_to, comments.not_allowed(product, sender))
            return "refused: no write permission"
        spent = await spent_today(s, inst_id)
        cap = d.settings.installation_daily_budget_usd
        if spent >= cap:
            await comments.post(
                gh,
                owner,
                name,
                reply_to,
                comments.budget_reached(product, f"{spent:.2f}", f"{cap:.2f}"),
            )
            return "refused: daily budget"
        model = d.settings.llm_model_hard if hard else d.settings.llm_model_agent
        if d.settings.llm_provider == "replay":
            model = REPLAY_MODEL_LABEL  # demo mode: never claim a model that didn't run
        repo_id = repo.id  # the rollback on a lost race expires `repo`
        run = await create_run(
            s,
            repo=repo,
            issue_number=number,
            issue_title=issue.get("title") or "",
            trigger=trigger,
            triggered_by=sender,
            model=model,
            is_public=repo.full_name == d.settings.public_demo_repo,
            head_branch=head_branch,
            pr_number=pr_number,
        )
        if run is None:
            existing = await active_run(s, repo_id, number)
            url = run_url(d.settings, existing.id) if existing else d.settings.public_base_url
            await comments.post(gh, owner, name, reply_to, comments.already_running(product, url))
            return "refused: already running"
        run.status_comment_id = await comments.post(
            gh, owner, name, reply_to, comments.on_it(product, run_url(d.settings, run.id))
        )
        await s.commit()
        run_id = run.id
    await d.enqueue("execute_run", str(run_id), _job_id=f"run:{run_id}")
    await publish(d.redis, run_id, "status", {"status": "queued"})
    return f"queued {run_id}"


async def _stop(d: Deps, p: dict[str, Any]) -> str:
    gh = await d.app.installation_client(p["installation"]["id"])
    owner, name = _split(p["repository"]["full_name"])
    if not await can_write(gh, owner, name, p["sender"]["login"]):
        return "refused: no write permission"
    async with d.sessions() as s:
        run = await active_run(s, p["repository"]["id"], int(p["issue"]["number"]))
    if run is None:
        return "nothing to stop"
    await request_cancel(d.redis, run.id)
    await comments.post(gh, owner, name, int(p["issue"]["number"]), "Stopping the run.")
    return f"cancel requested {run.id}"


async def _review(d: Deps, p: dict[str, Any]) -> str:
    """Review with requested changes on one of our PRs -> follow-up run on the same branch."""
    review, pr = p["review"], p["pull_request"]
    head = pr["head"]["ref"]
    if review.get("state") != "changes_requested" or not head.startswith(BRANCH_PREFIX):
        return "ignored: not a change request on an agent PR"
    m = re.match(r"mergewright/issue-(\d+)-", head)
    if not m:
        return "ignored: unrecognised branch"
    issue = {"number": int(m.group(1)), "title": pr.get("title", "")}
    return await _trigger(
        d,
        p,
        RunTrigger.REVIEW,
        hard=False,
        issue=issue,
        head_branch=head,
        pr_number=int(pr["number"]),
    )


def parse_payload(raw: str) -> dict[str, Any]:
    data = json.loads(raw)
    if not isinstance(data, dict):
        raise TypeError("payload is not an object")
    return data
