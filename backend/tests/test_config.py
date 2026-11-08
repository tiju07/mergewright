import pytest
from pydantic import ValidationError

from app.config import PRODUCT_NAME_DEFAULT, Settings


def test_defaults_are_bootable_without_secrets(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("GITHUB_WEBHOOK_SECRET", "PRODUCT_NAME", "LLM_MODEL_AGENT"):
        monkeypatch.delenv(name, raising=False)
    s = Settings(_env_file=None)
    assert s.product_name == PRODUCT_NAME_DEFAULT
    assert s.github_webhook_secret is None
    assert s.llm_model_agent == "claude-sonnet-5-5"


def test_product_name_is_renamable(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PRODUCT_NAME", "FixBot")
    assert Settings(_env_file=None).product_name == "FixBot"


@pytest.mark.parametrize("field", ["MAX_STEPS", "MAX_COST_USD", "MAX_WALL_SECONDS", "SANDBOX_PIDS"])
def test_budgets_must_be_positive(monkeypatch: pytest.MonkeyPatch, field: str) -> None:
    monkeypatch.setenv(field, "0")
    with pytest.raises(ValidationError):
        Settings(_env_file=None)


def test_secrets_are_masked_in_repr(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-very-secret")
    assert "sk-very-secret" not in repr(Settings(_env_file=None))
