from decimal import Decimal

from ledger.money import parse_amount


def test_hidden_thousands_separators():
    assert parse_amount("1,234.50") == Decimal("1234.50")
    assert parse_amount("$2,000") == Decimal("2000.00")
