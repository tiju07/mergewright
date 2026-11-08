from typing import ClassVar

from agent.tools.registry import Tool, ToolContext, ToolInput, ToolResult
from agent.workflow import path_policy_error


class CreateFileInput(ToolInput):
    path: str
    content: str


class CreateFileTool(Tool):
    name: ClassVar[str] = "create_file"
    description: ClassVar[str] = (
        "Create a new file with the given content. Fails if the file exists (use edit instead)."
    )
    Input: ClassVar[type[ToolInput]] = CreateFileInput

    async def run(self, tc: ToolContext, args: CreateFileInput) -> ToolResult:
        rel = tc.sandbox.relpath(args.path)
        if err := path_policy_error(rel, tc.config) or tc.workflow.source_edit_error(rel):
            return ToolResult(err, is_error=True)
        try:
            await tc.sandbox.read_file(rel)
        except FileNotFoundError:
            pass
        except IsADirectoryError:
            return ToolResult(f"{rel} is a directory.", is_error=True)
        else:
            return ToolResult(f"{rel} already exists; use edit to change it.", is_error=True)
        await tc.sandbox.write_file(rel, args.content.encode("utf-8"))
        tc.state.changed.add(rel)
        return ToolResult(f"Created {rel} ({args.content.count(chr(10)) + 1} lines).")
