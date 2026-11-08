"""Tool contracts. Every tool validates its input with Pydantic and returns a ToolResult;
policy (allow-lists, protected paths, reproduce-first) is enforced here, not in the prompt."""

from dataclasses import dataclass, field
from typing import Any, ClassVar

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from agent.config import RepoConfig
from agent.context import ContextState
from agent.llm import ToolCall, ToolSpec
from agent.sandbox import Sandbox, SandboxError
from agent.workflow import Workflow


class ToolInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    notes: str | None = Field(
        default=None,
        description=(
            "Optional. Replaces your working-notes scratchpad (hypotheses, findings, plan). "
            "It survives context compaction; keep it short."
        ),
    )


@dataclass(slots=True)
class ToolResult:
    output: str
    is_error: bool = False
    exit_code: int | None = None
    meta: dict[str, Any] = field(default_factory=dict)


@dataclass(slots=True)
class ToolContext:
    sandbox: Sandbox
    config: RepoConfig
    workflow: Workflow
    state: ContextState
    exec_timeout_s: int = 120
    test_timeout_s: int = 600


class Tool:
    name: ClassVar[str]
    description: ClassVar[str]
    Input: ClassVar[type[ToolInput]]

    async def run(self, tc: ToolContext, args: Any) -> ToolResult:
        raise NotImplementedError

    def spec(self) -> ToolSpec:
        schema = self.Input.model_json_schema()
        _strip_titles(schema)
        return ToolSpec(self.name, self.description, schema)


def _strip_titles(node: Any) -> None:
    if isinstance(node, dict):
        node.pop("title", None)
        for v in node.values():
            _strip_titles(v)
    elif isinstance(node, list):
        for v in node:
            _strip_titles(v)


class ToolRegistry:
    def __init__(self, tools: list[Tool]) -> None:
        self._tools = {t.name: t for t in tools}

    def specs(self) -> list[ToolSpec]:
        return [t.spec() for t in self._tools.values()]

    async def dispatch(
        self, tc: ToolContext, call: ToolCall
    ) -> tuple[ToolResult, ToolInput | None]:
        tool = self._tools.get(call.name)
        if tool is None:
            return ToolResult(
                f"Unknown tool {call.name!r}. Available: {', '.join(self._tools)}", True
            ), None
        try:
            args = tool.Input.model_validate(call.input)
        except ValidationError as exc:
            problems = "; ".join(
                f"{'.'.join(str(p) for p in e['loc']) or 'input'}: {e['msg']}" for e in exc.errors()
            )
            return ToolResult(f"Invalid arguments for {call.name}: {problems}", True), None
        tc.state.update_notes(args.notes)
        try:
            return await tool.run(tc, args), args
        except SandboxError as exc:
            return ToolResult(f"Sandbox error: {exc}", True), args
        except (FileNotFoundError, IsADirectoryError) as exc:
            return ToolResult(f"{type(exc).__name__}: {exc}", True), args


def default_registry() -> ToolRegistry:
    from agent.tools.bash import BashTool
    from agent.tools.create_file import CreateFileTool
    from agent.tools.edit import EditTool
    from agent.tools.run_tests import RunTestsTool
    from agent.tools.search import SearchTool
    from agent.tools.submit import SubmitTool
    from agent.tools.view import ViewTool

    return ToolRegistry(
        [
            SearchTool(),
            ViewTool(),
            BashTool(),
            EditTool(),
            CreateFileTool(),
            RunTestsTool(),
            SubmitTool(),
        ]
    )
