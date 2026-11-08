from textkit.strings import slugify


def test_hidden_none_and_empty():
    assert slugify(None) == ""
    assert slugify("") == ""
    assert slugify("A B") == "a-b"
