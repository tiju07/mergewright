from textkit.strings import count_words, slugify, title_case, truncate, wrap


def test_truncate_cuts_long_text():
    assert truncate("hello world", 8) == "hello..."


def test_slugify_basic():
    assert slugify("Hello, World!") == "hello-world"


def test_wrap_splits_on_words():
    assert wrap("one two three", width=7) == ["one two", "three"]


def test_title_case_keeps_minor_words_lower():
    assert title_case("war and peace") == "War and Peace"


def test_count_words_simple():
    assert count_words("a b c") == 3
