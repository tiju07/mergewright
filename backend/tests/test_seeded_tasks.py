"""Benchmark integrity: every seeded bug is invisible to the visible tests and caught by its
hidden test, and the clean fixture passes everything."""

import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from evals.seeded.seed_bugs import Task, load_tasks, materialize

TASKS = load_tasks()


def _pytest(repo: Path, *args: str) -> int:
    return subprocess.run(  # noqa: S603 - our own fixture code
        [sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider", *args],
        cwd=repo,
        capture_output=True,
        check=False,
    ).returncode


def test_fifteen_tasks_across_two_repos() -> None:
    assert len(TASKS) == 15
    assert {t.repo for t in TASKS} == {"textkit", "ledger"}
    assert len({t.id for t in TASKS}) == 15


@pytest.mark.parametrize("task", TASKS, ids=lambda t: t.id)
def test_bug_is_hidden_from_visible_tests_and_caught_by_hidden_test(
    task: Task, tmp_path: Path
) -> None:
    clean = materialize(task, tmp_path / "clean", inject=False)
    shutil.copy(task.hidden_test_path, clean / task.hidden_dest)
    assert _pytest(clean) == 0, "clean fixture must pass visible + hidden tests"

    buggy = materialize(task, tmp_path / "buggy")
    assert _pytest(buggy) == 0, "visible tests must not reveal the bug"
    shutil.copy(task.hidden_test_path, buggy / task.hidden_dest)
    assert _pytest(buggy, task.hidden_dest) != 0, "hidden test must catch the bug"
