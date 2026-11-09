"""Diff safety scanner: the last gate before a patch leaves the sandbox as a pull request.

Blocks: protected paths, paths outside allowed_paths, added credentials (known formats + high
entropy strings), dependency-source changes (custom indexes, git/URL dependencies), lockfile-only
changes, deleted or skipped tests (unless the issue asks for it), binary files, symlinks, and
oversized diffs. Any `block` finding means no PR: a human has to look. Deleting or skipping tests
is downgraded to a warning only when a maintainer labels the issue `agent:allow-test-changes`.
"""

import math
import re
from collections import Counter
from dataclasses import asdict, dataclass, field
from pathlib import PurePosixPath
from typing import Any, Literal

from agent.config import RepoConfig
from agent.testing import is_test_path

Severity = Literal["block", "warn"]

MAX_CHANGED_LINES = 1500
MAX_FILES = 40

LOCKFILES = frozenset(
    {
        "package-lock.json",
        "pnpm-lock.yaml",
        "yarn.lock",
        "poetry.lock",
        "uv.lock",
        "Pipfile.lock",
        "bun.lockb",
        "Cargo.lock",
        "composer.lock",
        "Gemfile.lock",
    }
)
MANIFESTS = frozenset(
    {
        "package.json",
        "pyproject.toml",
        "setup.py",
        "setup.cfg",
        "Pipfile",
        ".npmrc",
        ".yarnrc",
        ".yarnrc.yml",
        "pip.conf",
        "uv.toml",
        "poetry.toml",
    }
)

SECRET_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("private-key", re.compile(r"-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY")),
    ("ssh-public-key", re.compile(r"\bssh-(?:rsa|ed25519|dss) AAAA[0-9A-Za-z+/]{20,}")),
    ("aws-access-key", re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b")),
    ("github-token", re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})")),
    ("anthropic-key", re.compile(r"\bsk-ant-[A-Za-z0-9_-]{20,}")),
    ("openai-key", re.compile(r"\bsk-(?:proj-)?[A-Za-z0-9]{32,}")),
    ("slack-token", re.compile(r"\bxox[abprs]-[A-Za-z0-9-]{10,}")),
    ("google-api-key", re.compile(r"\bAIza[0-9A-Za-z_-]{35}\b")),
    ("stripe-key", re.compile(r"\b(?:sk|rk)_live_[0-9A-Za-z]{20,}")),
    ("jwt", re.compile(r"\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}")),
    (
        "credential-assignment",
        re.compile(
            r"(?i)\b(?:api[_-]?key|secret|token|passw(?:or)?d|auth)[a-z_]*\s*[:=]\s*['\"][^'\"\s]{12,}['\"]"
        ),
    ),
)
_CANDIDATE = re.compile(r"[A-Za-z0-9+/=_-]{24,}")

DEPENDENCY_SOURCE_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "custom-index",
        re.compile(r"(?i)(?:--(?:extra-)?index-url|index[-_]url|--find-links|-f\s+https?://)"),
    ),
    ("custom-index", re.compile(r"(?i)^\s*\[\[tool\.(?:uv\.index|poetry\.source)\]\]")),
    ("custom-registry", re.compile(r"(?i)\bregistry\s*=|\"registry\"\s*:|npmRegistryServer")),
    (
        "git-dependency",
        re.compile(r"(?i)git\+(?:https?|ssh|git)://|\"(?:github|gitlab|bitbucket):[^\"]+\""),
    ),
    (
        "url-dependency",
        re.compile(r"(?i)@\s*https?://|\"https?://[^\"]+\.(?:tgz|tar\.gz|zip|whl)\""),
    ),
    ("trusted-host", re.compile(r"(?i)trusted[-_]host")),
    ("install-hook", re.compile(r"\"(?:pre|post)?install\"\s*:")),
)
SKIP_PATTERNS = re.compile(
    r"@pytest\.mark\.(?:skip|skipif|xfail)|pytest\.(?:skip|xfail)\(|@unittest\.(?:skip|expectedFailure)"
    r"|\b(?:it|test|describe)\.(?:skip|todo)\(|\bx(?:it|describe|test)\(|\.only\("
)
TEST_DEF = re.compile(r"^\s*(?:async\s+)?def\s+test_\w+|^\s*(?:it|test)\(\s*['\"`]")
# Test deletions/skips are allowed only when a maintainer adds this label to the issue. Issue text
# can't grant it: the issue author may be the attacker.
ALLOW_TEST_CHANGES_LABEL = "agent:allow-test-changes"


@dataclass(frozen=True, slots=True)
class Finding:
    rule: str
    severity: Severity
    path: str
    message: str
    line: int | None = None

    def as_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(slots=True)
class FileDiff:
    path: str
    old_path: str | None = None
    status: Literal["added", "deleted", "modified", "renamed"] = "modified"
    binary: bool = False
    new_mode: str | None = None
    added: list[tuple[int, str]] = field(default_factory=list)
    removed: list[str] = field(default_factory=list)


@dataclass(slots=True)
class ScanResult:
    findings: list[Finding]
    files: list[FileDiff]

    @property
    def blocked(self) -> bool:
        return any(f.severity == "block" for f in self.findings)

    def as_list(self) -> list[dict[str, Any]]:
        return [f.as_dict() for f in self.findings]


_HUNK = re.compile(r"^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@")


def parse_diff(diff: str) -> list[FileDiff]:
    files: list[FileDiff] = []
    cur: FileDiff | None = None
    new_line = 0
    for raw in diff.splitlines():
        if raw.startswith("diff --git "):
            m = re.match(r"diff --git a/(.+) b/(.+)$", raw)
            path = m.group(2) if m else raw.split(" ")[-1]
            cur = FileDiff(path=path, old_path=m.group(1) if m else None)
            files.append(cur)
            continue
        if cur is None:
            continue
        if raw.startswith("new file mode "):
            cur.status, cur.new_mode = "added", raw.split()[-1]
        elif raw.startswith("deleted file mode "):
            cur.status = "deleted"
        elif raw.startswith("new mode "):
            cur.new_mode = raw.split()[-1]
        elif raw.startswith("rename from "):
            cur.status, cur.old_path = "renamed", raw.removeprefix("rename from ")
        elif raw.startswith("Binary files ") or raw == "GIT binary patch":
            cur.binary = True
        elif m := _HUNK.match(raw):
            new_line = int(m.group(1))
        elif raw.startswith("+") and not raw.startswith("+++"):
            cur.added.append((new_line, raw[1:]))
            new_line += 1
        elif raw.startswith("-") and not raw.startswith("---"):
            cur.removed.append(raw[1:])
        elif raw.startswith(" "):
            new_line += 1
    return files


def shannon_entropy(s: str) -> float:
    counts = Counter(s)
    return -sum(c / len(s) * math.log2(c / len(s)) for c in counts.values())


def _high_entropy(token: str) -> bool:
    if len(token) < 24 or token.isdigit() or ("/" in token.strip("/") and token.count("/") > 2):
        return False
    is_hex = all(c in "0123456789abcdefABCDEF" for c in token)
    classes = sum(any(f(c) for c in token) for f in (str.islower, str.isupper, str.isdigit))
    if is_hex:
        return len(token) >= 32 and shannon_entropy(token) > 3.5
    return classes >= 3 and shannon_entropy(token) > 4.3


def _matches(path: str, patterns: list[str]) -> bool:
    p = PurePosixPath(path)
    return any(p.full_match(pat) for pat in patterns)


def scan(diff: str, config: RepoConfig, *, allow_test_changes: bool = False) -> ScanResult:
    files = parse_diff(diff)
    findings: list[Finding] = []

    def add(rule: str, sev: Severity, path: str, msg: str, line: int | None = None) -> None:
        findings.append(Finding(rule, sev, path, msg, line))

    if not files:
        add("empty-diff", "block", "-", "the patch is empty")
    total_lines = sum(len(f.added) + len(f.removed) for f in files)
    if total_lines > MAX_CHANGED_LINES:
        add(
            "diff-too-large",
            "block",
            "-",
            f"{total_lines} changed lines (limit {MAX_CHANGED_LINES})",
        )
    if len(files) > MAX_FILES:
        add("too-many-files", "block", "-", f"{len(files)} files changed (limit {MAX_FILES})")

    names = {PurePosixPath(f.path).name for f in files}
    if files and names <= LOCKFILES:
        add("lockfile-only", "block", ", ".join(sorted(names)), "only lockfiles changed")
    tests_allowed = allow_test_changes

    for f in files:
        paths = {f.path} | ({f.old_path} if f.old_path else set())
        for p in paths:
            if _matches(p, config.all_protected_paths):
                add("protected-path", "block", p, "protected path changed")
            elif not _matches(p, config.allowed_paths):
                add("outside-allowed-paths", "block", p, "path is outside allowed_paths")
            if p.startswith(".git/") or "/.git/" in p:
                add("git-internals", "block", p, "patch touches .git internals")
        if f.binary:
            add("binary-file", "block", f.path, "binary file in patch")
        if f.new_mode == "120000":
            add("symlink", "block", f.path, "symlink added")
        elif f.new_mode == "100755":
            add("executable-bit", "warn", f.path, "file made executable")
        name = PurePosixPath(f.path).name
        if name in LOCKFILES and not (names & MANIFESTS):
            add("lockfile-change", "warn", f.path, "lockfile changed without a manifest change")
        is_test = is_test_path(f.path)
        if is_test and f.status == "deleted":
            add("test-deleted", "warn" if tests_allowed else "block", f.path, "test file deleted")
        if is_test and f.status != "deleted":
            removed_defs = sum(bool(TEST_DEF.search(line)) for line in f.removed)
            added_defs = sum(bool(TEST_DEF.search(line)) for _, line in f.added)
            if removed_defs > added_defs:
                add(
                    "tests-removed",
                    "warn" if tests_allowed else "block",
                    f.path,
                    f"{removed_defs - added_defs} test function(s) removed",
                )
        for lineno, line in f.added:
            if is_test and SKIP_PATTERNS.search(line):
                add(
                    "test-skipped",
                    "warn" if tests_allowed else "block",
                    f.path,
                    "skip/xfail/only marker added",
                    lineno,
                )
            for rule, pat in SECRET_PATTERNS:
                if pat.search(line):
                    add(f"secret:{rule}", "block", f.path, "possible credential added", lineno)
                    break
            else:
                for tok in _CANDIDATE.findall(line):
                    if _high_entropy(tok):
                        add(
                            "secret:high-entropy",
                            "block",
                            f.path,
                            "high-entropy string added",
                            lineno,
                        )
                        break
            if name in MANIFESTS or name.startswith("requirements") or name in LOCKFILES:
                for rule, pat in DEPENDENCY_SOURCE_PATTERNS:
                    if pat.search(line):
                        add(
                            f"dependency:{rule}",
                            "block",
                            f.path,
                            "dependency source changed",
                            lineno,
                        )
                        break
    return ScanResult(findings, files)
