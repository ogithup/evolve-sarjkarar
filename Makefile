# ŞarjKarar developer tasks. Inside docker: make seed / make test use the api image.
DC ?= docker compose
RUN := $(DC) run --rm -w /app/api api

.PHONY: up seed seed-local test test-local test-core e2e lint fixture data down

up:
	$(DC) up -d db && $(DC) up api web

## migrate + load reference/demo-v10.html into PostGIS (source='demo_v10_seed')
seed:
	$(RUN) sh -c "alembic upgrade head && cd /app && python -m pipeline.seed_from_demo --reset"

seed-local:
	cd api && alembic upgrade head && cd .. && python -m pipeline.seed_from_demo --reset

test:
	$(RUN) sh -c "pytest -q && pytest -q tests/unit tests/parity --cov=sarjkarar.core --cov-branch --cov-fail-under=90"
	$(DC) run --rm --no-deps -v ./api/tests/fixtures:/api/tests/fixtures:ro web npx vitest run

test-local:
	cd api && pytest -q && pytest -q tests/unit tests/parity --cov=sarjkarar.core --cov-branch --cov-fail-under=90
	cd web && npx vitest run && npx tsc -b --noEmit

test-core:
	cd api && pytest -q tests/unit tests/parity --cov=sarjkarar.core --cov-branch --cov-report=term-missing --cov-fail-under=90

## browser flow (needs api :8000 + web :5173 running)
e2e:
	cd web && node tests/e2e/flow.mjs

lint:
	cd api && ruff check sarjkarar tests ../pipeline && ruff check --config sarjkarar/core/ruff.toml sarjkarar/core

## regenerate demo fixtures from reference/demo-v10.html (Playwright)
fixture:
	node tools/export_demo_fixture.js

## real source fetches, dry run only (EPDK: one real call per day)
data:
	for s in fetch_epdk fetch_osm fetch_worldpop fetch_ocm fetch_seffaf build_slope; do python -m pipeline.$$s --dry-run || exit 1; done

down:
	$(DC) down
