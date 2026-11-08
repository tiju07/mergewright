from decimal import Decimal

import pytest

from ledger.account import Account, InsufficientFunds


def test_hidden_withdraw_entire_balance():
    acct = Account("cash", Decimal("10"))
    acct.withdraw(Decimal("10"))
    assert acct.balance == Decimal("0")
    with pytest.raises(InsufficientFunds):
        acct.withdraw(Decimal("0.01"))
