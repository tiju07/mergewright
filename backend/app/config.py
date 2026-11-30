from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

PRODUCT_NAME_DEFAULT = "Mergewright"


class Settings(BaseSettings):
    """Process configuration. Secrets come from env vars or mounted files only."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    product_name: str = PRODUCT_NAME_DEFAULT
    environment: Literal["dev", "test", "prod"] = "dev"
    public_base_url: str = "http://localhost:8080"

    # GitHub App (required from phase 3 onwards; optional so the stack boots without them)
    github_app_id: int | None = None
    github_app_slug: str | None = None
    github_private_key_path: Path | None = None
    github_webhook_secret: SecretStr | None = None
    github_client_id: str | None = None
    github_client_secret: SecretStr | None = None
    session_secret: SecretStr | None = None
    github_api_url: str = "https://api.github.com"
    github_web_url: str = "https://github.com"
    # Browser-facing GitHub URL (OAuth authorize, install links); differs only in demo/e2e mode.
    github_web_public_url: str | None = None
    # Where the worker clones from and pushes to; tests point this at local bare repos.
    github_git_url: str = "https://github.com"
    trigger_label: str = "agent:attempt"
    session_ttl_s: int = 7 * 24 * 3600

    database_url: str = "postgresql+asyncpg://mergewright:mergewright@localhost:5433/mergewright"
    redis_url: str = "redis://localhost:6380/0"

    s3_endpoint: str = "http://localhost:9000"
    s3_bucket: str = "mergewright"
    s3_access_key: SecretStr = SecretStr("mergewright")
    s3_secret_key: SecretStr = SecretStr("mergewright-dev-secret")
    # Artifacts are stored under this local directory instead of S3 when set (CLI/tests).
    artifacts_dir: Path | None = None

    # "replay" serves recorded turns from llm_replay_dir: demos and e2e tests with no paid calls.
    llm_provider: Literal["anthropic", "openai_compat", "replay"] = "anthropic"
    llm_replay_dir: Path | None = None
    anthropic_api_key: SecretStr | None = None
    llm_model_agent: str = "claude-sonnet-5-5"
    llm_model_hard: str = "claude-opus-5-5"
    llm_model_fast: str = "claude-haiku-5-5"
    llm_effort: Literal["low", "medium", "high", "xhigh", "max"] = "medium"
    openai_compat_base_url: str | None = None
    openai_compat_api_key: SecretStr | None = None

    max_steps: int = Field(default=60, gt=0)
    max_cost_usd: Decimal = Field(default=Decimal("2.00"), gt=0)
    max_wall_seconds: int = Field(default=1500, gt=0)
    installation_daily_budget_usd: Decimal = Field(default=Decimal("10"), gt=0)

    sandbox_runtime: Literal["runc", "runsc"] = "runc"
    sandbox_cpus: float = Field(default=2, gt=0)
    sandbox_memory: str = "4g"
    sandbox_pids: int = Field(default=512, gt=0)
    sandbox_network: str = "mergewright-sandbox"
    package_proxy_url: str = "http://pypi-proxy:3141/root/pypi/+simple/"
    npm_proxy_url: str = "http://npm-proxy:4873/"

    public_demo_repo: str | None = None
    results_dir: Path = Path(__file__).resolve().parents[2] / "results"
    worker_metrics_port: int = 9100

    otel_exporter_otlp_endpoint: str | None = None
    log_level: str = "INFO"


def public_github_url(s: Settings) -> str:
    return s.github_web_public_url or s.github_web_url


@lru_cache
def get_settings() -> Settings:
    return Settings()
