from decimal import Decimal

from agent.pricing import Usage, cost_usd, cost_without_cache


def test_sonnet_cost_with_cache() -> None:
    u = Usage(
        input_tokens=1_000_000,
        output_tokens=100_000,
        cache_read_tokens=2_000_000,
        cache_write_tokens=100_000,
    )
    # 2.00 + 1.00 + 0.40 + 0.25
    assert cost_usd(u, "claude-sonnet-5-5") == Decimal("3.65")
    # without cache: 3.1M input * 2 + 0.1M * 10
    assert cost_without_cache(u, "claude-sonnet-5-5") == Decimal("7.2")


def test_unknown_model_costs_zero_and_usage_adds() -> None:
    assert cost_usd(Usage(10, 10), "gateway/some-model") == Decimal(0)
    total = Usage()
    total += Usage(1, 2, 3, 4)
    total += Usage(1, 2, 3, 4)
    assert (total.input_tokens, total.output_tokens, total.prompt_tokens) == (2, 4, 16)
