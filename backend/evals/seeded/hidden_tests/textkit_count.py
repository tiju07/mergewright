from textkit.strings import count_words


def test_hidden_whitespace_runs():
    assert count_words("hello  world") == 2
    assert count_words("") == 0
    assert count_words(" a\tb\nc ") == 3
