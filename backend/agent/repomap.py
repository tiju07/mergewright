"""Repo map: tree-sitter symbol outlines, ranked by relevance to the issue.

score = 0.6 * BM25(issue, path + identifiers) + 0.3 * identifier overlap + 0.1 * git recency,
each term normalised to [0, 1]. The top files are rendered with their symbols until the
character budget runs out; the rest are listed by directory.
"""

import math
import re
from collections import Counter
from dataclasses import dataclass, field
from functools import cache

import tree_sitter_javascript as tsjs
import tree_sitter_python as tspy
import tree_sitter_typescript as tsts
from rank_bm25 import BM25Okapi
from tree_sitter import Language, Node, Parser

from agent.sandbox import Sandbox

SOURCE_SUFFIXES = {
    ".py": "python",
    ".js": "javascript",
    ".jsx": "javascript",
    ".mjs": "javascript",
    ".ts": "typescript",
    ".tsx": "tsx",
}
SKIP_DIRS = ("node_modules/", "dist/", "build/", ".venv/", "vendor/", "site-packages/")
MAX_FILES = 4000

_IDENT = re.compile(r"[A-Za-z_][A-Za-z0-9_]{2,}")
_CAMEL = re.compile(r"(?<=[a-z0-9])(?=[A-Z])")
STOPWORDS = frozenset(
    [
        "the",
        "and",
        "for",
        "that",
        "this",
        "with",
        "from",
        "when",
        "not",
        "are",
        "was",
        "but",
        "have",
        "has",
        "into",
        "should",
        "would",
        "could",
        "def",
        "class",
        "self",
        "none",
        "true",
        "false",
        "return",
        "import",
        "file",
        "line",
        "error",
        "issue",
        "bug",
        "test",
        "tests",
    ]
)


@cache
def _parser(lang: str) -> Parser:
    language = {
        "python": lambda: Language(tspy.language()),
        "javascript": lambda: Language(tsjs.language()),
        "typescript": lambda: Language(tsts.language_typescript()),
        "tsx": lambda: Language(tsts.language_tsx()),
    }[lang]()
    return Parser(language)


@dataclass(slots=True)
class Symbol:
    kind: str
    name: str
    line: int
    signature: str
    depth: int


@dataclass(slots=True)
class FileEntry:
    path: str
    symbols: list[Symbol] = field(default_factory=list)
    identifiers: Counter[str] = field(default_factory=Counter)
    score: float = 0.0


def split_ident(word: str) -> list[str]:
    parts = [p for chunk in word.split("_") for p in _CAMEL.split(chunk)]
    return [p.lower() for p in parts if len(p) > 1]


def tokenize(text: str) -> list[str]:
    out: list[str] = []
    for word in _IDENT.findall(text):
        out.append(word.lower())
        out.extend(split_ident(word))
    return [t for t in out if t not in STOPWORDS]


_DEF_TYPES = {
    "function_definition": "def",
    "class_definition": "class",
    "function_declaration": "function",
    "generator_function_declaration": "function",
    "class_declaration": "class",
    "method_definition": "method",
    "interface_declaration": "interface",
    "type_alias_declaration": "type",
    "enum_declaration": "enum",
}


def extract_symbols(source: bytes, lang: str) -> list[Symbol]:
    tree = _parser(lang).parse(source)
    symbols: list[Symbol] = []

    def first_line(node: Node) -> str:
        text = source[node.start_byte : node.end_byte].split(b"\n", 1)[0]
        return text.decode("utf-8", errors="replace").strip().rstrip("{:").strip()[:160]

    def walk(node: Node, depth: int) -> None:
        for child in node.children:
            kind = _DEF_TYPES.get(child.type)
            target = child
            if child.type == "decorated_definition":
                inner = child.child_by_field_name("definition")
                if inner is not None:
                    kind, target = _DEF_TYPES.get(inner.type), inner
            if child.type in ("lexical_declaration", "variable_declaration") and depth == 0:
                # const foo = (...) => ...
                for decl in child.children:
                    value = (
                        decl.child_by_field_name("value")
                        if decl.type == "variable_declarator"
                        else None
                    )
                    name = decl.child_by_field_name("name") if value is not None else None
                    if (
                        value is not None
                        and name is not None
                        and value.type in ("arrow_function", "function_expression", "function")
                    ):
                        symbols.append(
                            Symbol(
                                "function",
                                name.text.decode() if name.text else "",
                                child.start_point[0] + 1,
                                first_line(child),
                                depth,
                            )
                        )
            if kind:
                name_node = target.child_by_field_name("name")
                sym_name = (
                    name_node.text.decode() if name_node is not None and name_node.text else "?"
                )
                symbols.append(
                    Symbol(kind, sym_name, target.start_point[0] + 1, first_line(target), depth)
                )
                body = target.child_by_field_name("body")
                if body is not None and depth < 2:
                    walk(body, depth + 1)
            elif child.type in (
                "export_statement",
                "program",
                "module",
                "block",
                "statement_block",
            ):
                walk(child, depth)

    walk(tree.root_node, 0)
    return symbols


async def recency_scores(sandbox: Sandbox) -> dict[str, float]:
    res = await sandbox.exec("git log --name-only --format=%x00%ct -n 300", timeout_s=60)
    if res.exit_code != 0:
        return {}
    latest: dict[str, int] = {}
    ts = 0
    for line in res.output.splitlines():
        if line.startswith("\0"):
            ts = int(line[1:] or 0)
        elif line.strip() and line not in latest:
            latest[line.strip()] = ts
    if not latest:
        return {}
    lo, hi = min(latest.values()), max(latest.values())
    span = max(hi - lo, 1)
    return {p: (t - lo) / span for p, t in latest.items()}


def rank(files: list[FileEntry], issue_text: str, recency: dict[str, float]) -> list[FileEntry]:
    if not files:
        return []
    query = tokenize(issue_text)
    corpus = [tokenize(f.path.replace("/", " ")) + list(f.identifiers.elements()) for f in files]
    bm25 = BM25Okapi([doc or ["_"] for doc in corpus])
    raw = bm25.get_scores(query) if query else [0.0] * len(files)
    top = max(max(raw), 1e-9)
    issue_idents = {
        w for w in _IDENT.findall(issue_text) if len(w) > 3 and w.lower() not in STOPWORDS
    }
    for f, s in zip(files, raw, strict=True):
        defined = {sym.name for sym in f.symbols}
        overlap = len(issue_idents & defined) + 0.5 * len(issue_idents & set(f.identifiers))
        path_hit = any(i.lower() in f.path.lower() for i in issue_idents)
        ident_score = 1 - math.exp(-(overlap + (1 if path_hit else 0)))
        f.score = 0.6 * (s / top) + 0.3 * ident_score + 0.1 * recency.get(f.path, 0.0)
    return sorted(files, key=lambda f: (-f.score, f.path))


def render(ranked: list[FileEntry], *, budget_chars: int = 12_000, max_symbols: int = 30) -> str:
    out: list[str] = []
    used = 0
    shown: set[str] = set()
    for f in ranked:
        if f.score <= 0 and shown:
            break
        lines = [f"{f.path}"]
        for sym in f.symbols[:max_symbols]:
            lines.append(f"{'  ' * (sym.depth + 1)}{sym.signature}  (L{sym.line})")
        if len(f.symbols) > max_symbols:
            lines.append(f"  ... {len(f.symbols) - max_symbols} more symbols")
        block = "\n".join(lines)
        if used + len(block) > budget_chars:
            break
        out.append(block)
        used += len(block)
        shown.add(f.path)
    rest = Counter(
        p.path.rsplit("/", 1)[0] if "/" in p.path else "." for p in ranked if p.path not in shown
    )
    if rest:
        out.append(
            "Other source files by directory: "
            + ", ".join(f"{d}/ ({n})" for d, n in sorted(rest.items())[:60])
        )
    return "\n\n".join(out)


async def build_repo_map(sandbox: Sandbox, issue_text: str, *, budget_chars: int = 12_000) -> str:
    res = await sandbox.exec("git ls-files", timeout_s=60)
    paths = [
        p
        for p in res.output.splitlines()
        if any(p.endswith(s) for s in SOURCE_SUFFIXES) and not any(d in p for d in SKIP_DIRS)
    ][:MAX_FILES]
    if not paths:
        return "(no Python/JS/TS source files found)"
    contents = await sandbox.archive_files(paths)
    files: list[FileEntry] = []
    for path in paths:
        data = contents.get(path)
        if data is None:
            files.append(FileEntry(path))
            continue
        lang = SOURCE_SUFFIXES[next(s for s in SOURCE_SUFFIXES if path.endswith(s))]
        try:
            symbols = extract_symbols(data, lang)
        except ValueError, UnicodeDecodeError:
            symbols = []
        idents = Counter(t for t in tokenize(data.decode("utf-8", errors="replace")))
        files.append(FileEntry(path, symbols, idents))
    ranked = rank(files, issue_text, await recency_scores(sandbox))
    return render(ranked, budget_chars=budget_chars)
