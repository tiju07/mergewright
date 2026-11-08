"""run follow-up and status comment

Revision ID: be7513e1603e
Revises: bbb97b1ef7e6
Create Date: 2026-11-08 16:25:00.954576

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "be7513e1603e"
down_revision: str | Sequence[str] | None = "bbb97b1ef7e6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column("runs", sa.Column("head_branch", sa.String(length=200), nullable=True))
    op.add_column("runs", sa.Column("status_comment_id", sa.BigInteger(), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("runs", "status_comment_id")
    op.drop_column("runs", "head_branch")
