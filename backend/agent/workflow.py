"""Runtime-enforced workflow: reproduce first, then fix, then verify (toggleable for ablations)."""

import shlex
from dataclasses import dataclass, field
from pathlib import PurePosixPath

from agent.config import RepoConfig
from agent.sandbox import Sandbox
from agent.testing import TestRun, is_test_path


def matches(path: str, patterns: list[str]) -> bool:
    p = PurePosixPath(path)
    return any(p.full_match(pat) for pat in patterns)


def path_policy_error(path: str, config: RepoConfig) -> str | None:
    if matches(path, config.all_protected_paths):
        return f"Refused: {path} is a protected path; the agent may not change it."
    if not matches(path, config.allowed_paths):
        return f"Refused: {path} is outside allowed_paths ({', '.join(config.allowed_paths)})."
    return None


async def git_changes(sandbox: Sandbox) -> list[tuple[str, str]]:
    """(status, path) for every change in the working tree, untracked files included."""
    res = await sandbox.exec("git status --porcelain=v1 -uall -z", timeout_s=60)
    if res.exit_code != 0:
        return []
    out: list[tuple[str, str]] = []
    entries = res.output.split("\0")
    i = 0
    while i < len(entries):
        entry = entries[i]
        i += 1
        if len(entry) < 4:
            continue
        status, path = entry[:2], entry[3:]
        if status[0] in "RC":
            i += 1  # rename/copy: the next entry is the source path
        out.append((status, path))
    return out


@dataclass(slots=True)
class Workflow:
    enforce: bool = True
    reproduced: bool = False
    repro_selector: str | None = None
    repro_path: str | None = None
    baseline: TestRun | None = None
    preexisting: set[str] = field(default_factory=set)
    suite_check: bool = True
    reverted: list[str] = field(default_factory=list)

    def source_edit_error(self, path: str) -> str | None:
        if not self.enforce or self.reproduced or is_test_path(path):
            return None
        return (
            f"Refused: {path} is a source file and the issue is not reproduced yet. "
            "First write or change a test that fails because of this issue and run it with "
            "run_tests(selector=...). Source edits are accepted once that test fails."
        )

    async def changed_tests(self, sandbox: Sandbox) -> set[str]:
        return {
            p
            for _, p in await git_changes(sandbox)
            if is_test_path(p) and p not in self.preexisting
        }

    async def revert_premature_source_changes(self, sandbox: Sandbox) -> list[str]:
        """Undo source changes made through bash (e.g. `python -c open(...).write`) before the
        issue is reproduced, so the reproduce-first rule can't be bypassed."""
        if not self.enforce or self.reproduced:
            return []
        reverted = []
        for status, path in await git_changes(sandbox):
            if path in self.preexisting or is_test_path(path):
                continue
            q = shlex.quote(path)
            cmd = f"rm -f -- {q}" if status == "??" else f"git checkout -- {q}"
            await sandbox.exec(cmd, timeout_s=30)
            reverted.append(path)
        self.reverted.extend(reverted)
        return reverted
