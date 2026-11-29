import sqlite3

from sqlalchemy import inspect

from app.db import Database


def test_share_link_and_join_as_guest(client, api):
    owner = api.register("Owner")
    gid = api.group(owner, name="Runners")
    r = client.get(f"/groups/{gid}/invite-link", headers=api.h(owner))
    assert r.status_code == 200
    code = r.json()["code"]
    assert client.get(f"/groups/{gid}/invite-link", headers=api.h(owner)).json()["code"] == code  # stable

    preview = client.get(f"/invite-links/{code}").json()
    assert preview == {"group_name": "Runners", "image_url": None, "member_count": 1, "already_member": False}

    # A name is required to join as a guest
    assert client.post("/invite-links/join", json={"code": code}).json()["error"]["code"] == "name_required"
    r = client.post("/invite-links/join", json={"code": code, "display_name": "Lin"})
    assert r.status_code == 200
    guest = r.json()["session"]["token"]
    me = client.get("/auth/me", headers=api.h(guest)).json()
    assert me["type"] == "guest" and me["email"] is None and me["display_name"] == "Lin"
    assert [g["id"] for g in client.get("/groups", headers=api.h(guest)).json()] == [gid]
    assert client.post(f"/groups/{gid}/messages", json={"body": "hi!"}, headers=api.h(guest)).status_code == 201
    # Guests can't hand out the link
    assert client.get(f"/groups/{gid}/invite-link", headers=api.h(guest)).status_code == 403
    msgs = client.get(f"/groups/{gid}/messages", headers=api.h(owner)).json()["messages"]
    assert any(m["body"] == "Lin joined the group" for m in msgs)


def test_signed_in_user_joins_with_link(client, api):
    owner = api.register("Owner")
    gid = api.group(owner)
    code = client.get(f"/groups/{gid}/invite-link", headers=api.h(owner)).json()["code"]
    bob = api.register("Bob")
    r = client.post("/invite-links/join", json={"code": code}, headers=api.h(bob))
    assert r.status_code == 200 and r.json()["session"] is None
    assert client.get(f"/invite-links/{code}", headers=api.h(bob)).json()["already_member"] is True
    # Joining twice is harmless
    assert client.post("/invite-links/join", json={"code": code}, headers=api.h(bob)).status_code == 200
    assert client.get(f"/groups/{gid}", headers=api.h(bob)).json()["member_count"] == 2


def test_reset_link_invalidates_old_one(client, api):
    owner = api.register("Owner")
    gid = api.group(owner)
    old = client.get(f"/groups/{gid}/invite-link", headers=api.h(owner)).json()["code"]
    member = api.register("Mem")
    client.post("/invite-links/join", json={"code": old}, headers=api.h(member))
    assert client.post(f"/groups/{gid}/invite-link/reset", headers=api.h(member)).status_code == 403  # admins only
    new = client.post(f"/groups/{gid}/invite-link/reset", headers=api.h(owner)).json()["code"]
    assert new != old
    assert client.get(f"/invite-links/{old}").status_code == 404
    assert client.post("/invite-links/join", json={"code": old, "display_name": "X"}).json()["error"]["code"] == "invalid_link"
    assert client.get(f"/invite-links/{new}").status_code == 200
    assert client.get("/invite-links/not-a-real-code").status_code == 404


def test_link_guest_upgrades_with_email(client, api):
    owner = api.register("Owner")
    gid = api.group(owner)
    code = client.get(f"/groups/{gid}/invite-link", headers=api.h(owner)).json()["code"]
    guest = client.post("/invite-links/join", json={"code": code, "display_name": "Lin"}).json()["session"]["token"]
    eid = api.event(owner, [gid])
    client.post(f"/events/{eid}/rsvp", headers=api.h(guest))

    r = client.post("/auth/guest/upgrade", json={"password": "password123"}, headers=api.h(guest))
    assert r.json()["error"]["code"] == "email_required"
    api.register("Taken", email="taken@example.com")
    r = client.post("/auth/guest/upgrade", json={"password": "password123", "email": "taken@example.com"}, headers=api.h(guest))
    assert r.json()["error"]["code"] == "email_taken"

    r = client.post("/auth/guest/upgrade", json={"password": "password123", "email": "Lin@Example.com"}, headers=api.h(guest))
    assert r.status_code == 200
    user = r.json()["token"]
    assert client.get("/auth/me", headers=api.h(user)).json()["email"] == "lin@example.com"
    assert client.get(f"/events/{eid}/rsvp", headers=api.h(user)).json()["participating"] is True
    assert client.post("/auth/login", json={"email": "lin@example.com", "password": "password123"}).status_code == 200


def test_link_guests_get_no_email_notifications(client, api):
    from app.services.runtime import rt

    owner = api.register("Owner")
    gid = api.group(owner)
    code = client.get(f"/groups/{gid}/invite-link", headers=api.h(owner)).json()["code"]
    guest = client.post("/invite-links/join", json={"code": code, "display_name": "Lin"}).json()["session"]["token"]
    client.patch("/notifications/preferences", json={"email_enabled": True}, headers=api.h(guest))
    api.event(owner, [gid])  # must not crash trying to email a guest without an address
    assert [n["kind"] for n in client.get("/notifications", headers=api.h(guest)).json()] == ["new_event"]
    assert not any(m.to is None for m in rt().email.outbox)


def test_migration_updates_old_database(tmp_path):
    """A database created before invite links (guests.email NOT NULL, no groups.invite_code) is upgraded in place."""
    path = tmp_path / "old.db"
    con = sqlite3.connect(path)
    con.executescript(
        """
        CREATE TABLE users (id VARCHAR(36) NOT NULL PRIMARY KEY, email VARCHAR(320) NOT NULL, display_name VARCHAR(80) NOT NULL,
            password_hash VARCHAR(255) NOT NULL, created_at DATETIME NOT NULL);
        CREATE TABLE guests (
            id VARCHAR(36) NOT NULL,
            email VARCHAR(320) NOT NULL,
            display_name VARCHAR(80) NOT NULL,
            created_at DATETIME NOT NULL,
            upgraded_to_user_id VARCHAR(36),
            upgraded_at DATETIME,
            PRIMARY KEY (id),
            FOREIGN KEY(upgraded_to_user_id) REFERENCES users (id) ON DELETE SET NULL
        );
        CREATE UNIQUE INDEX ix_guests_email ON guests (email);
        INSERT INTO guests VALUES ('g1', 'old@example.com', 'Old Guest', '2026-01-01 00:00:00', NULL, NULL);
        CREATE TABLE groups (id VARCHAR(36) NOT NULL PRIMARY KEY, name VARCHAR(100) NOT NULL, description VARCHAR(1000),
            image_url VARCHAR(1000), location_name VARCHAR(255), latitude FLOAT, longitude FLOAT, place_id VARCHAR(255),
            created_by_user_id VARCHAR(36), created_at DATETIME NOT NULL, updated_at DATETIME NOT NULL);
        """
    )
    con.commit()
    con.close()

    db = Database(f"sqlite:///{path}")
    db.create_all()
    insp = inspect(db.engine)
    assert "invite_code" in {c["name"] for c in insp.get_columns("groups")}
    assert next(c for c in insp.get_columns("guests") if c["name"] == "email")["nullable"] is True
    with db.engine.connect() as c:
        assert c.exec_driver_sql("SELECT email FROM guests WHERE id='g1'").scalar() == "old@example.com"
        c.exec_driver_sql("INSERT INTO guests (id, email, display_name, created_at) VALUES ('g2', NULL, 'Link Guest', '2026-01-01')")
    db.create_all()  # running again is a no-op
    db.engine.dispose()
