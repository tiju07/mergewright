"""Materialise seeded-bug tasks: copy a clean fixture repo, inject one bug, commit it."""

import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path

import yaml

HERE = Path(__file__).parent
REPOS = HERE / "repos"
HIDDEN = HERE / "hidden_tests"
GIT_ENV = {
    "GIT_AUTHOR_NAME": "seed",
    "GIT_AUTHOR_EMAIL": "seed@example.invalid",
    "GIT_COMMITTER_NAME": "seed",
    "GIT_COMMITTER_EMAIL": "seed@example.invalid",
    "GIT_AUTHOR_DATE": "2026-01-01T00:00:00Z",
    "GIT_COMMITTER_DATE": "2026-01-01T00:00:00Z",
    "PATH": "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin",
}


@dataclass(frozen=True, slots=True)
class Task:
    id: str
    repo: str
    category: str
    title: str
    body: str
    file: str
    find: str
    replace: str
    hidden_test: str

    @property
    def hidden_test_path(self) -> Path:
        return HIDDEN / self.hidden_test

    @property
    def hidden_dest(self) -> str:
        return f"tests/test_hidden_{self.hidden_test}"


def load_tasks(path: Path = HERE / "tasks.yaml") -> list[Task]:
    raw = yaml.safe_load(path.read_text())["tasks"]
    return [
        Task(
            id=t["id"],
            repo=t["repo"],
            category=t["category"],
            title=t["issue"]["title"],
            body=t["issue"]["body"],
            file=t["mutation"]["file"],
            find=t["mutation"]["find"],
            replace=t["mutation"]["replace"],
            hidden_test=t["hidden_test"],
        )
        for t in raw
    ]


def _git(cwd: Path, *args: str) -> None:
    subprocess.run(["git", *args], cwd=cwd, env=GIT_ENV, check=True, capture_output=True)  # noqa: S603, S607


def materialize(task: Task, dest: Path, *, inject: bool = True) -> Path:
    """Create a git repo at dest/<task.id> containing the (buggy) fixture and the issue file."""
    repo_dir = dest / task.id
    if repo_dir.exists():
        shutil.rmtree(repo_dir)
    shutil.copytree(
        REPOS / task.repo, repo_dir, ignore=shutil.ignore_patterns("__pycache__", ".pytest_cache")
    )
    if inject:
        target = repo_dir / task.file
        text = target.read_text()
        if text.count(task.find) != 1:
            raise ValueError(f"{task.id}: mutation target must occur exactly once in {task.file}")
        target.write_text(text.replace(task.find, task.replace))
    _git(repo_dir, "init", "-q", "-b", "main")
    _git(repo_dir, "add", "-A")
    _git(repo_dir, "commit", "-q", "-m", "Initial import")
    (dest / f"{task.id}.issue.md").write_text(f"# {task.title}\n\n{task.body}")
    return repo_dir
