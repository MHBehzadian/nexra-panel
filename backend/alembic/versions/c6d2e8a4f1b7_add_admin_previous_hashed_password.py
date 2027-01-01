"""add previous_hashed_password for admins

Revision ID: c6d2e8a4f1b7
Revises: b8e4f2a6d1c9
Create Date: 2027-01-01 15:30:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'c6d2e8a4f1b7'
down_revision: Union[str, None] = 'b8e4f2a6d1c9'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('admins', sa.Column('previous_hashed_password', sa.String(), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    with op.batch_alter_table('admins') as batch_op:
        batch_op.drop_column('previous_hashed_password')
