from alembic import context
from sqlalchemy import create_engine

from sarjkarar.settings import settings

def run():
    eng = create_engine(settings.database_url)
    with eng.connect() as conn:
        context.configure(connection=conn, target_metadata=None)
        with context.begin_transaction():
            context.run_migrations()

run()
