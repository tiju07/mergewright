from decimal import Decimal

from ledger.money import round_cents


def test_hidden_half_up():
    assert round_cents(Decimal("2.675")) == Decimal("2.68")
    assert round_cents(Decimal("2.665")) == Decimal("2.67")
    assert round_cents(Decimal("-1.005")) == Decimal("-1.01")
