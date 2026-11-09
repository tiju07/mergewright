"""Test-run parsing (pytest, jest, vitest) and suite comparison against the baseline."""

import re
from dataclasses import dataclass, field
from fnmatch import fnmatch

TEST_PATH_PATTERNS = (
    "test_*.py",
    "*_test.py",
    "tests/*",
    "*/tests/*",
    "test/*",
    "*/test/*",
    "*/__tests__/*",
    "__tests__/*",
    "*.test.js",
    "*.test.ts",
    "*.test.tsx",
    "*.spec.js",
    "*.spec.ts",
    "*.spec.tsx",
    "conftest.py",
    "*/conftest.py",
)


def is_test_path(path: str) -> bool:
    name = path.rsplit("/", 1)[-1]
    return any(fnmatch(path, p) or fnmatch(name, p) for p in TEST_PATH_PATTERNS)


@dataclass(slots=True)
class TestRun:
    passed: int = 0
    failed: int = 0
    errors: int = 0
    skipped: int = 0
    failing_ids: set[str] = field(default_factory=set)
    exit_code: int = 0
    timed_out: bool = False
    collected_nothing: bool = False

    @property
    def ok(self) -> bool:
        return self.exit_code == 0 and self.failed == 0 and self.errors == 0 and not self.timed_out

    @property
    def total(self) -> int:
        return self.passed + self.failed + self.errors

    def summary(self) -> str:
        if self.timed_out:
            return "TIMED OUT"
        if self.collected_nothing:
            return "NO TESTS COLLECTED"
        state = "PASSED" if self.ok else "FAILED"
        parts = [f"{self.passed} passed", f"{self.failed} failed"]
        if self.errors:
            parts.append(f"{self.errors} errors")
        if self.skipped:
            parts.append(f"{self.skipped} skipped")
        return f"{state}: {', '.join(parts)}"

    def as_dict(self) -> dict[str, object]:
        return {
            "passed": self.passed,
            "failed": self.failed,
            "errors": self.errors,
            "skipped": self.skipped,
            "failing": sorted(self.failing_ids)[:200],
            "ok": self.ok,
        }


_PYTEST_COUNT = re.compile(
    r"(\d+) (passed|failed|errors?|skipped|xfailed|xpassed|deselected|warnings?)"
)
_PYTEST_FAIL = re.compile(r"^(FAILED|ERROR) (\S+)", re.M)
_JEST_TESTS = re.compile(r"^Tests:\s+(.*)$", re.M)
_VITEST_TESTS = re.compile(r"^\s*Tests\s+(.*)$", re.M)
_JS_COUNT = re.compile(r"(\d+) (passed|failed|skipped|todo)")
_UNITTEST_RAN = re.compile(r"^Ran (\d+) tests? in", re.M)
_UNITTEST_RESULT = re.compile(r"^(OK|FAILED)\b(?: \(([^)]*)\))?", re.M)
_UNITTEST_FAIL = re.compile(r"^(?:FAIL|ERROR): (\S+) \(([\w.]+)\)", re.M)
_JEST_FAIL = re.compile(r"^\s*●\s+(.+?)\s*$", re.M)
# Vitest marks a failing test with U+00D7 (multiplication sign).
_VITEST_FAIL = re.compile(r"^\s*(?:FAIL|\u00d7)\s+(.+?)\s*$", re.M)


def parse_test_output(output: str, exit_code: int, *, timed_out: bool = False) -> TestRun:
    run = TestRun(exit_code=exit_code, timed_out=timed_out)
    summary_lines = [
        ln for ln in output.splitlines() if re.search(r"\d+ (passed|failed|errors?)\b", ln)
    ]
    jest = _JEST_TESTS.findall(output) or _VITEST_TESTS.findall(output)
    ran = _UNITTEST_RAN.findall(output)
    if ran and not summary_lines:
        # unittest / Django runtests: "Ran 12 tests" then "OK" or "FAILED (failures=1, errors=2)".
        total = int(ran[-1])
        counts = dict(
            re.findall(r"(\w+)=(\d+)", (_UNITTEST_RESULT.findall(output) or [("", "")])[-1][1])
        )
        run.failed, run.errors = int(counts.get("failures", 0)), int(counts.get("errors", 0))
        run.skipped = int(counts.get("skipped", 0))
        run.passed = max(total - run.failed - run.errors - run.skipped, 0)
        run.failing_ids = {f"{cls}.{name}" for name, cls in _UNITTEST_FAIL.findall(output)}
    elif jest:
        for n, kind in _JS_COUNT.findall(jest[-1]):
            setattr(run, kind if kind != "todo" else "skipped", int(n))
        run.failing_ids = set(_JEST_FAIL.findall(output)) or set(_VITEST_FAIL.findall(output))
    elif summary_lines:
        for n, kind in _PYTEST_COUNT.findall(summary_lines[-1]):
            if kind.startswith("error"):
                run.errors = int(n)
            elif kind in ("passed", "failed", "skipped"):
                setattr(run, kind, int(n))
        run.failing_ids = {m[1] for m in _PYTEST_FAIL.findall(output)}
    if exit_code == 5 or "no tests ran" in output or "No tests found" in output:
        run.collected_nothing = True
    if exit_code != 0 and run.failed == 0 and run.errors == 0 and not run.collected_nothing:
        # Crash before a summary (syntax error, missing module): count it as an error.
        run.errors = 1
    return run


@dataclass(frozen=True, slots=True)
class SuiteComparison:
    regressed: bool
    new_failures: list[str]
    fixed: list[str]
    detail: str


def compare_suites(baseline: TestRun, final: TestRun) -> SuiteComparison:
    if final.timed_out:
        return SuiteComparison(True, [], [], "full suite timed out")
    if baseline.failing_ids or final.failing_ids:
        new = sorted(final.failing_ids - baseline.failing_ids)
        fixed = sorted(baseline.failing_ids - final.failing_ids)
        regressed = bool(new)
    else:
        # No per-test ids available: fall back to counts.
        new, fixed = [], []
        regressed = (final.failed + final.errors) > (baseline.failed + baseline.errors)
    if final.total < baseline.total:
        # Fewer tests ran than at baseline: deleted or broken collection counts as a regression.
        regressed = True
    detail = f"baseline {baseline.summary()} -> final {final.summary()}" + (
        f"; new failures: {', '.join(new[:10])}" if new else ""
    )
    return SuiteComparison(regressed, new, fixed, detail)
