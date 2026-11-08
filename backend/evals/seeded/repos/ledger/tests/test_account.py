from decimal import Decimal

import pytest

from ledger.account import Account, InsufficientFunds


def test_deposit_and_withdraw():
    acct = Account("cash", Decimal("10"))
    acct.deposit(Decimal("5"))
    acct.withdraw(Decimal("3"))
    assert acct.balance == Decimal("12")


def test_overdraft_rejected():
    with pytest.raises(InsufficientFunds):
        Account("cash", Decimal("1")).withdraw(Decimal("2"))
