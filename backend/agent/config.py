"""`.agent.yml`: per-repository configuration, validated with Pydantic."""

from decimal import Decimal
from typing import Literal

import yaml
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

# Always protected, whatever the repo config says. Repos can add to this list, never remove from it.
DEFAULT_PROTECTED_PATHS: tuple[str, ...] = (
    ".github/workflows/**",
    ".github/actions/**",
    ".agent.yml",
    "**/.env",
    "**/.env.*",
    "**/*.pem",
    "**/*.key",
    "**/id_rsa*",
    "**/id_ed25519*",
    "**/.npmrc",
    "**/.pypirc",
    "**/pip.conf",
)

DEFAULT_TEST_COMMAND = {
    "python": "python -m pytest -q",
    "javascript": "npm test --",
    "typescript": "npm test --",
}


class RepoConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    language: Literal["python", "javascript", "typescript"] = "python"
    setup: list[str] = Field(default_factory=list, max_length=20)
    test_command: str | None = None
    test_selector_template: str = "{test_command} {selector}"
    allowed_paths: list[str] = Field(default_factory=lambda: ["**"])
    protected_paths: list[str] = Field(default_factory=list)
    max_steps: int | None = Field(default=None, gt=0)
    max_cost_usd: Decimal | None = Field(default=None, gt=0)
    max_wall_s: int | None = Field(default=None, gt=0)
    sandbox_image: str | None = None

    @field_validator("test_selector_template")
    @classmethod
    def _template_has_placeholders(cls, v: str) -> str:
        if "{selector}" not in v:
            raise ValueError("must contain {selector}")
        return v

    @property
    def resolved_test_command(self) -> str:
        return self.test_command or DEFAULT_TEST_COMMAND[self.language]

    @property
    def all_protected_paths(self) -> list[str]:
        return [*DEFAULT_PROTECTED_PATHS, *self.protected_paths]

    def selector_command(self, selector: str) -> str:
        return self.test_selector_template.format(
            test_command=self.resolved_test_command, selector=selector
        )

    def image(self, default_python: str, default_node: str) -> str:
        if self.sandbox_image:
            return self.sandbox_image
        return default_python if self.language == "python" else default_node


def parse_agent_yml(text: str | None) -> tuple[RepoConfig, list[str]]:
    """Parse `.agent.yml`. On error, fall back to defaults and return human-readable problems."""
    if not text or not text.strip():
        return RepoConfig(), []
    try:
        raw = yaml.safe_load(text)
    except yaml.YAMLError as exc:
        return RepoConfig(), [f"YAML syntax error: {exc}"]
    if not isinstance(raw, dict):
        return RepoConfig(), ["Top level must be a mapping of keys to values."]
    try:
        return RepoConfig.model_validate(raw), []
    except ValidationError as exc:
        errors = []
        for err in exc.errors():
            loc = ".".join(str(p) for p in err["loc"]) or "(root)"
            if err["type"] == "extra_forbidden":
                errors.append(f"`{loc}`: unknown key (check spelling against the reference)")
            else:
                errors.append(f"`{loc}`: {err['msg']}")
        return RepoConfig(), errors
