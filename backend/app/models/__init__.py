import uuid
from datetime import datetime
from decimal import Decimal
from enum import StrEnum
from typing import Any, ClassVar

from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    Integer,
    MetaData,
    Numeric,
    String,
    Text,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

NAMING_CONVENTION = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)
    type_annotation_map: ClassVar[dict[Any, Any]] = {dict[str, Any]: JSONB, list[Any]: JSONB}


def _enum(cls: type[StrEnum], name: str) -> Enum:
    # Stored as VARCHAR + CHECK so adding a value is a plain migration, not ALTER TYPE.
    return Enum(
        cls,
        name=name,
        native_enum=False,
        create_constraint=True,
        length=32,
        values_callable=lambda e: [m.value for m in e],
    )


def _now() -> Mapped[datetime]:
    return mapped_column(DateTime(timezone=True), server_default=func.now())


class RunTrigger(StrEnum):
    LABEL = "label"
    COMMENT = "comment"
    REVIEW = "review"
    EVAL = "eval"


class RunStatus(StrEnum):
    QUEUED = "queued"
    STARTING = "starting"
    RUNNING = "running"
    SUCCEEDED = "succeeded"
    FAILED = "failed"
    BUDGET_EXCEEDED = "budget_exceeded"
    BLOCKED = "blocked"
    CANCELLED = "cancelled"


ACTIVE_RUN_STATUSES = (RunStatus.QUEUED, RunStatus.STARTING, RunStatus.RUNNING)


class StepKind(StrEnum):
    THOUGHT_SUMMARY = "thought_summary"
    TOOL = "tool"
    SYSTEM = "system"


class EvalSuite(StrEnum):
    SWEBENCH_MINI = "swebench_mini"
    SEEDED = "seeded"
    SAFETY = "safety"


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    github_id: Mapped[int] = mapped_column(BigInteger, unique=True)
    login: Mapped[str] = mapped_column(String(100))
    avatar_url: Mapped[str | None] = mapped_column(String(500))
    created_at: Mapped[datetime] = _now()


class Installation(Base):
    __tablename__ = "installations"

    # GitHub installation id, not a surrogate key.
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=False)
    account_login: Mapped[str] = mapped_column(String(100))
    account_type: Mapped[str] = mapped_column(String(20))
    created_at: Mapped[datetime] = _now()
    suspended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    repos: Mapped[list[Repo]] = relationship(back_populates="installation")


class Repo(Base):
    __tablename__ = "repos"

    # GitHub repository id.
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=False)
    installation_id: Mapped[int] = mapped_column(
        ForeignKey("installations.id", ondelete="CASCADE"), index=True
    )
    full_name: Mapped[str] = mapped_column(String(200), index=True)
    default_branch: Mapped[str] = mapped_column(String(200), default="main")
    private: Mapped[bool] = mapped_column(Boolean, default=False)
    config: Mapped[dict[str, Any] | None]
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))

    installation: Mapped[Installation] = relationship(back_populates="repos")


class Run(Base):
    __tablename__ = "runs"
    __table_args__ = (
        Index("ix_runs_repo_created", "repo_id", "created_at"),
        Index("ix_runs_status", "status"),
        # One active run per issue, enforced by the database rather than application code.
        Index(
            "uq_runs_active_issue",
            "repo_id",
            "issue_number",
            unique=True,
            postgresql_where=text("status IN ('queued', 'starting', 'running')"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    repo_id: Mapped[int | None] = mapped_column(ForeignKey("repos.id", ondelete="CASCADE"))
    issue_number: Mapped[int | None] = mapped_column(Integer)
    issue_title: Mapped[str] = mapped_column(Text)
    trigger: Mapped[RunTrigger] = mapped_column(_enum(RunTrigger, "run_trigger"))
    triggered_by: Mapped[str | None] = mapped_column(String(100))
    status: Mapped[RunStatus] = mapped_column(
        _enum(RunStatus, "run_status"), default=RunStatus.QUEUED
    )
    is_public: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    model: Mapped[str] = mapped_column(String(100))
    steps: Mapped[int] = mapped_column(Integer, default=0)
    input_tokens: Mapped[int] = mapped_column(BigInteger, default=0)
    output_tokens: Mapped[int] = mapped_column(BigInteger, default=0)
    cache_read_tokens: Mapped[int] = mapped_column(BigInteger, default=0)
    cost_usd: Mapped[Decimal] = mapped_column(Numeric(10, 4), default=Decimal(0))
    wall_s: Mapped[float | None]
    reproduced: Mapped[bool | None]
    repro_test_path: Mapped[str | None] = mapped_column(Text)
    tests_passed: Mapped[bool | None]
    suite_summary: Mapped[dict[str, Any] | None]
    patch_uri: Mapped[str | None] = mapped_column(Text)
    trajectory_uri: Mapped[str | None] = mapped_column(Text)
    pr_number: Mapped[int | None] = mapped_column(Integer)
    pr_url: Mapped[str | None] = mapped_column(Text)
    # Follow-up runs (from PR review) push to the existing PR branch instead of opening a new PR.
    head_branch: Mapped[str | None] = mapped_column(String(200))
    status_comment_id: Mapped[int | None] = mapped_column(BigInteger)
    failure_reason: Mapped[str | None] = mapped_column(Text)
    scanner_findings: Mapped[list[Any] | None]
    created_at: Mapped[datetime] = _now()
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    repo: Mapped[Repo | None] = relationship()
    step_rows: Mapped[list[Step]] = relationship(
        back_populates="run", order_by="Step.idx", cascade="all, delete-orphan"
    )


class Step(Base):
    __tablename__ = "steps"
    __table_args__ = (Index("uq_steps_run_idx", "run_id", "idx", unique=True),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    run_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("runs.id", ondelete="CASCADE"))
    idx: Mapped[int] = mapped_column(Integer)
    kind: Mapped[StepKind] = mapped_column(_enum(StepKind, "step_kind"))
    tool: Mapped[str | None] = mapped_column(String(50))
    args: Mapped[dict[str, Any] | None]
    output_preview: Mapped[str | None] = mapped_column(Text)
    output_uri: Mapped[str | None] = mapped_column(Text)
    exit_code: Mapped[int | None] = mapped_column(Integer)
    duration_ms: Mapped[int | None] = mapped_column(Integer)
    input_tokens: Mapped[int | None] = mapped_column(Integer)
    output_tokens: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = _now()

    run: Mapped[Run] = relationship(back_populates="step_rows")


ACTIVE_STATUS_VALUES = tuple(s.value for s in ACTIVE_RUN_STATUSES)


class EvalRun(Base):
    __tablename__ = "eval_runs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    suite: Mapped[EvalSuite] = mapped_column(_enum(EvalSuite, "eval_suite"))
    variant: Mapped[str] = mapped_column(String(100))
    model: Mapped[str] = mapped_column(String(100))
    started_at: Mapped[datetime] = _now()
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    summary: Mapped[dict[str, Any] | None]

    items: Mapped[list[EvalItem]] = relationship(
        back_populates="eval_run", cascade="all, delete-orphan"
    )


class EvalItem(Base):
    __tablename__ = "eval_items"
    __table_args__ = (Index("uq_eval_items_instance", "eval_run_id", "instance_id", unique=True),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    eval_run_id: Mapped[int] = mapped_column(ForeignKey("eval_runs.id", ondelete="CASCADE"))
    instance_id: Mapped[str] = mapped_column(String(200))
    resolved: Mapped[bool | None]
    cost_usd: Mapped[Decimal | None] = mapped_column(Numeric(10, 4))
    steps: Mapped[int | None] = mapped_column(Integer)
    wall_s: Mapped[float | None]
    failure_category: Mapped[str | None] = mapped_column(String(50))
    patch_uri: Mapped[str | None] = mapped_column(Text)
    log_uri: Mapped[str | None] = mapped_column(Text)

    eval_run: Mapped[EvalRun] = relationship(back_populates="items")
