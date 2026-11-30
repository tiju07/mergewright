"""Minimal webhook payloads with the fields the app reads."""

from typing import Any

REPO = {
    "id": 42,
    "full_name": "acme/widgets",
    "private": False,
    "default_branch": "main",
    "owner": {"login": "acme", "type": "Organization"},
}
INSTALLATION = {"id": 7, "account": {"login": "acme", "type": "Organization"}}


def user(login: str, kind: str = "User") -> dict[str, Any]:
    return {"login": login, "type": kind}


def labeled(
    sender: str = "alice", label: str = "agent:attempt", number: int = 5, **issue: Any
) -> dict[str, Any]:
    return {
        "action": "labeled",
        "label": {"name": label},
        "sender": user(sender),
        "issue": {
            "number": number,
            "title": "chunks() drops last chunk",
            "labels": [{"name": label}],
            **issue,
        },
        "repository": REPO,
        "installation": {"id": INSTALLATION["id"]},
    }


def commented(
    body: str, sender: str = "alice", number: int = 5, *, kind: str = "User", on_pr: bool = False
) -> dict[str, Any]:
    issue: dict[str, Any] = {"number": number, "title": "chunks() drops last chunk", "labels": []}
    if on_pr:
        issue["pull_request"] = {"url": "x"}
    return {
        "action": "created",
        "comment": {"body": body},
        "sender": user(sender, kind),
        "issue": issue,
        "repository": REPO,
        "installation": {"id": INSTALLATION["id"]},
    }


def installation(action: str = "created") -> dict[str, Any]:
    return {
        "action": action,
        "installation": INSTALLATION,
        "sender": user("alice"),
        "repositories": [{"id": REPO["id"], "full_name": REPO["full_name"], "private": False}],
    }


def review(
    state: str = "changes_requested", head: str = "mergewright/issue-5-abcd1234"
) -> dict[str, Any]:
    return {
        "action": "submitted",
        "review": {"state": state, "body": "handle empty input"},
        "pull_request": {"number": 101, "title": "Fix #5", "head": {"ref": head}},
        "sender": user("alice"),
        "repository": REPO,
        "installation": {"id": INSTALLATION["id"]},
    }
