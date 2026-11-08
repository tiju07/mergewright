"""Issue/PR comment templates and helpers. Anything derived from untrusted input (paths, reasons)
is put in code spans with backticks neutralised, so it can't inject Markdown or mentions."""

from collections.abc import Iterable
from typing import Any

from githubkit import GitHub
from githubkit.exception import RequestFailed

from safety.diff_scanner import Finding


def code(text: str, limit: int = 300) -> str:
    cleaned = text.replace("`", "'").replace("\n", " ")[:limit]
    return f"`{cleaned}`"


def on_it(product: str, run_url: str) -> str:
    return (
        f"**{product}** is on it. Follow the run live: {run_url}\n\n"
        "It will reproduce the issue with a failing test, fix it, run the test suite and open a "
        "**draft** pull request. Comment `/agent stop` to cancel."
    )


def not_allowed(product: str, login: str) -> str:
    return (
        f"{product} only runs for collaborators with write access. "
        f"{code(login, 60)} doesn't have it on this repository, so nothing was started."
    )


def already_running(product: str, run_url: str) -> str:
    return f"{product} is already working on this issue: {run_url}"


def budget_reached(product: str, spent: str, cap: str) -> str:
    return (
        f"{product} has reached today's spending cap for this installation "
        f"(${spent} of ${cap}). Try again tomorrow."
    )


def disabled(product: str) -> str:
    return (
        f"{product} is disabled for this repository. A maintainer can enable it from the dashboard."
    )


def config_errors(errors: Iterable[str]) -> str:
    lines = "\n".join(f"- {e}" for e in errors)
    return f"`.agent.yml` has problems, so defaults were used:\n{lines}"


def succeeded(pr_url: str, run_url: str, cost: str, steps: int) -> str:
    return (
        f"Opened a draft pull request: {pr_url}\n\n"
        f"{steps} steps, ${cost}. Full trajectory: {run_url}"
    )


def follow_up_pushed(branch: str, run_url: str) -> str:
    return f"Pushed a follow-up commit to {code(branch, 100)} addressing the review. Run: {run_url}"


def failed(status: str, reason: str | None, run_url: str) -> str:
    what = {
        "budget_exceeded": "ran out of budget before finishing",
        "cancelled": "was cancelled",
        "failed": "couldn't produce a verified fix",
    }.get(status, status)
    detail = f"\n\nReason: {code(reason)}" if reason else ""
    return (
        f"The run {what}. No pull request was opened.{detail}\n\n"
        f"Partial report and trajectory: {run_url}"
    )


def blocked(findings: list[Finding], run_url: str) -> str:
    rows = "\n".join(
        f"| {f.severity} | {f.rule} | {code(f.path, 120)} | {code(f.message, 200)} |"
        for f in findings
    )
    return (
        "**Needs human review.** The safety scanner blocked this patch, so no pull request was "
        f"opened.\n\n| Severity | Rule | Path | Detail |\n|---|---|---|---|\n{rows}\n\n"
        f"Patch and trajectory: {run_url}"
    )


async def post(gh: GitHub[Any], owner: str, repo: str, number: int, body: str) -> int | None:
    try:
        resp = await gh.rest.issues.async_create_comment(owner, repo, number, data={"body": body})
    except RequestFailed:
        return None
    return int(resp.json()["id"])


async def update(gh: GitHub[Any], owner: str, repo: str, comment_id: int, body: str) -> None:
    try:
        await gh.rest.issues.async_update_comment(owner, repo, comment_id, data={"body": body})
    except RequestFailed:
        return
