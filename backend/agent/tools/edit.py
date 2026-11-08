from typing import ClassVar

from pydantic import Field

from agent.tools.registry import Tool, ToolContext, ToolInput, ToolResult
from agent.workflow import path_policy_error


def snippet(text: str, at: int, span: int, context: int = 4) -> str:
    lines = text.splitlines()
    start_line = text.count("\n", 0, at) + 1
    end_line = start_line + span
    lo, hi = max(1, start_line - context), min(len(lines), end_line + context)
    return "\n".join(f"{i:>5}\t{lines[i - 1]}" for i in range(lo, hi + 1))


class EditInput(ToolInput):
    path: str
    old_str: str = Field(description="Exact text to replace; must occur exactly once in the file.")
    new_str: str = Field(description="Replacement text.")


class EditTool(Tool):
    name: ClassVar[str] = "edit"
    description: ClassVar[str] = (
        "Replace one exact, unique occurrence of old_str with new_str in a file. Include enough "
        "surrounding lines to make old_str unique. Keep diffs minimal."
    )
    Input: ClassVar[type[ToolInput]] = EditInput

    async def run(self, tc: ToolContext, args: EditInput) -> ToolResult:
        rel = tc.sandbox.relpath(args.path)
        if err := path_policy_error(rel, tc.config) or tc.workflow.source_edit_error(rel):
            return ToolResult(err, is_error=True)
        if args.old_str == args.new_str:
            return ToolResult("old_str and new_str are identical; nothing to do.", is_error=True)
        if not args.old_str:
            return ToolResult(
                "old_str must not be empty; use create_file for new files.", is_error=True
            )
        text = (await tc.sandbox.read_file(rel)).decode("utf-8")
        count = text.count(args.old_str)
        if count == 0:
            return ToolResult(
                f"old_str not found in {rel}. Check whitespace and indentation exactly; "
                "view the file to copy the current text.",
                is_error=True,
            )
        if count > 1:
            lines = []
            pos = -1
            for _ in range(count):
                pos = text.index(args.old_str, pos + 1)
                lines.append(str(text.count("\n", 0, pos) + 1))
            return ToolResult(
                f"old_str matches {count} times in {rel} (lines {', '.join(lines)}). "
                "Include more surrounding context so it matches exactly once.",
                is_error=True,
            )
        at = text.index(args.old_str)
        new_text = text[:at] + args.new_str + text[at + len(args.old_str) :]
        await tc.sandbox.write_file(rel, new_text.encode("utf-8"))
        tc.state.changed.add(rel)
        return ToolResult(f"Edited {rel}:\n{snippet(new_text, at, args.new_str.count(chr(10)))}")
