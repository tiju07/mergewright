from textkit.strings import wrap


def test_hidden_default_width_80():
    assert wrap("the quick brown fox") == ["the quick brown fox"]
    assert len(wrap("word " * 40)) == 3
