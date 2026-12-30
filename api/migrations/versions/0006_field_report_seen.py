"""Field report answers (#136): when the field worker who sent a report read the analyst's latest state
(Görüldü / Çözüldü) of it. Empty or older than status_at = an unread answer on the field worker's bell.

Revision ID: 0006
"""
from alembic import op

revision = "0006"
down_revision = "0005"


def upgrade():
    op.execute("ALTER TABLE field_check ADD COLUMN IF NOT EXISTS sender_seen_at timestamptz;")


def downgrade():
    op.execute("ALTER TABLE field_check DROP COLUMN IF EXISTS sender_seen_at;")
