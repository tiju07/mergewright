from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from agent.config import RepoConfig
from agent.loop import Budget
from app.config import Settings
from app.models import Repo, Run


def effective_budget(settings: Settings, config: RepoConfig) -> Budget:
    """Repo config may tighten the global limits, never loosen them."""
    return Budget(
        max_steps=min(config.max_steps or settings.max_steps, settings.max_steps),
        max_cost_usd=min(config.max_cost_usd or settings.max_cost_usd, settings.max_cost_usd),
        max_wall_s=min(config.max_wall_s or settings.max_wall_seconds, settings.max_wall_seconds),
    )


async def spent_today(session: AsyncSession, installation_id: int) -> Decimal:
    midnight = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
    total = await session.scalar(
        select(func.coalesce(func.sum(Run.cost_usd), 0))
        .join(Repo, Run.repo_id == Repo.id)
        .where(Repo.installation_id == installation_id, Run.created_at >= midnight)
    )
    return Decimal(total or 0)
