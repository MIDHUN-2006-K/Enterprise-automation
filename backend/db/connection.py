"""
Database connection pool using psycopg2.
Call init_db() once at FastAPI startup.
"""
import psycopg2
from psycopg2 import pool
import os
from contextlib import contextmanager

_pool: pool.SimpleConnectionPool = None


def init_db():
    """Initialize the connection pool. Call once at app startup."""
    global _pool
    dsn = os.environ.get("DATABASE_URL") or os.environ.get("DB_URL")
    if not dsn:
        raise RuntimeError("DATABASE_URL or DB_URL environment variable is required")
    # Strip surrounding quotes if present
    dsn = dsn.strip().strip('"').strip("'")
    _pool = pool.SimpleConnectionPool(minconn=1, maxconn=10, dsn=dsn)
    print(f"[DB] Connected to PostgreSQL (pool: 1-10 connections)")
    _run_migrations()


def _run_migrations():
    """Run safe, idempotent schema migrations."""
    migrations = [
        # Add required_fields JSONB column to onboarding_configs
        """
        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM information_schema.columns
                WHERE table_name = 'onboarding_configs' AND column_name = 'required_fields'
            ) THEN
                ALTER TABLE onboarding_configs ADD COLUMN required_fields JSONB DEFAULT '[]';
            END IF;
        END $$;
        """,
    ]
    conn = _pool.getconn()
    try:
        cur = conn.cursor()
        for sql in migrations:
            cur.execute(sql)
        conn.commit()
        print("[DB] Migrations applied successfully")
    except Exception as e:
        conn.rollback()
        print(f"[DB] Migration warning: {e}")
    finally:
        _pool.putconn(conn)


@contextmanager
def get_conn():
    """Context manager for a connection from the pool."""
    conn = _pool.getconn()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        _pool.putconn(conn)
