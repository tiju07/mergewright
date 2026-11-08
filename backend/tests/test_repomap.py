from collections import Counter

from agent.repomap import FileEntry, extract_symbols, rank, render, split_ident, tokenize

PY = b"""
import os

class Ledger:
    def total(self, start, end):
        return 0

    @property
    def size(self):
        return 1

def parse_amount(text: str) -> int:
    return int(text)
"""

TS = b"""
export function chunkList<T>(xs: T[], n: number): T[][] { return []; }
export const sumAll = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
class Cart { addItem(id: string) {} }
interface Item { id: string }
"""


def test_python_symbols_nested_and_decorated() -> None:
    syms = extract_symbols(PY, "python")
    names = [(s.kind, s.name, s.depth) for s in syms]
    assert ("class", "Ledger", 0) in names
    assert ("def", "total", 1) in names
    assert ("def", "size", 1) in names
    assert ("def", "parse_amount", 0) in names
    assert (
        next(s for s in syms if s.name == "parse_amount").signature
        == "def parse_amount(text: str) -> int"
    )


def test_typescript_symbols() -> None:
    names = {s.name for s in extract_symbols(TS, "typescript")}
    assert {"chunkList", "sumAll", "Cart", "addItem", "Item"} <= names


def test_tokenize_splits_identifiers() -> None:
    assert split_ident("parseAmountValue") == ["parse", "amount", "value"]
    assert "amount" in tokenize("parse_amount fails on commas")
    assert "the" not in tokenize("the bug")


def test_rank_prefers_files_matching_issue() -> None:
    files = [
        FileEntry("ledger/money.py", extract_symbols(PY, "python"), Counter(tokenize(PY.decode()))),
        FileEntry("ledger/report.py", [], Counter(tokenize("def render_report(rows): pass"))),
        FileEntry("docs/conf.py", [], Counter(tokenize("project = 'x'"))),
    ]
    ranked = rank(files, "parse_amount fails on thousands separators", {"docs/conf.py": 1.0})
    assert ranked[0].path == "ledger/money.py"
    out = render(ranked, budget_chars=2000)
    assert out.startswith("ledger/money.py")
    assert "def parse_amount(text: str) -> int  (L12)" in out


def test_render_respects_budget() -> None:
    files = [FileEntry(f"pkg/m{i}.py", [], Counter({"x": 1}), score=1.0) for i in range(100)]
    out = render(files, budget_chars=200)
    assert len(out) < 600
    assert "Other source files by directory: pkg/" in out
