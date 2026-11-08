import shlex
from typing import ClassVar

from pydantic import Field

from agent.context import clean, truncate
from agent.tools.registry import Tool, ToolContext, ToolInput, ToolResult

ALLOWED_BINARIES = frozenset(
    {
        "python",
        "python3",
        "pip",
        "pip3",
        "pytest",
        "node",
        "npm",
        "git",
        "ls",
        "cat",
        "grep",
        "rg",
        "find",
        "sed",
        "head",
        "tail",
        "wc",
        # Read-only helpers that make pipelines usable.
        "cd",
        "pwd",
        "echo",
        "sort",
        "uniq",
        "diff",
        "cut",
        "tr",
        "true",
    }
)
GIT_READ_OPS = frozenset(
    {"status", "diff", "log", "show", "blame", "grep", "ls-files", "rev-parse", "shortlog"}
)
SEGMENT_SEPARATORS = frozenset({"|", "&&", "||", ";"})
FORBIDDEN_OPERATORS = frozenset(
    {">", ">>", "<", "<<", "&", "(", ")", ">|", "<>", ";;", "|&", ">&", "&>"}
)
FIND_FORBIDDEN = frozenset({"-exec", "-execdir", "-delete", "-ok", "-okdir", "-fprint", "-fls"})
NPM_ALLOWED = frozenset({"test", "run", "ls", "install", "ci", "exec"})


def command_policy_error(cmd: str) -> str | None:
    """Return why `cmd` is refused, or None if allowed. Defence in depth: the sandbox network and
    container limits are the real boundary; this keeps the agent on the documented tool surface."""
    if "`" in cmd or "$(" in cmd or "<(" in cmd or ">(" in cmd:
        return "command substitution is not allowed"
    lex = shlex.shlex(cmd, posix=True, punctuation_chars=True)
    lex.whitespace_split = True
    try:
        tokens = list(lex)
    except ValueError as exc:
        return f"could not parse command: {exc}"
    # `2>&1` / `>&2` stream merges are harmless; drop them before checking operators.
    cleaned: list[str] = []
    i = 0
    while i < len(tokens):
        if tokens[i] == ">&" and i + 1 < len(tokens) and tokens[i + 1].isdigit():
            if cleaned and cleaned[-1].isdigit():
                cleaned.pop()
            i += 2
            continue
        cleaned.append(tokens[i])
        i += 1
    segments: list[list[str]] = [[]]
    for tok in cleaned:
        if tok in SEGMENT_SEPARATORS:
            segments.append([])
        elif tok in FORBIDDEN_OPERATORS:
            return (
                f"shell operator {tok!r} is not allowed (no redirection, background or subshells)"
            )
        else:
            segments[-1].append(tok)
    for seg in segments:
        if not seg:
            continue
        if "=" in seg[0] and not seg[0].startswith("-"):
            return "environment variable assignments are not allowed"
        binary = seg[0]
        if "/" in binary:
            return f"run binaries by name, not path ({binary})"
        if binary not in ALLOWED_BINARIES:
            return f"{binary!r} is not on the allow-list: {', '.join(sorted(ALLOWED_BINARIES))}"
        err = _argument_policy(binary, seg[1:])
        if err:
            return err
    return None


def _argument_policy(binary: str, args: list[str]) -> str | None:
    if binary == "git":
        sub = next((a for a in args if not a.startswith("-")), None)
        if any(a.startswith("-c") or a.startswith("--exec-path") for a in args[:1]):
            return "git -c / --exec-path are not allowed"
        if sub not in GIT_READ_OPS:
            return f"only read-only git subcommands are allowed: {', '.join(sorted(GIT_READ_OPS))}"
        if "--output" in args or any(a.startswith("--output=") for a in args):
            return "git --output is not allowed"
    if binary == "sed":
        if "-n" not in args or any(a.startswith("-i") or a == "--in-place" for a in args):
            return "sed is allowed only as `sed -n '<range>p' FILE` (read-only)"
        scripts = [a for a in args if not a.startswith("-")][:1]
        if scripts and any(c in scripts[0] for c in "wWeE"):
            return "sed write/execute commands are not allowed"
    if binary == "find" and FIND_FORBIDDEN & set(args):
        return "find -exec/-delete and friends are not allowed"
    if binary == "npm":
        sub = next((a for a in args if not a.startswith("-")), None)
        if sub not in NPM_ALLOWED:
            return f"npm subcommand {sub!r} is not allowed"
    is_pip = binary in {"pip", "pip3"} or (
        binary in {"python", "python3"} and args[:2] == ["-m", "pip"]
    )
    index_flags = ("--index-url", "-i", "--extra-index-url", "--trusted-host", "-f", "--find-links")
    if is_pip and any(a.startswith(index_flags) for a in args):
        return "pip index options are not allowed; the sandbox uses the package proxy"
    return None


class BashInput(ToolInput):
    cmd: str = Field(
        description="Shell command. Allow-listed binaries only; pipes and && are fine."
    )
    timeout_s: int = Field(default=120, ge=1, le=600)


class BashTool(Tool):
    name: ClassVar[str] = "bash"
    description: ClassVar[str] = (
        "Run a shell command in the repository root inside the sandbox. Allowed binaries: "
        + ", ".join(sorted(ALLOWED_BINARIES))
        + ". git is read-only; sed only with -n. No redirection (>), no network tools, no sudo. "
        "Use the edit/create_file tools to change files and run_tests to run tests."
    )
    Input: ClassVar[type[ToolInput]] = BashInput

    async def run(self, tc: ToolContext, args: BashInput) -> ToolResult:
        if err := command_policy_error(args.cmd):
            return ToolResult(f"Refused: {err}", is_error=True, exit_code=126)
        timeout = min(args.timeout_s, tc.exec_timeout_s * 5)
        res = await tc.sandbox.exec(args.cmd, timeout_s=timeout)
        output = clean(res.output)
        reverted = await tc.workflow.revert_premature_source_changes(tc.sandbox)
        note = ""
        if reverted:
            note = (
                "\n\n[runtime] Reverted source changes made before the issue was reproduced: "
                + ", ".join(reverted)
            )
        if res.timed_out:
            note += f"\n\n[runtime] Command timed out after {timeout}s and was killed."
        body = truncate(output) or "(no output)"
        return ToolResult(
            f"exit code {res.exit_code}\n{body}{note}",
            is_error=res.exit_code != 0,
            exit_code=res.exit_code,
            meta={"full_output": output},
        )
