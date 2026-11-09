"""Local demo mode: real pipeline, fake GitHub, recorded LLM turns. No paid calls.

Run inside the compose demo profile (`make seed`). It creates bare git remotes from the seeded-bug
fixtures, seeds the fake GitHub, installs the app through a signed `installation` webhook, then
labels issues so the worker runs them end to end in real sandboxes.
"""

import hashlib
import hmac
import json
import os
import shutil
import subprocess
import time
import uuid
from pathlib import Path
from typing import Any

import httpx2

from evals.seeded.seed_bugs import load_tasks, materialize

DEMO = Path(os.environ.get("DEMO_DIR", "/demo"))
API = os.environ.get("DEMO_API_URL", "http://api:8000")
FAKE = os.environ.get("GITHUB_API_URL", "http://fake-github:9999")
SECRET = os.environ["GITHUB_WEBHOOK_SECRET"]
OWNER = "demo-org"
USER = "demo"
REPLAYS = Path(__file__).resolve().parents[1] / "evals" / "seeded" / "replays"
EXTRA = Path(__file__).resolve().parent / "demo_replays"

# (repo name, seeded task, replay file, issue number, labelled during seeding)
SCENARIOS = [
    ("textkit", "textkit-chunks-off-by-one", REPLAYS / "textkit-chunks-off-by-one.jsonl", 12, True),
    ("strings", "textkit-slugify-none", REPLAYS / "textkit-slugify-none.jsonl", 7, True),
    (
        "ledger",
        "ledger-withdraw-full-balance",
        REPLAYS / "ledger-withdraw-full-balance.jsonl",
        31,
        True,
    ),
    ("ledger-api", "ledger-parse-commas", EXTRA / "ledger-parse-commas-blocked.jsonl", 44, True),
    ("utils", "textkit-wrap-default", EXTRA / "textkit-wrap-loop.jsonl", 3, True),
    # Slow replay (1.5 s per model turn) left unlabelled: e2e tests trigger it to watch a live run.
    ("live", "textkit-chunks-off-by-one", EXTRA / "live-chunks.jsonl", 1, False),
]


def _git(*args: str, cwd: Path) -> None:
    subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True)  # noqa: S603, S607


def webhook(event: str, payload: dict[str, Any]) -> None:
    body = json.dumps(payload).encode()
    sig = "sha256=" + hmac.new(SECRET.encode(), body, hashlib.sha256).hexdigest()
    r = httpx2.post(
        f"{API}/github/webhook",
        content=body,
        timeout=10,
        headers={
            "X-GitHub-Event": event,
            "X-GitHub-Delivery": str(uuid.uuid4()),
            "X-Hub-Signature-256": sig,
            "Content-Type": "application/json",
        },
    )
    r.raise_for_status()


def main() -> None:
    tasks = {t.id: t for t in load_tasks()}
    remotes, replays, work = DEMO / "remotes" / OWNER, DEMO / "replays", DEMO / "work"
    for d in (remotes, replays, work):
        shutil.rmtree(d, ignore_errors=True)
        d.mkdir(parents=True)
    state: dict[str, Any] = {
        "permissions": {},
        "issues": {},
        "users": {USER: {"id": 9001, "login": USER, "avatar_url": None}},
        "user_repos": {USER: []},
    }
    repos = []
    for i, (name, task_id, replay, number, label) in enumerate(SCENARIOS):
        task = tasks[task_id]
        src = materialize(task, work)
        _git("clone", "--quiet", "--bare", str(src), str(remotes / f"{name}.git"), cwd=work)
        shutil.copy(replay, replays / f"{OWNER}__{name}__{number}.jsonl")
        full = f"{OWNER}/{name}"
        repo = {
            "id": 5000 + i,
            "full_name": full,
            "private": name != "textkit",
            "default_branch": "main",
            "owner": {"login": OWNER, "type": "Organization"},
        }
        repos.append((repo, task, number, label))
        state["permissions"][f"{full}:{USER}"] = "admin"
        state["issues"][f"{full}#{number}"] = {"title": task.title, "body": task.body}
        state["user_repos"][USER].append(
            {"id": repo["id"], "installation_id": 77, "full_name": full}
        )
    httpx2.post(f"{FAKE}/_fake/reset", json=state, timeout=10).raise_for_status()
    installation = {"id": 77, "account": {"login": OWNER, "type": "Organization"}}
    webhook(
        "installation",
        {
            "action": "created",
            "installation": installation,
            "sender": {"login": USER, "type": "User"},
            "repositories": [r for r, _, _, _ in repos],
        },
    )
    time.sleep(2)
    for repo, task, number, label in repos:
        if not label:
            continue
        webhook(
            "issues",
            {
                "action": "labeled",
                "label": {"name": "agent:attempt"},
                "sender": {"login": USER, "type": "User"},
                "issue": {
                    "number": number,
                    "title": task.title,
                    "labels": [{"name": "agent:attempt"}],
                },
                "repository": repo,
                "installation": {"id": 77},
            },
        )
        print(f"labelled {repo['full_name']}#{number}: {task.title}")


if __name__ == "__main__":
    main()
