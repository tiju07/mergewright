import shlex
from typing import ClassVar

from pydantic import Field

from agent.context import clean, truncate
from agent.tools.registry import Tool, ToolContext, ToolInput, ToolResult


class SearchInput(ToolInput):
    pattern: str = Field(description="Regular expression (ripgrep syntax).")
    path_glob: str | None = Field(
        default=None, description="Optional glob filter, e.g. '*.py' or 'src/**'."
    )
    ignore_case: bool = False


class SearchTool(Tool):
    name: ClassVar[str] = "search"
    description: ClassVar[str] = (
        "Search file contents with ripgrep. Returns path:line:text matches (max 50 per file)."
    )
    Input: ClassVar[type[ToolInput]] = SearchInput

    async def run(self, tc: ToolContext, args: SearchInput) -> ToolResult:
        parts = [
            "rg",
            "--line-number",
            "--no-heading",
            "--color",
            "never",
            "-m",
            "50",
            "--max-columns",
            "300",
        ]
        if args.ignore_case:
            parts.append("-i")
        if args.path_glob:
            parts += ["-g", args.path_glob]
        parts += ["-e", args.pattern, "."]
        res = await tc.sandbox.exec(" ".join(shlex.quote(p) for p in parts), timeout_s=60)
        if res.exit_code == 1:
            return ToolResult("No matches.", exit_code=1)
        out = clean(res.output)
        return ToolResult(truncate(out, max_lines=150), res.exit_code > 1, res.exit_code)
