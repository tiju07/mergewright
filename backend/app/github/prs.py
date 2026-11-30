"""Clone, apply, commit, push and open the draft PR, all from the worker, outside the sandbox.

The installation token reaches git only through GIT_CONFIG_* environment variables for the
single command that needs it: it is never written to .git/config, so the clone handed to the
sandbox carries no credentials.
"""

import asyncio
import base64
import os
import tempfile
from dataclasses import dataclass
from decimal import Decimal
from importlib import resources
from pathlib import Path
from typing import Any

import anthropic
import structlog
from githubkit import GitHub

from agent.loop import RunOutcome
from agent.pricing import Usage, cost_usd
from safety.diff_scanner import FileDiff

log = structlog.get_logger()


class GitError(RuntimeError):
    pass


def _auth_env(token: str | None) -> dict[str, str]:
    env = {
        "GIT_TERMINAL_PROMPT": "0",
        "GIT_AUTHOR_NAME": "mergewright[bot]",
        "GIT_AUTHOR_EMAIL": "mergewright[bot]@users.noreply.github.com",
        "GIT_COMMITTER_NAME": "mergewright[bot]",
        "GIT_COMMITTER_EMAIL": "mergewright[bot]@users.noreply.github.com",
        "PATH": os.environ.get("PATH", "/usr/bin:/bin"),
        "HOME": os.environ.get("HOME", "/tmp"),  # noqa: S108 - git needs a HOME
    }
    if token:
        basic = base64.b64encode(f"x-access-token:{token}".encode()).decode()
        env |= {
            "GIT_CONFIG_COUNT": "1",
            "GIT_CONFIG_KEY_0": "http.extraHeader",
            "GIT_CONFIG_VALUE_0": f"AUTHORIZATION: basic {basic}",
        }
    return env


async def git(*args: str, cwd: Path, token: str | None = None, stdin: bytes | None = None) -> str:
    proc = await asyncio.create_subprocess_exec(
        "git",
        *args,
        cwd=cwd,
        env=_auth_env(token),
        stdin=asyncio.subprocess.PIPE if stdin is not None else asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    out, err = await proc.communicate(stdin)
    if proc.returncode != 0:
        msg = err.decode(errors="replace")
        if token:
            msg = msg.replace(token, "***")
        raise GitError(f"git {args[0]} failed: {msg.strip()[-800:]}")
    return out.decode(errors="replace")


def clone_url(git_base: str, full_name: str) -> str:
    return f"{git_base.rstrip('/')}/{full_name}.git"


async def clone(git_base: str, full_name: str, branch: str, dest: Path, token: str | None) -> Path:
    await asyncio.to_thread(dest.mkdir, parents=True, exist_ok=True)
    target = dest / "repo"
    url = clone_url(git_base, full_name)
    await git(
        "clone",
        "--quiet",
        "--depth",
        "200",
        "--branch",
        branch,
        "--",
        url,
        str(target),
        cwd=dest,
        token=token,
    )
    return target


async def commit_and_push(
    repo: Path, patch: str, branch: str, message: str, token: str | None, *, new_branch: bool
) -> str:
    if new_branch:
        await git("checkout", "--quiet", "-b", branch, cwd=repo)
    with tempfile.NamedTemporaryFile("w", suffix=".diff", delete=False) as fh:
        fh.write(patch)
        patch_file = fh.name
    try:
        # git apply refuses paths outside the work tree and into .git; the scanner already
        # rejected binaries and symlinks.
        await git("apply", "--index", "--whitespace=nowarn", patch_file, cwd=repo)
    finally:
        await asyncio.to_thread(Path(patch_file).unlink, missing_ok=True)
    await git("commit", "--quiet", "--no-verify", "-m", message, cwd=repo)
    await git("push", "--quiet", "origin", f"HEAD:refs/heads/{branch}", cwd=repo, token=token)
    return (await git("rev-parse", "HEAD", cwd=repo)).strip()


def diffstat(files: list[FileDiff]) -> str:
    rows = [f"| `{f.path}` | {f.status} | +{len(f.added)} / -{len(f.removed)} |" for f in files]
    return "| File | Change | Lines |\n|---|---|---|\n" + "\n".join(rows)


def _tests_line(label: str, d: dict[str, Any] | None) -> str:
    if not d:
        return f"| {label} | n/a |"
    counts = (
        f"{d.get('passed', 0)} passed, {d.get('failed', 0)} failed, {d.get('errors', 0)} errors"
    )
    return f"| {label} | {counts} |"


@dataclass(frozen=True, slots=True)
class PrEvidence:
    run_url: str
    model: str
    steps: int
    cost: Decimal
    wall_s: float
    repro_test: str | None
    suite: dict[str, Any] | None


def render_pr_body(
    narrative: str, files: list[FileDiff], ev: PrEvidence, issue_number: int, product: str
) -> str:
    suite = ev.suite or {}
    evidence = "\n".join(
        [
            "| Check | Result |",
            "|---|---|",
            f"| Reproduction test | `{ev.repro_test or 'none'}`: fails before, passes after |",
            _tests_line("Suite before (baseline)", suite.get("baseline")),
            _tests_line("Suite after", suite.get("suite")),
        ]
    )
    return (
        f"{narrative.strip()}\n\n## Files changed\n{diffstat(files)}\n\n"
        f"## Test evidence\n{evidence}\n\n"
        f"## Run\n{ev.steps} steps · ${ev.cost:.2f} · {ev.wall_s / 60:.1f} min · `{ev.model}` · "
        f"[trajectory]({ev.run_url})\n\n"
        f"Fixes #{issue_number}\n\n---\n"
        f"*Draft opened by {product}, an automated agent. It never merges; review it like any "
        "other contribution.*"
    )


def fallback_narrative(outcome: RunOutcome) -> str:
    return (
        f"## Summary\n{outcome.summary or 'Automated fix.'}\n\n"
        f"## Root cause\n{outcome.root_cause or 'See the trajectory.'}"
    )


async def llm_narrative(
    client: anthropic.AsyncAnthropic | None, model: str, outcome: RunOutcome, patch: str
) -> tuple[str, Decimal]:
    """PR summary from the fast model; falls back to the agent's own words on any failure."""
    if client is None:
        return fallback_narrative(outcome), Decimal(0)
    prompt = (
        resources.files("agent.prompts")
        .joinpath("pr_summary.md")
        .read_text()
        .format(
            summary=outcome.summary or "", root_cause=outcome.root_cause or "", diff=patch[:30_000]
        )
    )
    try:
        resp = await client.messages.create(
            model=model, max_tokens=4000, messages=[{"role": "user", "content": prompt}]
        )
    except anthropic.APIError as exc:
        log.warning("pr_summary.failed", error=str(exc))
        return fallback_narrative(outcome), Decimal(0)
    text = "\n".join(b.text for b in resp.content if b.type == "text").strip()
    u = resp.usage
    usage = Usage(
        u.input_tokens,
        u.output_tokens,
        u.cache_read_input_tokens or 0,
        u.cache_creation_input_tokens or 0,
    )
    if resp.stop_reason == "refusal" or not text.startswith("## Summary"):
        return fallback_narrative(outcome), cost_usd(usage, model)
    return text, cost_usd(usage, model)


async def open_draft_pr(
    gh: GitHub[Any], owner: str, repo: str, *, head: str, base: str, title: str, body: str
) -> tuple[int, str]:
    resp = await gh.rest.pulls.async_create(
        owner, repo, data={"title": title, "head": head, "base": base, "body": body, "draft": True}
    )
    data = resp.json()
    return int(data["number"]), str(data["html_url"])
