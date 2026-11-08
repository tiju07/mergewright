from textkit.collections import chunks


def test_hidden_last_partial_chunk():
    assert chunks([1, 2, 3, 4, 5], 2) == [[1, 2], [3, 4], [5]]
    assert chunks([1], 3) == [[1]]
    assert chunks([], 2) == []
