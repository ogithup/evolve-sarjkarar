"""Field requests (#133): the analyst's "Saha kontrolü iste" as rows of their own, with a note and a state
(istendi -> acildi -> kontrol_edildi, or geri_alindi), so that a site can be asked again and the field worker can be told.
The requests kept so far in plan_run.params.field_request are copied.

Revision ID: 0005
"""
from alembic import op

revision = "0005"
down_revision = "0004"


def upgrade():
    op.execute("""
    CREATE TABLE IF NOT EXISTS field_request (
      id serial PRIMARY KEY,
      plan_id int NOT NULL REFERENCES plan_run ON DELETE CASCADE,
      seq smallint NOT NULL,
      note text,
      status text NOT NULL DEFAULT 'istendi',
      requested_by int REFERENCES app_user ON DELETE SET NULL,
      requested_at timestamptz NOT NULL DEFAULT now(),
      opened_at timestamptz,
      done_at timestamptz,
      field_check_id int REFERENCES field_check ON DELETE SET NULL);
    CREATE INDEX IF NOT EXISTS field_request_site ON field_request (plan_id, seq);
    CREATE INDEX IF NOT EXISTS field_request_status ON field_request (status);

    INSERT INTO field_request (plan_id, seq, status, requested_by, requested_at, done_at, field_check_id)
    SELECT pr.id, pk.seq, CASE WHEN fc.id IS NULL THEN 'istendi' ELSE 'kontrol_edildi' END, pr.created_by,
           coalesce((pr.params->'field_request_at'->>q.seq)::timestamptz, pr.created_at, now()), fc.checked_at, fc.id
    FROM plan_run pr
    CROSS JOIN LATERAL jsonb_array_elements_text(
      CASE WHEN jsonb_typeof(pr.params->'field_request') = 'array' THEN pr.params->'field_request' ELSE '[]'::jsonb END) AS q(seq)
    JOIN plan_pick pk ON pk.plan_id = pr.id AND pk.seq::text = q.seq
    LEFT JOIN LATERAL (SELECT f.id, f.checked_at FROM field_check f WHERE f.plan_id = pr.id AND f.seq = pk.seq
                       ORDER BY f.id DESC LIMIT 1) fc ON true
    WHERE NOT EXISTS (SELECT 1 FROM field_request r WHERE r.plan_id = pr.id AND r.seq = pk.seq);
    """)


def downgrade():
    op.execute("DROP TABLE IF EXISTS field_request CASCADE;")
