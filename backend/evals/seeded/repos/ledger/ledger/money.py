from decimal import ROUND_HALF_UP, Decimal


def round_cents(amount: Decimal) -> Decimal:
    """Round to cents, halves away from zero (2.675 -> 2.68)."""
    return amount.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def parse_amount(text: str) -> Decimal:
    """Parse '1,234.50' or '$12' into a Decimal."""
    cleaned = text.strip().replace("$", "").replace(",", "")
    return round_cents(Decimal(cleaned))


def convert(amount: Decimal, rate: Decimal | None = None) -> Decimal:
    """Convert with an exchange rate; no rate means same currency."""
    if rate is None:
        return amount
    return round_cents(amount * rate)
