"""Database engine, session factory and shared column types."""
from collections.abc import Iterator
from datetime import datetime, timezone

from sqlalchemy import DateTime, create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.types import TypeDecorator


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class UTCDateTime(TypeDecorator):
    """Stores datetimes as naive UTC and always returns timezone-aware UTC values.

    SQLite has no timezone support, so this keeps behaviour identical across databases.
    """

    impl = DateTime
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is None:
            return None
        if value.tzinfo is None:
            raise ValueError("Naive datetimes are not allowed; use timezone-aware UTC values")
        return value.astimezone(timezone.utc).replace(tzinfo=None)

    def process_result_value(self, value, dialect):
        if value is None:
            return None
        return value.replace(tzinfo=timezone.utc)


class Base(DeclarativeBase):
    pass


def make_engine(url: str) -> Engine:
    connect_args = {}
    if url.startswith("sqlite"):
        # Writers wait (instead of failing) while another transaction holds the write lock.
        connect_args = {"check_same_thread": False, "timeout": 30}
    engine = create_engine(url, connect_args=connect_args, future=True)

    if url.startswith("sqlite"):

        @event.listens_for(engine, "connect")
        def _sqlite_pragmas(dbapi_conn, _):
            cur = dbapi_conn.cursor()
            cur.execute("PRAGMA foreign_keys=ON")
            cur.execute("PRAGMA busy_timeout=30000")
            cur.close()

    return engine


def migrate(engine: Engine) -> None:
    """Bring databases created by older versions up to date (no Alembic yet).

    * groups.invite_code   - added for shareable invite links
    * guests.email         - now nullable (link guests have no email)
    """
    from sqlalchemy import inspect, text

    insp = inspect(engine)
    sqlite = engine.dialect.name == "sqlite"
    group_cols = {c["name"] for c in insp.get_columns("groups")}
    with engine.begin() as conn:
        if "invite_code" not in group_cols:
            conn.execute(text("ALTER TABLE groups ADD COLUMN invite_code VARCHAR(32)"))
            conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS ix_groups_invite_code ON groups (invite_code)"))
    email = next(c for c in insp.get_columns("guests") if c["name"] == "email")
    if email["nullable"]:
        return
    if not sqlite:
        with engine.begin() as conn:
            conn.execute(text("ALTER TABLE guests ALTER COLUMN email DROP NOT NULL"))
        return
    # SQLite can't drop NOT NULL in place: rebuild the table with the same definition.
    with engine.connect() as conn:
        conn.exec_driver_sql("PRAGMA foreign_keys=OFF")
        try:
            ddl = conn.exec_driver_sql("SELECT sql FROM sqlite_master WHERE type='table' AND name='guests'").scalar()
            new_ddl = ddl.replace("email VARCHAR(320) NOT NULL", "email VARCHAR(320)").replace("CREATE TABLE guests", "CREATE TABLE guests__new", 1)
            conn.exec_driver_sql("BEGIN")
            conn.exec_driver_sql(new_ddl)
            conn.exec_driver_sql("INSERT INTO guests__new SELECT * FROM guests")
            conn.exec_driver_sql("DROP TABLE guests")
            conn.exec_driver_sql("ALTER TABLE guests__new RENAME TO guests")
            conn.exec_driver_sql("CREATE UNIQUE INDEX IF NOT EXISTS ix_guests_email ON guests (email)")
            conn.exec_driver_sql("COMMIT")
        except Exception:
            conn.exec_driver_sql("ROLLBACK")
            raise
        finally:
            conn.exec_driver_sql("PRAGMA foreign_keys=ON")


class Database:
    """Holds the engine + session factory so tests can swap in their own database."""

    def __init__(self, url: str):
        self.engine = make_engine(url)
        self.SessionLocal = sessionmaker(bind=self.engine, autoflush=False, expire_on_commit=False)

    def create_all(self) -> None:
        from app import models  # noqa: F401  (registers models)

        Base.metadata.create_all(self.engine)
        migrate(self.engine)

    def session(self) -> Iterator[Session]:
        db = self.SessionLocal()
        try:
            yield db
        finally:
            db.close()
