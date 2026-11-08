import shlex
from typing import ClassVar

from pydantic import Field

from agent.context import truncate
from agent.tools.registry import Tool, ToolContext, ToolInput, ToolResult

MAX_VIEW_LINES = 400


class ViewInput(ToolInput):
    path: str = Field(description="File or directory, relative to the repository root.")
    start: int = Field(default=1, ge=1, description="First line (1-based).")
    end: int | None = Field(default=None, ge=1, description="Last line, inclusive.")


class ViewTool(Tool):
    name: ClassVar[str] = "view"
    description: ClassVar[str] = (
        f"Show a file with line numbers (at most {MAX_VIEW_LINES} lines per call), "
        "or list a directory."
    )
    Input: ClassVar[type[ToolInput]] = ViewInput

    async def run(self, tc: ToolContext, args: ViewInput) -> ToolResult:
        rel = tc.sandbox.relpath(args.path)
        try:
            data = await tc.sandbox.read_file(rel)
        except IsADirectoryError:
            res = await tc.sandbox.exec(f"ls -1Ap -- {shlex.quote(rel)}", timeout_s=30)
            return ToolResult(
                truncate(res.output, max_lines=300), res.exit_code != 0, res.exit_code
            )
        if b"\0" in data[:8000]:
            return ToolResult(f"{rel} is a binary file ({len(data)} bytes).", is_error=True)
        lines = data.decode("utf-8", errors="replace").splitlines()
        end = min(
            args.end or args.start + MAX_VIEW_LINES - 1, len(lines), args.start + MAX_VIEW_LINES - 1
        )
        if args.start > max(len(lines), 1):
            return ToolResult(f"{rel} has only {len(lines)} lines.", is_error=True)
        width = len(str(end))
        body = "\n".join(f"{i:>{width}}\t{lines[i - 1]}" for i in range(args.start, end + 1))
        tc.state.record_view(rel, args.start, end)
        more = (
            f"\n[{len(lines) - end} more lines; call view with start={end + 1}]"
            if end < len(lines)
            else ""
        )
        return ToolResult(f"{rel} (lines {args.start}-{end} of {len(lines)})\n{body}{more}")
