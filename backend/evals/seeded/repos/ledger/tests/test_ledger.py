from datetime import date
from decimal import Decimal

from ledger.ledger import Ledger, Transaction


def test_total_in_range():
    lg = Ledger()
    lg.add(Transaction(date(2026, 1, 5), Decimal("10")))
    lg.add(Transaction(date(2026, 2, 5), Decimal("20")))
    assert lg.total(date(2026, 1, 1), date(2026, 1, 31)) == Decimal("10")


def test_average():
    lg = Ledger(
        [Transaction(date(2026, 1, 1), Decimal("2")), Transaction(date(2026, 1, 2), Decimal("4"))]
    )
    assert lg.average_transaction() == Decimal("3")
