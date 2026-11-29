"""Deployment behaviour: /api prefix (Vercel forwards it unchanged), cron endpoint, platform defaults."""
import importlib

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy.dialects import postgresql
from sqlalchemy.schema import CreateTable

from app.config import Settings
from app.db import Base, Database
from app.main import create_app


def test_api_prefix_and_root_both_work(client, api):
    assert client.get("/api/health").json() == {"status": "ok"}
    assert client.get("/health").json() == {"status": "ok"}
    token = api.register("Owner")
    gid = api.group(token)
    assert client.get(f"/api/groups/{gid}", headers=api.h(token)).json()["id"] == gid
    assert client.get("/apiary").status_code == 404  # only a real path segment is stripped


def test_websocket_under_api_prefix(client, api):
    token = api.register("Owner")
    with client.websocket_connect("/api/ws") as ws:
        ws.send_json({"type": "auth", "token": token})
        assert ws.receive_json()["type"] == "ready"


def _app_with(settings_kwargs, tmp_path):
    s = Settings(_env_file=None, database_url=f"sqlite:///{tmp_path / 'c.db'}", scheduler_enabled=False,
                 rate_limit_enabled=False, media_dir=str(tmp_path / "m"), email_backend="memory",
                 notification_backend="memory", push_async=False, **settings_kwargs)
    return create_app(s, Database(s.database_url))


def test_cron_endpoint_requires_secret(tmp_path):
    with TestClient(_app_with({}, tmp_path)) as c:
        assert c.get("/api/internal/cron").status_code == 404  # disabled without a secret
    with TestClient(_app_with({"cron_secret": SecretStr("s3cret")}, tmp_path)) as c:
        assert c.get("/api/internal/cron").status_code == 401
        assert c.get("/api/internal/cron", headers={"Authorization": "Bearer wrong"}).status_code == 401
        r = c.get("/api/internal/cron", headers={"Authorization": "Bearer s3cret"})
        assert r.status_code == 200
        assert set(r.json()) == {"purged_events", "smart_reminders", "sent_reminders", "pushed"}


def test_vercel_defaults(monkeypatch):
    monkeypatch.setenv("VERCEL", "1")
    s = Settings(_env_file=None)
    assert s.scheduler_enabled is False and s.push_async is False
    assert s.media_dir == "/tmp/media" and s.database_url == "sqlite:////tmp/event.db"
    s = Settings(_env_file=None, database_url="postgres://u:p@host/db")
    assert s.database_url == "postgresql+psycopg://u:p@host/db"


def test_postgres_schema_compiles():
    """Every table must be valid PostgreSQL DDL (the production database on Vercel)."""
    from app import models  # noqa: F401

    dialect = postgresql.psycopg.dialect()
    for table in Base.metadata.sorted_tables:
        assert "CREATE TABLE" in str(CreateTable(table).compile(dialect=dialect))


def test_vercel_entrypoint_exposes_app(monkeypatch, tmp_path):
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{tmp_path / 'entry.db'}")
    monkeypatch.setenv("SCHEDULER_ENABLED", "false")
    monkeypatch.setenv("MEDIA_DIR", str(tmp_path / "media"))
    from app.config import get_settings

    get_settings.cache_clear()
    try:
        mod = importlib.import_module("index")
        assert mod.app.title == "Event App API"
    finally:
        get_settings.cache_clear()
