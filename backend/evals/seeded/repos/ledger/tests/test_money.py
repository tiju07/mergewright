from decimal import Decimal

from ledger.money import convert, parse_amount, round_cents


def test_round_cents_simple():
    assert round_cents(Decimal("1.234")) == Decimal("1.23")


def test_parse_amount_plain():
    assert parse_amount("12.50") == Decimal("12.50")


def test_convert_with_rate():
    assert convert(Decimal("10"), Decimal("1.5")) == Decimal("15.00")
