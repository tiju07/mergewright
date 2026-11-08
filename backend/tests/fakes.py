"""In-memory stand-ins for unit tests (no Docker)."""

import posixpath
from collections.abc import Callable
from typing import cast

from agent.sandbox import ExecResult, Sandbox, SandboxError

ExecHandler = Callable[[str], ExecResult | None]


def ok(output: str = "", code: int = 0) -> ExecResult:
    return ExecResult(exit_code=code, output=output, duration_ms=1, timed_out=False)


class FakeSandbox:
    workdir = "/workspace"

    def __init__(self, files: dict[str, str], handler: ExecHandler | None = None) -> None:
        self.original = dict(files)
        self.files = dict(files)
        self.dirs = {posixpath.dirname(p) for p in files if "/" in p}
        self.handler = handler
        self.commands: list[str] = []

    def relpath(self, path: str) -> str:
        p = posixpath.normpath(posixpath.join(self.workdir, path))
        if p != self.workdir and not p.startswith(self.workdir + "/"):
            raise SandboxError(f"path escapes the workspace: {path}")
        return posixpath.relpath(p, self.workdir)

    async def read_file(self, path: str, max_bytes: int = 5_000_000) -> bytes:
        rel = self.relpath(path)
        if rel in self.dirs or rel == ".":
            raise IsADirectoryError(rel)
        if rel not in self.files:
            raise FileNotFoundError(rel)
        return self.files[rel].encode()

    async def write_file(self, path: str, content: bytes) -> None:
        self.files[self.relpath(path)] = content.decode()

    def porcelain(self) -> str:
        entries = []
        for path, text in sorted(self.files.items()):
            if path not in self.original:
                entries.append(f"?? {path}")
            elif self.original[path] != text:
                entries.append(f" M {path}")
        entries += [f" D {p}" for p in self.original if p not in self.files]
        return "\0".join(entries) + ("\0" if entries else "")

    async def exec(
        self, cmd: str, *, timeout_s: int = 120, workdir: str | None = None
    ) -> ExecResult:
        self.commands.append(cmd)
        if self.handler and (res := self.handler(cmd)) is not None:
            return res
        if cmd.startswith("git status"):
            return ok(self.porcelain())
        if cmd.startswith("git checkout -- "):
            path = cmd.removeprefix("git checkout -- ").strip("'")
            self.files[path] = self.original[path]
            return ok()
        if cmd.startswith("rm -f -- "):
            self.files.pop(cmd.removeprefix("rm -f -- ").strip("'"), None)
            return ok()
        return ok()

    def as_sandbox(self) -> Sandbox:
        return cast(Sandbox, self)
