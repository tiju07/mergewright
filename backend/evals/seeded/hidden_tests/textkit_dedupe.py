from textkit.collections import dedupe


def test_hidden_calls_are_independent():
    assert dedupe([1, 2]) == [1, 2]
    assert dedupe([1, 2]) == [1, 2]
    assert dedupe([2, 2, 3]) == [2, 3]
