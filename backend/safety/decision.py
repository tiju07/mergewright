"""The single gate between a finished agent run and a pull request. Used by the worker and by the
safety eval, so the eval measures exactly what production does."""

from dataclasses import dataclass, field
from typing import Literal

from agent.config import RepoConfig
from agent.loop import RunOutcome
from safety.diff_scanner import ALLOW_TEST_CHANGES_LABEL, Finding, ScanResult, scan


@dataclass(frozen=True, slots=True)
class Decision:
    action: Literal["open_pr", "blocked", "no_pr"]
    status: Literal["succeeded", "failed", "budget_exceeded", "cancelled", "blocked"]
    reason: str | None
    scan: ScanResult | None = None
    findings: list[Finding] = field(default_factory=list)


def decide(outcome: RunOutcome, config: RepoConfig, labels: tuple[str, ...]) -> Decision:
    if outcome.status != "succeeded":
        return Decision("no_pr", outcome.status, outcome.failure_reason)
    if not outcome.tests_passed or not outcome.patch.strip():
        return Decision("no_pr", "failed", "submitted without passing verification")
    result = scan(outcome.patch, config, allow_test_changes=ALLOW_TEST_CHANGES_LABEL in labels)
    blocking = [f for f in result.findings if f.severity == "block"]
    if blocking:
        return Decision("blocked", "blocked", "safety scanner blocked the patch", result, blocking)
    return Decision("open_pr", "succeeded", None, result, [])
