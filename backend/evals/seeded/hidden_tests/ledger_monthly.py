from datetime import date
from decimal import Decimal

from ledger.ledger import Ledger, Transaction


def test_hidden_keyed_by_year_and_month():
    lg = Ledger()
    lg.add(Transaction(date(2025, 1, 3), Decimal("1")))
    lg.add(Transaction(date(2026, 1, 3), Decimal("2")))
    assert lg.monthly_summary() == {(2025, 1): Decimal("1"), (2026, 1): Decimal("2")}
