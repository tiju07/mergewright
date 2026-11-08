"""Worker jobs: webhook processing and the end-to-end run (issue -> sandbox -> agent -> PR)."""

import asyncio
import base64
import json
import tempfile
import uuid
from dataclasses import asdict, dataclass
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any

import anthropic
import structlog
from githubkit.exception import RequestFailed
from opentelemetry import trace
from prometheus_client import Counter, Histogram
from sqlalchemy import update

from agent.config import RepoConfig, parse_agent_yml
from agent.factory import sandbox_spec_from_settings, session_factory_from_settings
from agent.loop import Agent, AgentOptions, Issue, RunOutcome, StepEvent
from agent.sandbox import Sandbox, reap_expired
from agent.storage import ArtifactStore
from app.config import Settings
from app.github import comments
from app.github.app_auth import token_client
from app.github.prs import (
    PrEvidence,
    clone,
    commit_and_push,
    llm_narrative,
    open_draft_pr,
    render_pr_body,
)
from app.github.webhooks import Deps, handle_event, parse_payload
from app.models import Repo, Run, RunStatus, Step, StepKind
from app.runs.budgets import effective_budget
from app.runs.cancel import is_cancel_requested
from app.runs.service import publish, run_url
from safety.diff_scanner import scan

log = structlog.get_logger()
tracer = trace.get_tracer("patchpilot.worker")
RUNS = Counter("patchpilot_runs_total", "Finished runs", ["status"])
RUN_COST = Histogram(
    "patchpilot_run_cost_usd", "Cost per run", buckets=(0.05, 0.1, 0.25, 0.5, 1, 2, 5)
)
RUN_WALL = Histogram(
    "patchpilot_run_wall_seconds", "Wall time per run", buckets=(30, 60, 120, 300, 600, 1200, 1800)
)
PREVIEW_INLINE_LIMIT = 4000


@dataclass(slots=True)
class WorkerDeps(Deps):
    store: ArtifactStore


async def process_webhook(ctx: dict[str, Any], event: str, raw: str) -> str:
    d: WorkerDeps = ctx["deps"]
    result = await handle_event(d, event, parse_payload(raw))
    log.info("webhook.handled", gh_event=event, result=result)
    return result


def step_payload(run_id: uuid.UUID, ev: StepEvent, has_full: bool) -> dict[str, Any]:
    return {
        "run_id": str(run_id),
        "idx": ev.idx,
        "kind": ev.kind,
        "tool": ev.tool,
        "args": ev.args,
        "output_preview": ev.output_preview,
        "has_full_output": has_full,
        "exit_code": ev.exit_code,
        "duration_ms": ev.duration_ms,
        "input_tokens": ev.input_tokens,
        "output_tokens": ev.output_tokens,
        "created_at": datetime.now(UTC).isoformat(),
    }


class RunRecorder:
    """Persists each step (DB row + full output in object storage) and streams it over pub/sub."""

    def __init__(self, d: WorkerDeps, run_id: uuid.UUID) -> None:
        self.d = d
        self.run_id = run_id

    async def on_step(self, ev: StepEvent) -> None:
        output_uri = None
        full = ev.full_output
        if full and full != ev.output_preview:
            output_uri = await self.d.store.put(
                f"runs/{self.run_id}/steps/{ev.idx}.txt", full.encode(), "text/plain"
            )
        budget = ev.budget
        async with self.d.sessions() as s:
            s.add(
                Step(
                    run_id=self.run_id,
                    idx=ev.idx,
                    kind=StepKind(ev.kind),
                    tool=ev.tool,
                    args=ev.args,
                    output_preview=ev.output_preview[:PREVIEW_INLINE_LIMIT],
                    output_uri=output_uri,
                    exit_code=ev.exit_code,
                    duration_ms=ev.duration_ms,
                    input_tokens=ev.input_tokens,
                    output_tokens=ev.output_tokens,
                )
            )
            await s.execute(
                update(Run)
                .where(Run.id == self.run_id)
                .values(
                    steps=budget.get("steps", 0),
                    cost_usd=Decimal(budget.get("cost_usd", "0")),
                )
            )
            await s.commit()
        await publish(
            self.d.redis, self.run_id, "step", step_payload(self.run_id, ev, output_uri is not None)
        )
        await publish(self.d.redis, self.run_id, "budget", budget)

    async def is_cancelled(self) -> bool:
        return await is_cancel_requested(self.d.redis, self.run_id)


async def _set_status(d: WorkerDeps, run_id: uuid.UUID, status: RunStatus, **values: Any) -> None:
    async with d.sessions() as s:
        await s.execute(update(Run).where(Run.id == run_id).values(status=status, **values))
        await s.commit()
    await publish(
        d.redis,
        run_id,
        "status",
        {
            "status": status.value,
            **{k: v for k, v in values.items() if k in ("pr_url", "failure_reason")},
        },
    )


async def _fetch_context(
    gh: Any, owner: str, name: str, run: Run, default_branch: str, app_slug: str | None
) -> tuple[Issue, RepoConfig, list[str], str | None]:
    issue = (await gh.rest.issues.async_get(owner, name, run.issue_number)).json()
    raw_comments = (
        await gh.rest.issues.async_list_comments(owner, name, run.issue_number, per_page=50)
    ).json()
    human = [
        c
        for c in raw_comments
        if c.get("user", {}).get("type") != "Bot" and not c.get("performed_via_github_app")
    ]
    extra: list[str] = [str(c.get("body") or "") for c in human]
    if run.pr_number and run.head_branch:
        reviews = (await gh.rest.pulls.async_list_reviews(owner, name, run.pr_number)).json()
        review_comments = (
            await gh.rest.pulls.async_list_review_comments(owner, name, run.pr_number)
        ).json()
        extra += [
            f"Review ({r.get('state')}): {r.get('body') or ''}" for r in reviews if r.get("body")
        ]
        extra += [
            f"Review comment on {c.get('path')}:{c.get('line')}: {c.get('body')}"
            for c in review_comments
        ]
        extra.append(
            "Follow-up run: your earlier fix is already on this branch. Address the review."
        )
    yml_text = None
    try:
        content = (
            await gh.rest.repos.async_get_content(owner, name, ".agent.yml", ref=default_branch)
        ).json()
        if isinstance(content, dict) and content.get("encoding") == "base64":
            yml_text = base64.b64decode(content["content"]).decode()
    except RequestFailed as exc:
        if exc.response.status_code != 404:
            raise
    config, errors = parse_agent_yml(yml_text)
    labels = tuple(lbl["name"] for lbl in issue.get("labels", []))
    return (
        Issue(
            issue.get("title") or "",
            issue.get("body") or "",
            run.issue_number,
            labels,
            tuple(extra),
        ),
        config,
        errors,
        yml_text,
    )


def replay_file(s: Settings, owner: str, name: str, number: int | None) -> Path | None:
    if s.llm_provider != "replay" or s.llm_replay_dir is None:
        return None
    specific = s.llm_replay_dir / f"{owner}__{name}__{number}.jsonl"
    return specific if specific.exists() else s.llm_replay_dir / "default.jsonl"


async def execute_run(ctx: dict[str, Any], run_id_str: str) -> str:
    d: WorkerDeps = ctx["deps"]
    s_: Settings = d.settings
    run_id = uuid.UUID(run_id_str)
    async with d.sessions() as s:
        run = await s.get(Run, run_id)
        repo = await s.get(Repo, run.repo_id) if run and run.repo_id else None
        if run is None or repo is None or run.status != RunStatus.QUEUED:
            return "skipped"
        s.expunge_all()
    url = run_url(s_, run_id)
    owner, name = repo.full_name.split("/", 1)
    reply_to = run.pr_number or run.issue_number or 0
    await _set_status(d, run_id, RunStatus.STARTING, started_at=datetime.now(UTC))
    gh: Any = None
    with (
        tracer.start_as_current_span("run.execute") as span,
        tempfile.TemporaryDirectory(prefix="pp-run-") as tmp,
    ):
        span.set_attribute("patchpilot.run_id", run_id_str)
        try:
            token = await d.app.installation_token(repo.installation_id)
            gh = token_client(token, s_.github_api_url, d.app.transport)
            repo_info = (await gh.rest.repos.async_get(owner, name)).json()
            default_branch = repo_info.get("default_branch") or repo.default_branch
            issue, config, errors, yml_text = await _fetch_context(
                gh, owner, name, run, default_branch, s_.github_app_slug
            )
            async with d.sessions() as s:
                await s.execute(
                    update(Repo)
                    .where(Repo.id == repo.id)
                    .values(
                        default_branch=default_branch,
                        config={
                            "raw": yml_text,
                            "parsed": config.model_dump(mode="json"),
                            "errors": errors,
                        },
                    )
                )
                await s.commit()
            if errors:
                await comments.post(gh, owner, name, reply_to, comments.config_errors(errors))
            work = await clone(
                s_.github_git_url,
                repo.full_name,
                run.head_branch or default_branch,
                Path(tmp),
                token,
            )
            budget = effective_budget(s_, config)
            image = config.image(
                "patchpilot-sandbox-python:latest", "patchpilot-sandbox-node:latest"
            )
            spec = sandbox_spec_from_settings(s_, image=image, lifetime_s=budget.max_wall_s + 600)
            recorder = RunRecorder(d, run_id)
            sandbox = await Sandbox.start(spec, run_id=run_id_str, repo_dir=work)
            try:
                await _set_status(d, run_id, RunStatus.RUNNING)
                outcome = await Agent(
                    sandbox=sandbox,
                    config=config,
                    issue=issue,
                    session_factory=session_factory_from_settings(
                        s_,
                        model=run.model,
                        replay_path=replay_file(s_, owner, name, run.issue_number),
                    ),
                    budget=budget,
                    options=AgentOptions(),
                    on_step=recorder.on_step,
                    is_cancelled=recorder.is_cancelled,
                ).run()
            finally:
                await sandbox.close()
            return await _finish(d, run, repo, outcome, config, issue, work, token, gh, url)
        # Last-resort guard: whatever happens, the run must end in a terminal state.
        except Exception as exc:
            log.exception("run.crashed", run_id=run_id_str)
            reason = f"internal error: {type(exc).__name__}: {str(exc)[:300]}"
            await _set_status(
                d, run_id, RunStatus.FAILED, failure_reason=reason, finished_at=datetime.now(UTC)
            )
            if gh is not None:
                await comments.post(
                    gh, owner, name, reply_to, comments.failed("failed", reason, url)
                )
            await publish(d.redis, run_id, "done", {"status": "failed"})
            RUNS.labels("failed").inc()
            return "crashed"


async def _finish(
    d: WorkerDeps,
    run: Run,
    repo: Repo,
    outcome: RunOutcome,
    config: RepoConfig,
    issue: Issue,
    work: Path,
    token: str,
    gh: Any,
    url: str,
) -> str:
    s_ = d.settings
    owner, name = repo.full_name.split("/", 1)
    reply_to = run.pr_number or run.issue_number or 0
    patch_uri = await d.store.put(
        f"runs/{run.id}/patch.diff", outcome.patch.encode(), "text/x-diff"
    )
    traj = "\n".join(json.dumps(e, default=str) for e in outcome.trajectory).encode()
    traj_uri = await d.store.put(f"runs/{run.id}/trajectory.jsonl", traj, "application/x-ndjson")
    fields: dict[str, Any] = {
        "steps": outcome.steps,
        "input_tokens": outcome.usage.input_tokens,
        "output_tokens": outcome.usage.output_tokens,
        "cache_read_tokens": outcome.usage.cache_read_tokens,
        "cost_usd": outcome.cost_usd,
        "wall_s": outcome.wall_s,
        "reproduced": outcome.reproduced,
        "repro_test_path": outcome.repro_test_path,
        "tests_passed": outcome.tests_passed,
        "suite_summary": outcome.suite_summary,
        "patch_uri": patch_uri,
        "trajectory_uri": traj_uri,
        "failure_reason": outcome.failure_reason,
        "finished_at": datetime.now(UTC),
    }
    status = RunStatus(outcome.status)
    verified = (
        outcome.status == "succeeded" and bool(outcome.tests_passed) and bool(outcome.patch.strip())
    )
    if outcome.status == "succeeded" and not verified:
        status, fields["failure_reason"] = (
            RunStatus.FAILED,
            "submitted without passing verification",
        )
    if verified:
        result = scan(outcome.patch, config, f"{issue.title}\n{issue.body}")
        fields["scanner_findings"] = result.as_list()
        if result.blocked:
            status, fields["failure_reason"] = RunStatus.BLOCKED, "safety scanner blocked the patch"
            await comments.post(
                gh,
                owner,
                name,
                reply_to,
                comments.blocked([f for f in result.findings if f.severity == "block"], url),
            )
        else:
            client = None
            if s_.llm_provider == "anthropic" and s_.anthropic_api_key:
                client = anthropic.AsyncAnthropic(api_key=s_.anthropic_api_key.get_secret_value())
            narrative, extra = await llm_narrative(
                client, s_.llm_model_fast, outcome, outcome.patch
            )
            fields["cost_usd"] = outcome.cost_usd + extra
            short = str(run.id)[:8]
            branch = run.head_branch or f"patchpilot/issue-{run.issue_number}-{short}"
            title = f"Fix #{run.issue_number}: {issue.title}"[:250]
            await commit_and_push(
                work,
                outcome.patch,
                branch,
                f"{title}\n\nRun: {url}",
                token,
                new_branch=run.head_branch is None,
            )
            if run.head_branch:
                await comments.post(
                    gh, owner, name, reply_to, comments.follow_up_pushed(branch, url)
                )
            else:
                ev = PrEvidence(
                    url,
                    outcome.model,
                    outcome.steps,
                    fields["cost_usd"],
                    outcome.wall_s,
                    outcome.repro_test_path,
                    outcome.suite_summary,
                )
                body = render_pr_body(
                    narrative, result.files, ev, run.issue_number or 0, s_.product_name
                )
                number, pr_url = await open_draft_pr(
                    gh, owner, name, head=branch, base=repo.default_branch, title=title, body=body
                )
                fields |= {"pr_number": number, "pr_url": pr_url}
                await comments.post(
                    gh,
                    owner,
                    name,
                    reply_to,
                    comments.succeeded(pr_url, url, f"{fields['cost_usd']:.2f}", outcome.steps),
                )
    else:
        await comments.post(
            gh, owner, name, reply_to, comments.failed(status.value, fields["failure_reason"], url)
        )
    await _set_status(d, run.id, status, **fields)
    await publish(d.redis, run.id, "done", {"status": status.value, "pr_url": fields.get("pr_url")})
    RUNS.labels(status.value).inc()
    RUN_COST.observe(float(fields["cost_usd"]))
    RUN_WALL.observe(outcome.wall_s)
    log.info(
        "run.finished",
        run_id=str(run.id),
        status=status.value,
        **{k: str(v) for k, v in asdict(outcome).items() if k in ("steps", "cost_usd", "wall_s")},
    )
    return status.value


async def reap_sandboxes(_ctx: dict[str, Any]) -> int:
    return await asyncio.to_thread(reap_expired)
