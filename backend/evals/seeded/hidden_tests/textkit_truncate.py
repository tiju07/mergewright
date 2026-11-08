from textkit.strings import truncate


def test_hidden_exact_width_untouched():
    assert truncate("hello", 5) == "hello"
    assert truncate("hello!", 5) == "he..."
