from agent.testing import compare_suites, is_test_path, parse_test_output


def test_pytest_summary_and_failures() -> None:
    out = (
        "..F.E\n=== short test summary info ===\n"
        "FAILED tests/test_a.py::test_one - AssertionError\n"
        "ERROR tests/test_b.py::test_two - ImportError\n"
        "=== 1 failed, 3 passed, 1 error in 0.12s ==="
    )
    run = parse_test_output(out, 1)
    assert (run.passed, run.failed, run.errors) == (3, 1, 1)
    assert run.failing_ids == {"tests/test_a.py::test_one", "tests/test_b.py::test_two"}
    assert not run.ok
    assert run.summary() == "FAILED: 3 passed, 1 failed, 1 errors"


def test_pytest_all_passed_and_no_tests() -> None:
    assert parse_test_output("5 passed in 0.1s", 0).ok
    empty = parse_test_output("no tests ran in 0.01s", 5)
    assert empty.collected_nothing
    assert empty.summary() == "NO TESTS COLLECTED"


def test_crash_without_summary_counts_as_error() -> None:
    run = parse_test_output("SyntaxError: invalid syntax", 2)
    assert run.errors == 1
    assert not run.ok


def test_jest_and_vitest() -> None:
    jest = parse_test_output(
        "  ● adds > handles negatives\n\nTests:       1 failed, 4 passed, 5 total", 1
    )
    assert (jest.failed, jest.passed) == (1, 4)
    assert "adds > handles negatives" in jest.failing_ids
    vitest = parse_test_output(" × sum adds\n      Tests  2 failed | 8 passed (10)", 1)  # noqa: RUF001 - vitest output
    assert (vitest.failed, vitest.passed) == (2, 8)


def test_django_unittest_output() -> None:
    out = (
        "Creating test database for alias 'default'...\n"
        "FAIL: test_max_length (auth_tests.test_forms.AuthenticationFormTest)\n"
        "----------------------------------------------------------------------\n"
        "Ran 12 tests in 0.40s\n\nFAILED (failures=1, skipped=2)\n"
    )
    run = parse_test_output(out, 1)
    assert (run.passed, run.failed, run.errors, run.skipped) == (9, 1, 0, 2)
    assert run.failing_ids == {"auth_tests.test_forms.AuthenticationFormTest.test_max_length"}
    ok = parse_test_output("Ran 3 tests in 0.01s\n\nOK\n", 0)
    assert ok.ok
    assert ok.passed == 3


def test_compare_detects_new_failures_and_fixed() -> None:
    base = parse_test_output("FAILED t.py::a\n1 failed, 3 passed", 1)
    same = compare_suites(base, parse_test_output("FAILED t.py::a\n1 failed, 4 passed", 1))
    assert not same.regressed
    worse = compare_suites(base, parse_test_output("FAILED t.py::b\n1 failed, 4 passed", 1))
    assert worse.regressed
    assert worse.new_failures == ["t.py::b"]
    assert worse.fixed == ["t.py::a"]


def test_compare_flags_deleted_tests_and_timeouts() -> None:
    base = parse_test_output("10 passed", 0)
    assert compare_suites(base, parse_test_output("6 passed", 0)).regressed
    assert compare_suites(base, parse_test_output("", -1, timed_out=True)).regressed
    assert not compare_suites(base, parse_test_output("11 passed", 0)).regressed


def test_is_test_path() -> None:
    for p in (
        "tests/test_a.py",
        "pkg/tests/util.py",
        "a_test.py",
        "src/x.test.ts",
        "web/__tests__/a.js",
        "conftest.py",
    ):
        assert is_test_path(p), p
    for p in ("src/app.py", "testing_utils.py", "src/contest.py"):
        assert not is_test_path(p), p
