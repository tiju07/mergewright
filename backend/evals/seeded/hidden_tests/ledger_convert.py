from decimal import Decimal

from ledger.money import convert


def test_hidden_no_rate_is_identity():
    assert convert(Decimal("5")) == Decimal("5")
    assert convert(Decimal("2"), Decimal("0.5")) == Decimal("1.00")
