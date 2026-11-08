from typing import ClassVar

from pydantic import Field

from agent.context import clean, truncate
from agent.testing import TestRun, parse_test_output
from agent.tools.registry import Tool, ToolContext, ToolInput, ToolResult


async def run_suite(tc: ToolContext, selector: str | None) -> tuple[TestRun, str]:
    cmd = tc.config.selector_command(selector) if selector else tc.config.resolved_test_command
    res = await tc.sandbox.exec(cmd, timeout_s=tc.test_timeout_s)
    output = clean(res.output)
    return parse_test_output(output, res.exit_code, timed_out=res.timed_out), output


def selector_file(selector: str) -> str:
    return selector.split("::", 1)[0].split(" ", 1)[0]


class RunTestsInput(ToolInput):
    selector: str | None = Field(
        default=None,
        description=(
            "Optional test selector, e.g. 'tests/test_x.py::test_name' (pytest) or a test file "
            "path (jest/vitest). Omit to run the whole suite."
        ),
    )


class RunTestsTool(Tool):
    name: ClassVar[str] = "run_tests"
    description: ClassVar[str] = (
        "Run the repository's test command (from .agent.yml), optionally narrowed by a selector. "
        "Returns a pass/fail summary plus truncated output. Running a new or changed test that "
        "fails is how you confirm the issue is reproduced."
    )
    Input: ClassVar[type[ToolInput]] = RunTestsInput

    async def run(self, tc: ToolContext, args: RunTestsInput) -> ToolResult:
        run, output = await run_suite(tc, args.selector)
        wf = tc.workflow
        note = ""
        if args.selector and not wf.reproduced:
            changed = await wf.changed_tests(tc.sandbox)
            target = selector_file(args.selector)
            if target not in changed:
                note = (
                    f"\n\n[runtime] {target} is not a new or changed test file, so this run does "
                    "not count as a reproduction. Write or change a test first."
                )
            elif run.timed_out or run.collected_nothing:
                note = "\n\n[runtime] No usable result; fix the test so it runs."
            elif run.ok:
                note = (
                    "\n\n[runtime] This test passes on the current code, so it does not reproduce "
                    "the issue yet."
                )
            else:
                wf.reproduced = True
                wf.repro_selector = args.selector
                wf.repro_path = target
                note = (
                    "\n\n[runtime] Reproduction confirmed: the new test fails. Source edits are "
                    "now allowed. Make the minimal fix, then rerun this selector and the suite."
                )
        failing = ""
        if run.failing_ids:
            failing = "\nFailing: " + ", ".join(sorted(run.failing_ids)[:20])
        return ToolResult(
            f"{run.summary()}{failing}\n\n{truncate(output, max_lines=160)}{note}",
            is_error=not run.ok,
            exit_code=run.exit_code,
            meta={"tests": run.as_dict(), "full_output": output},
        )
