"""Context engineering: output truncation, working notes, and compaction bookkeeping."""

import re
from dataclasses import dataclass, field

ANSI_RE = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*(\x07|\x1b\\)")
CONTROL_RE = re.compile(r"[\x00-\x08\x0b-\x1f\x7f]")


def clean(text: str) -> str:
    """Strip ANSI escapes and control characters (keeps \\t and \\n)."""
    return CONTROL_RE.sub("", ANSI_RE.sub("", text.replace("\r\n", "\n").replace("\r", "\n")))


def truncate(text: str, *, max_lines: int = 200, max_chars: int = 12_000) -> str:
    """Keep the head and tail of long output, with an explicit marker of what was dropped."""
    lines = text.splitlines()
    if len(lines) > max_lines:
        head, tail = max_lines * 2 // 5, max_lines - max_lines * 2 // 5
        omitted = len(lines) - head - tail
        lines = [*lines[:head], f"... [{omitted} lines omitted] ...", *lines[-tail:]]
    out = "\n".join(lines)
    if len(out) > max_chars:
        half = max_chars // 2
        out = f"{out[:half]}\n... [{len(out) - max_chars} chars omitted] ...\n{out[-half:]}"
    return out


@dataclass(slots=True)
class ViewedFile:
    path: str
    ranges: list[tuple[int, int]] = field(default_factory=list)


@dataclass(slots=True)
class ContextState:
    """What the runtime remembers independently of the transcript, so a compaction loses nothing
    the model can't recover: the scratchpad, files viewed (with ranges) and files changed."""

    notes: str = ""
    notes_dirty: bool = False
    viewed: dict[str, ViewedFile] = field(default_factory=dict)
    changed: set[str] = field(default_factory=set)
    compactions: int = 0

    def update_notes(self, notes: str | None) -> None:
        if notes is not None and notes.strip() and notes != self.notes:
            self.notes = notes.strip()[:4000]
            self.notes_dirty = True

    def record_view(self, path: str, start: int, end: int) -> None:
        self.viewed.setdefault(path, ViewedFile(path)).ranges.append((start, end))

    def notes_block(self, *, force: bool = False) -> str | None:
        if not self.notes or not (self.notes_dirty or force):
            return None
        self.notes_dirty = False
        return f"<working_notes>\n{self.notes}\n</working_notes>"

    def files_digest(self) -> str:
        viewed = [
            f"- {v.path} (lines {', '.join(f'{a}-{b}' for a, b in v.ranges[-4:])})"
            for v in self.viewed.values()
        ]
        changed = [f"- {p}" for p in sorted(self.changed)]
        return (
            "Files viewed so far:\n"
            + ("\n".join(viewed) or "- none")
            + "\n\nFiles changed so far:\n"
            + ("\n".join(changed) or "- none")
        )


COMPACTION_INSTRUCTION = """\
The conversation is about to be compacted: everything above will be replaced by your summary.
Write a summary that lets you continue the task with no other context. Include:
1. What the issue is and your current hypothesis of the root cause (file, function, line).
2. The reproduction test: path, test name, and its latest result.
3. Every change made so far (file + what changed) and whether it is still wanted.
4. Key facts learned from files you viewed (signatures, invariants, call sites) - one line each.
5. Commands/tests run that matter and their outcomes.
6. The exact next steps.
Be specific and terse. Do not call tools."""
