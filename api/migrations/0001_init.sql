-- ŞarjKarar schema (PDF section 5 + Planned Structure section 12: weight_set, assumption, plan_grid).
-- Storage EPSG:4326; computations transform to EPSG:5255 (TUREF / TM33).
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE source_run (
  id serial PRIMARY KEY, source text NOT NULL,        -- epdk, osm, worldpop, ocm, seffaf, dem, kgm, hgm, demo_v10_seed
  fetched_at timestamptz NOT NULL DEFAULT now(), data_date date, license text NOT NULL,
  attribution text NOT NULL, raw_path text, row_count int, sha256 text, notes text);

CREATE TABLE district (id serial PRIMARY KEY, idx smallint UNIQUE, name text UNIQUE NOT NULL,
  geom geometry(MultiPolygon,4326) NOT NULL, area_km2 real, hgm_km2 real, pop int, stats jsonb,
  source_run_id int REFERENCES source_run);
CREATE TABLE neighbourhood (id serial PRIMARY KEY, district_id int REFERENCES district, name text NOT NULL,
  src text CHECK (src IN ('seffaf','osm')), registered_pop int, worldpop_sum real, label_off int DEFAULT 0,
  geom geometry(MultiPolygon,4326), source_run_id int REFERENCES source_run);
CREATE TABLE work_window (id serial PRIMARY KEY, district_id int REFERENCES district, rank smallint,
  label text, center geometry(Point,4326), pop_est int);
CREATE TABLE place (id serial PRIMARY KEY, district_id int REFERENCES district, name text, type smallint,
  geom geometry(Point,4326), source_run_id int REFERENCES source_run);

CREATE TABLE station_site (id serial PRIMARY KEY, geom geometry(Point,4326) NOT NULL, name text, brand text, address text,
  is_public bool, has_dc bool, max_kw int, n_dc smallint, n_ac smallint, n_records smallint,
  epdk_seq int, doc_year smallint, green bool, address_outside_province bool, epdk_nos text, sockets text,
  source_run_id int REFERENCES source_run);
CREATE TABLE station_record (id serial PRIMARY KEY, site_id int REFERENCES station_site, epdk_no text UNIQUE,
  operator text, distribution_company text, raw jsonb);
CREATE TABLE socket (id serial PRIMARY KEY, record_id int REFERENCES station_record,
  current text CHECK (current IN ('AC','DC')), type text, kw real, count smallint);

CREATE TABLE osm_road (id bigserial PRIMARY KEY, cls smallint, access_ok bool, lanes smallint,
  geom geometry(LineString,4326), source_run_id int REFERENCES source_run);
CREATE TABLE osm_poi (id bigserial PRIMARY KEY, cat smallint, opening_24_7 smallint, wheelchair smallint, name text,
  geom geometry(Point,4326), source_run_id int REFERENCES source_run);
CREATE TABLE osm_mask (id bigserial PRIMARY KEY, kind smallint CHECK (kind IN (1,2,5)),
  geom geometry(MultiPolygon,4326), source_run_id int REFERENCES source_run);
CREATE TABLE osm_substation (id bigserial PRIMARY KEY, voltage_kv int, geom geometry(Point,4326), source_run_id int REFERENCES source_run);
CREATE TABLE osm_powerline (id bigserial PRIMARY KEY, kind smallint, kv int, geom geometry(LineString,4326), source_run_id int REFERENCES source_run);
CREATE TABLE osm_landuse (id bigserial PRIMARY KEY, kind smallint, geom geometry(LineString,4326), source_run_id int REFERENCES source_run);
CREATE TABLE osm_transit (id bigserial PRIMARY KEY, kind text CHECK (kind IN ('bus','metro')), geom geometry(Point,4326), source_run_id int REFERENCES source_run);
CREATE TABLE osm_only_charger (id bigserial PRIMARY KEY, name text, m int, geom geometry(Point,4326), source_run_id int REFERENCES source_run);
CREATE TABLE ocm_poi (id serial PRIMARY KEY, ocm_id int, date_created date, has_dc bool, geom geometry(Point,4326), raw jsonb,
  source_run_id int REFERENCES source_run);
CREATE TABLE kgm_count (id serial PRIMARY KEY, aadt int, by_class int[], kind smallint, motorway bool,
  suspect bool, rm int, road text, geom geometry(Point,4326), source_run_id int REFERENCES source_run);
CREATE TABLE kgm_class_line (id serial PRIMARY KEY, cls smallint, motorway bool, geom geometry(LineString,4326), source_run_id int REFERENCES source_run);
-- rasters: the pipeline may also load real rasters (raster2pgsql) into pop_raster / slope_mask;
-- the compute path reads the compact grids below (same values, faster to load).
CREATE TABLE raster_grid (name text PRIMARY KEY, meta jsonb NOT NULL, data bytea NOT NULL,
  source_run_id int REFERENCES source_run);

-- decision side
CREATE TABLE app_user (id serial PRIMARY KEY, pseudonym text UNIQUE NOT NULL,
  role text CHECK (role IN ('analist','karar','uzman','saha','yonetici')) NOT NULL,
  consent_read bool NOT NULL, consent_store bool NOT NULL, created_at timestamptz DEFAULT now(),
  delete_after date);
CREATE TABLE expert (id serial PRIMARY KEY, user_id int REFERENCES app_user ON DELETE SET NULL, label text,
  profile text, is_synthetic bool DEFAULT false);
CREATE TABLE ahp_answer (id serial PRIMARY KEY, expert_id int REFERENCES expert ON DELETE CASCADE,
  pairs smallint[] NOT NULL CHECK (array_length(pairs,1)=21), cr real, weights real[], answered_at timestamptz DEFAULT now());
CREATE TABLE weight_set (id serial PRIMARY KEY, method text CHECK (method IN ('ahp','slider','example')) NOT NULL,
  weights double precision[] NOT NULL, cr real, alias text, consent_id int REFERENCES app_user ON DELETE SET NULL,
  expert_ids int[], created_at timestamptz DEFAULT now());
CREATE TABLE data_snapshot (id serial PRIMARY KEY, created_at timestamptz DEFAULT now(), runs int[] NOT NULL, note text);
CREATE TABLE plan_run (id serial PRIMARY KEY, code text UNIQUE,
  district_id int REFERENCES district, window_center geometry(Point,4326), cell_m smallint, snapshot_id int REFERENCES data_snapshot,
  weights double precision[] NOT NULL, weight_src text, weight_set_id int REFERENCES weight_set, k smallint, d_min real, alpha real,
  phased bool, power_idx smallint, frame text, params jsonb,
  locks geometry(MultiPoint,4326), bans geometry(MultiPoint,4326), field_masks geometry(MultiPoint,4326),
  coverage real, mean_score real, reason text, share_token text UNIQUE,
  created_by int REFERENCES app_user ON DELETE SET NULL, created_at timestamptz DEFAULT now());
CREATE TABLE plan_pick (plan_id int REFERENCES plan_run ON DELETE CASCADE, seq smallint, cell_index int,
  geom geometry(Point,4326), score real, year smallint, charger text, kw int, neighbourhood text,
  slope_ok bool NOT NULL, PRIMARY KEY (plan_id, seq));
CREATE TABLE plan_grid (plan_id int PRIMARY KEY REFERENCES plan_run ON DELETE CASCADE, path text NOT NULL,
  sha256 text, created_at timestamptz DEFAULT now());
CREATE TABLE assumption (id serial PRIMARY KEY, plan_id int REFERENCES plan_run ON DELETE CASCADE, key text NOT NULL,
  value text NOT NULL, source text NOT NULL, tr_validated bool DEFAULT false);
CREATE TABLE approval (id serial PRIMARY KEY, plan_id int REFERENCES plan_run ON DELETE CASCADE, role text, reason text,
  approved_at timestamptz DEFAULT now(), snapshot_id int);
CREATE TABLE field_check (id serial PRIMARY KEY, plan_id int REFERENCES plan_run ON DELETE CASCADE, seq smallint,
  site_ok bool, open_24_7 bool, accessible_parking bool, panel_near bool, photo_path text,
  client_uuid uuid UNIQUE, checked_at timestamptz, received_at timestamptz DEFAULT now());
CREATE TABLE job (id uuid PRIMARY KEY, kind text, params jsonb, status text, progress real,
  result jsonb, error text, created_at timestamptz DEFAULT now(), started_at timestamptz, finished_at timestamptz);
CREATE INDEX ON job (status, created_at);

CREATE INDEX ON district USING gist(geom);
CREATE INDEX ON neighbourhood USING gist(geom);
CREATE INDEX ON station_site USING gist(geom);
CREATE INDEX ON osm_road USING gist(geom);
CREATE INDEX ON osm_poi USING gist(geom);
CREATE INDEX ON osm_mask USING gist(geom);
CREATE INDEX ON osm_substation USING gist(geom);
CREATE INDEX ON osm_powerline USING gist(geom);
CREATE INDEX ON osm_landuse USING gist(geom);
CREATE INDEX ON osm_transit USING gist(geom);
CREATE INDEX ON ocm_poi USING gist(geom);
CREATE INDEX ON kgm_count USING gist(geom);
CREATE INDEX ON kgm_class_line USING gist(geom);
CREATE INDEX ON place USING gist(geom);
