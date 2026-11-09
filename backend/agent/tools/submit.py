from typing import ClassVar

from pydantic import Field

from agent.testing import compare_suites
from agent.tools.registry import Tool, ToolContext, ToolInput, ToolResult
from agent.tools.run_tests import run_suite
from agent.workflow import git_changes


class SubmitInput(ToolInput):
    summary: str = Field(description="What you changed and why, for the PR description.")
    root_cause: str = Field(description="The root cause of the issue, one or two sentences.")


class SubmitTool(Tool):
    name: ClassVar[str] = "submit"
    description: ClassVar[str] = (
        "Finish the run. The runtime re-runs your reproduction test (must now pass) and the full "
        "suite (must not regress versus the baseline taken at the start). If either check fails "
        "the submission is rejected and you can keep working."
    )
    Input: ClassVar[type[ToolInput]] = SubmitInput

    async def run(self, tc: ToolContext, args: SubmitInput) -> ToolResult:
        wf = tc.workflow
        changes = [p for _, p in await git_changes(tc.sandbox) if p not in wf.preexisting]
        if not changes:
            return ToolResult("Rejected: there are no changes to submit.", is_error=True)
        if wf.enforce and not wf.reproduced:
            return ToolResult(
                "Rejected: the issue was never reproduced. Write a failing test first.", True
            )
        repro = None
        if wf.repro_selector:
            repro, _ = await run_suite(tc, wf.repro_selector)
        suite = (await run_suite(tc, None))[0] if wf.suite_check else None
        cmp = compare_suites(wf.baseline, suite) if wf.baseline and suite else None
        problems = []
        if repro is not None and not repro.ok:
            problems.append(f"reproduction test still fails ({repro.summary()})")
        if cmp and cmp.regressed:
            problems.append(f"suite regressed: {cmp.detail}")
        meta = {
            "summary": args.summary,
            "root_cause": args.root_cause,
            "repro": repro.as_dict() if repro else None,
            "suite": suite.as_dict() if suite else None,
            "baseline": wf.baseline.as_dict() if wf.baseline else None,
            "suite_detail": cmp.detail if cmp else (suite.summary() if suite else "suite not run"),
            "tests_passed": not problems,
        }
        if problems and wf.enforce:
            return ToolResult("Rejected: " + "; ".join(problems), is_error=True, meta=meta)
        meta["submitted"] = True
        return ToolResult(
            "Submitted. "
            + ("Checks passed." if not problems else "Checks: " + "; ".join(problems)),
            meta=meta,
        )
