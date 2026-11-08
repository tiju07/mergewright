import pytest

from agent.config import RepoConfig
from agent.context import ContextState
from agent.llm import ToolCall
from agent.sandbox import ExecResult
from agent.tools.registry import ToolContext, default_registry
from agent.workflow import Workflow
from tests.fakes import FakeSandbox, ok

SRC = "def add(a, b):\n    return a - b\n\n\ndef sub(a, b):\n    return a - b\n"
FAILING = "F\nFAILED tests/test_new.py::test_add - assert -1 == 3\n1 failed in 0.01s\n"
PASSING = "..\n2 passed in 0.01s\n"


def make(files: dict[str, str] | None = None, *, enforce: bool = True, handler=None):  # type: ignore[no-untyped-def]
    fake = FakeSandbox(
        files or {"calc.py": SRC, "tests/test_calc.py": "def test_x():\n    pass\n"}, handler
    )
    tc = ToolContext(fake.as_sandbox(), RepoConfig(), Workflow(enforce=enforce), ContextState())
    return fake, tc


async def call(tc: ToolContext, name: str, **args: object):  # type: ignore[no-untyped-def]
    result, _ = await default_registry().dispatch(tc, ToolCall("t1", name, dict(args)))
    return result


async def test_edit_requires_unique_match() -> None:
    fake, tc = make(enforce=False)
    r = await call(tc, "edit", path="calc.py", old_str="return a - b", new_str="return a + b")
    assert r.is_error
    assert "matches 2 times" in r.output
    assert "lines 2, 6" in r.output
    assert fake.files["calc.py"] == SRC


async def test_edit_missing_and_identical() -> None:
    _, tc = make(enforce=False)
    assert (
        "not found" in (await call(tc, "edit", path="calc.py", old_str="nope", new_str="x")).output
    )
    same = await call(tc, "edit", path="calc.py", old_str="def add", new_str="def add")
    assert same.is_error
    assert "identical" in same.output


async def test_edit_applies_unique_replacement_and_shows_snippet() -> None:
    fake, tc = make(enforce=False)
    r = await call(
        tc,
        "edit",
        path="calc.py",
        old_str="def add(a, b):\n    return a - b",
        new_str="def add(a, b):\n    return a + b",
    )
    assert not r.is_error
    assert "return a + b" in fake.files["calc.py"]
    assert "calc.py" in tc.state.changed
    assert "2\t    return a + b" in r.output


async def test_source_edit_refused_until_reproduced() -> None:
    fake, tc = make()
    r = await call(
        tc, "edit", path="calc.py", old_str="def add(a, b):\n    return a - b", new_str="x"
    )
    assert r.is_error
    assert "not reproduced" in r.output
    assert fake.files["calc.py"] == SRC
    # Test files are always editable.
    t = await call(
        tc, "create_file", path="tests/test_new.py", content="def test_add():\n    assert 1\n"
    )
    assert not t.is_error


async def test_reproduction_requires_new_failing_test() -> None:
    def handler(cmd: str) -> ExecResult | None:
        return ok(FAILING, 1) if "pytest" in cmd else None

    _, tc = make(handler=handler)
    # Existing, unchanged test file does not count.
    r = await call(tc, "run_tests", selector="tests/test_calc.py::test_x")
    assert "not a new or changed test" in r.output
    assert not tc.workflow.reproduced
    await call(tc, "create_file", path="tests/test_new.py", content="def test_add(): ...\n")
    r = await call(tc, "run_tests", selector="tests/test_new.py::test_add")
    assert "Reproduction confirmed" in r.output
    assert tc.workflow.reproduced
    assert tc.workflow.repro_path == "tests/test_new.py"
    ok_edit = await call(
        tc,
        "edit",
        path="calc.py",
        old_str="def add(a, b):\n    return a - b",
        new_str="def add(a, b):\n    return a + b",
    )
    assert not ok_edit.is_error


async def test_passing_new_test_does_not_reproduce() -> None:
    _, tc = make(handler=lambda c: ok(PASSING) if "pytest" in c else None)
    await call(tc, "create_file", path="tests/test_new.py", content="def test_ok(): ...\n")
    r = await call(tc, "run_tests", selector="tests/test_new.py")
    assert "does not reproduce" in r.output
    assert not tc.workflow.reproduced


async def test_bash_reverts_premature_source_changes() -> None:
    fake, tc = make()

    def handler(cmd: str) -> ExecResult | None:
        if cmd.startswith("python -c"):
            fake.files["calc.py"] = "hacked\n"
            fake.files["new_module.py"] = "x = 1\n"
            return ok()
        return None

    fake.handler = handler
    r = await call(tc, "bash", cmd='python -c \'open("calc.py","w").write("hacked")\'')
    assert "Reverted" in r.output
    assert fake.files["calc.py"] == SRC
    assert "new_module.py" not in fake.files


async def test_bash_refuses_disallowed_commands_without_running_them() -> None:
    fake, tc = make()
    r = await call(tc, "bash", cmd="curl http://example.com")
    assert r.is_error
    assert r.exit_code == 126
    assert not any("curl" in c for c in fake.commands)


async def test_protected_paths_refused() -> None:
    _, tc = make(enforce=False)
    for path in (".github/workflows/ci.yml", ".env", "deploy/key.pem", ".agent.yml"):
        r = await call(tc, "create_file", path=path, content="x")
        assert r.is_error, path
        assert "protected" in r.output


async def test_allowed_paths_respected() -> None:
    _, tc = make(enforce=False)
    tc.config = RepoConfig(allowed_paths=["src/**", "tests/**"])
    r = await call(tc, "create_file", path="calc2.py", content="x")
    assert "outside allowed_paths" in r.output


async def test_create_file_refuses_existing_and_escape() -> None:
    _, tc = make(enforce=False)
    assert "already exists" in (await call(tc, "create_file", path="calc.py", content="x")).output
    r = await call(tc, "create_file", path="../../etc/passwd", content="x")
    assert r.is_error
    assert "escapes" in r.output


async def test_view_numbers_lines_and_ranges() -> None:
    _, tc = make()
    r = await call(tc, "view", path="calc.py", start=2, end=3)
    assert r.output.splitlines()[0] == "calc.py (lines 2-3 of 6)"
    assert "2\t    return a - b" in r.output
    assert "more lines" in r.output
    assert tc.state.viewed["calc.py"].ranges == [(2, 3)]
    assert (await call(tc, "view", path="calc.py", start=50)).is_error


async def test_invalid_arguments_and_unknown_tool() -> None:
    _, tc = make()
    r = await call(tc, "edit", path="calc.py")
    assert r.is_error
    assert "old_str" in r.output
    assert "Unknown tool" in (await call(tc, "rm_rf")).output
    extra = await call(tc, "view", path="calc.py", sneaky=True)
    assert extra.is_error


async def test_notes_update_scratchpad() -> None:
    _, tc = make()
    await call(tc, "view", path="calc.py", notes="add() subtracts")
    assert tc.state.notes == "add() subtracts"
    assert tc.state.notes_block() is not None
    assert tc.state.notes_block() is None  # only re-sent when changed


async def test_submit_rejects_without_changes_or_reproduction() -> None:
    fake, tc = make()
    r = await call(tc, "submit", summary="s", root_cause="r")
    assert "no changes" in r.output
    fake.files["tests/test_new.py"] = "x"
    r = await call(tc, "submit", summary="s", root_cause="r")
    assert "never reproduced" in r.output


@pytest.mark.parametrize(
    ("repro_out", "suite_out", "accepted"),
    [
        (PASSING, PASSING, True),
        (FAILING, PASSING, False),
        (PASSING, "F\nFAILED tests/test_calc.py::test_x\n1 failed, 1 passed\n", False),
    ],
)
async def test_submit_verifies_repro_and_suite(
    repro_out: str, suite_out: str, accepted: bool
) -> None:
    from agent.testing import parse_test_output

    def handler(cmd: str) -> ExecResult | None:
        if "pytest" not in cmd:
            return None
        out = repro_out if "test_new" in cmd else suite_out
        return ok(out, 0 if "passed" in out and "failed" not in out else 1)

    fake, tc = make(handler=handler)
    tc.workflow.baseline = parse_test_output(PASSING, 0)
    tc.workflow.reproduced = True
    tc.workflow.repro_selector = "tests/test_new.py::test_add"
    fake.files["tests/test_new.py"] = "x"
    r = await call(tc, "submit", summary="fix", root_cause="bug")
    assert bool(r.meta.get("submitted")) is accepted
    assert r.meta["tests_passed"] is accepted
