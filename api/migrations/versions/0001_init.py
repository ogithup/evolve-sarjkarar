"""Initial schema (PDF section 5 + Planned Structure additions).

Revision ID: 0001
"""
from pathlib import Path

from alembic import op

revision = "0001"
down_revision = None


def upgrade():
    op.execute((Path(__file__).resolve().parents[1] / "0001_init.sql").read_text(encoding="utf-8"))


def downgrade():
    for t in ["job", "field_check", "approval", "assumption", "plan_grid", "plan_pick", "plan_run", "data_snapshot",
              "weight_set", "ahp_answer", "expert", "app_user", "raster_grid", "kgm_class_line", "kgm_count", "ocm_poi",
              "osm_only_charger", "osm_transit", "osm_landuse", "osm_powerline", "osm_substation", "osm_mask", "osm_poi",
              "osm_road", "socket", "station_record", "station_site", "place", "work_window", "neighbourhood",
              "district", "source_run"]:
        op.execute(f"DROP TABLE IF EXISTS {t} CASCADE")
