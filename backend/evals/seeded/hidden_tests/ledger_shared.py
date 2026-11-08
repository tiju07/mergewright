from datetime import date
from decimal import Decimal

from ledger.ledger import Ledger, Transaction


def test_hidden_instances_independent():
    a, b = Ledger(), Ledger()
    a.add(Transaction(date(2026, 1, 1), Decimal("1")))
    assert b.entries == []
    seed = [Transaction(date(2026, 1, 1), Decimal("1"))]
    c = Ledger(seed)
    c.add(Transaction(date(2026, 1, 2), Decimal("2")))
    assert len(seed) == 1
