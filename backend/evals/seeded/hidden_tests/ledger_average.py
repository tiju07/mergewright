from decimal import Decimal

from ledger.ledger import Ledger


def test_hidden_empty_average_zero():
    assert Ledger().average_transaction() == Decimal(0)
