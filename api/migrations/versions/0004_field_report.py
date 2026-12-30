"""Field reports (#128): what the field worker ticks as a problem, who sent the check, and what the analyst did with it
(yeni -> goruldu -> cozuldu). The note itself goes into the existing column `observation`.

Revision ID: 0004
"""
from alembic import op

revision = "0004"
down_revision = "0003"


def upgrade():
    op.execute("""
    ALTER TABLE field_check
      ADD COLUMN IF NOT EXISTS issues text[] NOT NULL DEFAULT '{}',
      ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'yeni',
      ADD COLUMN IF NOT EXISTS status_by int REFERENCES app_user ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS status_at timestamptz,
      ADD COLUMN IF NOT EXISTS created_by int REFERENCES app_user ON DELETE SET NULL;
    """)


def downgrade():
    op.execute("""
    ALTER TABLE field_check DROP COLUMN IF EXISTS issues, DROP COLUMN IF EXISTS status, DROP COLUMN IF EXISTS status_by,
      DROP COLUMN IF EXISTS status_at, DROP COLUMN IF EXISTS created_by;
    """)
