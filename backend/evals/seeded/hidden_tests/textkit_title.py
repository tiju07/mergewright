from textkit.strings import title_case


def test_hidden_first_word_capitalised():
    assert title_case("the lord of the rings") == "The Lord of the Rings"
    assert title_case("war and peace") == "War and Peace"
