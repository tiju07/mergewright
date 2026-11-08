from datetime import date
from decimal import Decimal

from ledger.ledger import Ledger, Transaction


def test_hidden_end_date_inclusive():
    lg = Ledger()
    lg.add(Transaction(date(2026, 1, 1), Decimal("1")))
    lg.add(Transaction(date(2026, 1, 31), Decimal("2")))
    lg.add(Transaction(date(2026, 2, 1), Decimal("4")))
    assert lg.total(date(2026, 1, 1), date(2026, 1, 31)) == Decimal("3")
