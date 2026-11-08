"""Per-token prices (USD per million tokens), Anthropic first-party API, as of 2026-10.

Cost is computed client-side from response usage. Cache writes use the 5-minute TTL rate.
"""

from dataclasses import dataclass
from decimal import Decimal


@dataclass(frozen=True, slots=True)
class Price:
    input: Decimal
    output: Decimal
    cache_write: Decimal
    cache_read: Decimal


def _p(i: str, o: str, w: str, r: str) -> Price:
    return Price(Decimal(i), Decimal(o), Decimal(w), Decimal(r))


PRICES: dict[str, Price] = {
    "claude-sonnet-5-5": _p("2.00", "10.00", "2.50", "0.20"),
    "claude-opus-5-5": _p("4.00", "20.00", "5.00", "0.20"),
    # Haiku 5.5: rate for prompts up to 100K tokens; PR summaries stay well below that.
    "claude-haiku-5-5": _p("0.10", "0.50", "0.125", "0.01"),
    # Server-side refusal fallbacks may serve a turn from one of these.
    "claude-opus-4-8": _p("5.00", "25.00", "6.25", "0.50"),
    "claude-opus-5": _p("5.00", "25.00", "6.25", "0.50"),
}

MTOK = Decimal(1_000_000)


@dataclass(slots=True)
class Usage:
    input_tokens: int = 0
    output_tokens: int = 0
    cache_read_tokens: int = 0
    cache_write_tokens: int = 0

    def __iadd__(self, other: Usage) -> Usage:
        self.input_tokens += other.input_tokens
        self.output_tokens += other.output_tokens
        self.cache_read_tokens += other.cache_read_tokens
        self.cache_write_tokens += other.cache_write_tokens
        return self

    @property
    def prompt_tokens(self) -> int:
        return self.input_tokens + self.cache_read_tokens + self.cache_write_tokens


def cost_usd(usage: Usage, model: str, price_override: Price | None = None) -> Decimal:
    """Cost of one call. Unknown models (e.g. behind an OpenAI-compatible gateway) cost 0 unless
    the caller supplies a price, so budgets there must lean on steps and wall time."""
    price = price_override or PRICES.get(model)
    if price is None:
        return Decimal(0)
    return (
        usage.input_tokens * price.input
        + usage.output_tokens * price.output
        + usage.cache_write_tokens * price.cache_write
        + usage.cache_read_tokens * price.cache_read
    ) / MTOK


def cost_without_cache(usage: Usage, model: str) -> Decimal:
    """Cost of the same call with no prompt caching (every prompt token at the input rate)."""
    price = PRICES.get(model)
    if price is None:
        return Decimal(0)
    return (usage.prompt_tokens * price.input + usage.output_tokens * price.output) / MTOK
