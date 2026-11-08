from decimal import Decimal


class InsufficientFunds(Exception):
    pass


class Account:
    def __init__(self, name: str, balance: Decimal = Decimal(0)) -> None:
        self.name = name
        self.balance = balance

    def deposit(self, amount: Decimal) -> None:
        if amount <= 0:
            raise ValueError("deposit must be positive")
        self.balance += amount

    def withdraw(self, amount: Decimal) -> None:
        """Withdraw up to the full balance; more than that raises InsufficientFunds."""
        if amount <= 0:
            raise ValueError("withdrawal must be positive")
        if amount > self.balance:
            raise InsufficientFunds(f"{self.name}: balance {self.balance} < {amount}")
        self.balance -= amount
