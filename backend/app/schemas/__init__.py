"""API response models (the OpenAPI schema the frontend client is generated from)."""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict

from app.models import RunStatus, RunTrigger, StepKind


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class UserOut(ORM):
    id: int
    login: str
    avatar_url: str | None


class MeOut(BaseModel):
    user: UserOut | None
    install_url: str | None


class StepOut(ORM):
    idx: int
    kind: StepKind
    tool: str | None
    args: dict[str, Any] | None
    output_preview: str | None
    has_full_output: bool
    exit_code: int | None
    duration_ms: int | None
    input_tokens: int | None
    output_tokens: int | None
    created_at: datetime


class RunSummary(ORM):
    id: uuid.UUID
    repo_full_name: str | None
    issue_number: int | None
    issue_title: str
    issue_url: str | None
    status: RunStatus
    trigger: RunTrigger
    model: str
    steps: int
    cost_usd: Decimal
    wall_s: float | None
    pr_number: int | None
    pr_url: str | None
    is_public: bool
    created_at: datetime
    finished_at: datetime | None


class Budget(BaseModel):
    max_steps: int
    max_cost_usd: Decimal
    max_wall_s: int


class Finding(BaseModel):
    rule: str
    severity: Literal["block", "warn"]
    path: str
    message: str
    line: int | None = None


class RunDetail(RunSummary):
    triggered_by: str | None
    input_tokens: int
    output_tokens: int
    cache_read_tokens: int
    reproduced: bool | None
    repro_test_path: str | None
    tests_passed: bool | None
    suite_summary: dict[str, Any] | None
    failure_reason: str | None
    scanner_findings: list[Finding] | None
    started_at: datetime | None
    has_patch: bool
    budget: Budget
    can_cancel: bool


class Page[T](BaseModel):
    items: list[T]
    next_cursor: str | None


class RepoOut(ORM):
    id: int
    full_name: str
    default_branch: str
    private: bool
    enabled: bool
    config: dict[str, Any] | None
    installation_id: int


class RepoPatch(BaseModel):
    enabled: bool


class InstallationOut(ORM):
    id: int
    account_login: str
    account_type: str
    suspended_at: datetime | None
