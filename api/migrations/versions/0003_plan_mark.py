"""Saved plans (#121): what one user keeps about a plan for themselves (★, a private note, the first time they opened it).
It is per user, so it does not go into plan_run.params.

Revision ID: 0003
"""
from alembic import op

revision = "0003"
down_revision = "0002"


def upgrade():
    op.execute("""
    CREATE TABLE IF NOT EXISTS plan_mark (
      user_id int NOT NULL REFERENCES app_user ON DELETE CASCADE,
      plan_id int NOT NULL REFERENCES plan_run ON DELETE CASCADE,
      saved bool NOT NULL DEFAULT false,
      note text,
      first_seen_at timestamptz,
      saved_at timestamptz,
      PRIMARY KEY (user_id, plan_id));
    """)


def downgrade():
    op.execute("DROP TABLE IF EXISTS plan_mark CASCADE;")
