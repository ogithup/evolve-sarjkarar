"""Sprint 1 schema (ONB-01..22): assumption status, expert soft delete, survey, station ignore, field price/observation,
parking sites. Only this migration may change the schema during the sprint.

Revision ID: 0002
"""
from alembic import op

revision = "0002"
down_revision = "0001"


def upgrade():
    op.execute("""
    ALTER TABLE assumption
      ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'varsayim'
        CHECK (status IN ('onayli','varsayim','dogrulanmadi','veri_yok')),
      ADD COLUMN IF NOT EXISTS literature text;
    ALTER TABLE expert ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
    ALTER TABLE field_check
      ADD COLUMN IF NOT EXISTS price_tl_m2 real,
      ADD COLUMN IF NOT EXISTS observation text;
    CREATE TABLE IF NOT EXISTS survey_response (
      id serial PRIMARY KEY,
      respondent text,
      answers jsonb NOT NULL,
      consent bool NOT NULL DEFAULT false,
      created_at timestamptz DEFAULT now());
    CREATE TABLE IF NOT EXISTS station_ignore (
      id serial PRIMARY KEY,
      station_id int NOT NULL,
      plan_id int REFERENCES plan_run ON DELETE CASCADE,
      reason text,
      user_id int REFERENCES app_user ON DELETE SET NULL,
      created_at timestamptz DEFAULT now(),
      UNIQUE (station_id, plan_id));
    CREATE TABLE IF NOT EXISTS parking_site (
      id serial PRIMARY KEY,
      kind text NOT NULL,
      name text,
      area_m2 real,
      geom geometry(MultiPolygon,4326) NOT NULL,
      source text NOT NULL,
      source_run_id int REFERENCES source_run);
    CREATE INDEX IF NOT EXISTS parking_site_geom_idx ON parking_site USING gist(geom);
    """)


def downgrade():
    op.execute("""
    DROP TABLE IF EXISTS parking_site CASCADE;
    DROP TABLE IF EXISTS station_ignore CASCADE;
    DROP TABLE IF EXISTS survey_response CASCADE;
    ALTER TABLE field_check DROP COLUMN IF EXISTS observation, DROP COLUMN IF EXISTS price_tl_m2;
    ALTER TABLE expert DROP COLUMN IF EXISTS deleted_at;
    ALTER TABLE assumption DROP COLUMN IF EXISTS literature, DROP COLUMN IF EXISTS status;
    """)
