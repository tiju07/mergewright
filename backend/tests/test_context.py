from agent.context import ContextState, clean, truncate


def test_truncate_keeps_head_and_tail() -> None:
    text = "\n".join(f"line {i}" for i in range(1000))
    out = truncate(text, max_lines=100)
    lines = out.splitlines()
    assert lines[0] == "line 0"
    assert lines[-1] == "line 999"
    assert "[900 lines omitted]" in out
    assert len(lines) == 101


def test_truncate_by_chars() -> None:
    out = truncate("x" * 50_000, max_chars=1000)
    assert "chars omitted" in out
    assert len(out) < 1100


def test_short_text_untouched() -> None:
    assert truncate("a\nb") == "a\nb"


def test_clean_strips_ansi_and_controls() -> None:
    raw = "\x1b[31mred\x1b[0m\r\nok\x07\x1b]8;;http://x\x07link\x1b]8;;\x07"
    assert clean(raw) == "red\noklink"


def test_notes_and_digest() -> None:
    st = ContextState()
    assert st.notes_block() is None
    st.update_notes("hypothesis: off by one")
    assert "<working_notes>" in (st.notes_block() or "")
    assert st.notes_block() is None
    assert st.notes_block(force=True) is not None
    st.update_notes("   ")
    assert st.notes == "hypothesis: off by one"
    st.record_view("a.py", 1, 40)
    st.changed.add("a.py")
    digest = st.files_digest()
    assert "a.py (lines 1-40)" in digest
    assert "Files changed so far:\n- a.py" in digest
