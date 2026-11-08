from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from decimal import Decimal


@dataclass(frozen=True)
class Transaction:
    day: date
    amount: Decimal
    memo: str = ""


class Ledger:
    def __init__(self, entries: list[Transaction] | None = None) -> None:
        self.entries = list(entries) if entries is not None else []

    def add(self, tx: Transaction) -> None:
        self.entries.append(tx)

    def total(self, start: date, end: date) -> Decimal:
        """Sum of amounts with start <= day <= end (both inclusive)."""
        return sum((t.amount for t in self.entries if start <= t.day <= end), Decimal(0))

    def monthly_summary(self) -> dict[tuple[int, int], Decimal]:
        """Totals keyed by (year, month)."""
        out: dict[tuple[int, int], Decimal] = defaultdict(Decimal)
        for t in self.entries:
            out[(t.day.year, t.day.month)] += t.amount
        return dict(out)

    def average_transaction(self) -> Decimal:
        """Mean amount; an empty ledger averages to 0."""
        if not self.entries:
            return Decimal(0)
        return sum((t.amount for t in self.entries), Decimal(0)) / len(self.entries)
