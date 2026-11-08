"""Who may trigger, cancel or configure runs: write, maintain or admin on the repository."""

from typing import Any

from githubkit import GitHub
from githubkit.exception import RequestFailed

TRIGGER_ROLES = frozenset({"admin", "maintain", "write"})


async def repo_role(gh: GitHub[Any], owner: str, repo: str, username: str) -> str | None:
    try:
        resp = await gh.rest.repos.async_get_collaborator_permission_level(owner, repo, username)
    except RequestFailed as exc:
        if exc.response.status_code in (403, 404):
            return None
        raise
    data = resp.json()
    # role_name distinguishes maintain/triage; permission is the legacy coarse value.
    return str(data.get("role_name") or data.get("permission") or "") or None


async def can_write(gh: GitHub[Any], owner: str, repo: str, username: str) -> bool:
    return (await repo_role(gh, owner, repo, username)) in TRIGGER_ROLES


def is_bot(sender: dict[str, object], app_slug: str | None) -> bool:
    """Ignore bots (including ourselves) so the app never triggers itself in a loop."""
    login = str(sender.get("login", ""))
    return (
        sender.get("type") == "Bot"
        or login.endswith("[bot]")
        or (app_slug is not None and login == f"{app_slug}[bot]")
    )
