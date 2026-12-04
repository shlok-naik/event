import json

import httpx
from sqlalchemy import select

from app.models import Notification, PushDevice
from app.services.delivery import PushClient
from app.services.runtime import rt

P256DH = "B" + "A" * 86  # 65-byte key, base64url
AUTH = "c2VjcmV0c2VjcmV0c2VjcmV0"[:22]


def sub(n=1, **extra):
    return {"endpoint": f"https://push.example.com/send/{n}", "keys": {"p256dh": P256DH, "auth": AUTH}, "platform": "web", **extra}


def use_webhook(settings, handler):
    """Swap the runtime's push client for a webhook client backed by ``handler``."""
    webhook = settings.model_copy(
        update={"notification_backend": "webhook", "notification_webhook_url": "https://notify.test/api/notify"}
    )
    rt().push = PushClient(webhook, transport=httpx.MockTransport(handler))


def member_with_group(api):
    owner = api.register("Olga")
    member = api.register("Max")
    gid = api.group(owner)
    api.invite_user(owner, gid, member)
    return owner, member, gid


# --------------------------------------------------------------------------- webhook delivery


def test_webhook_sends_json_with_devices_and_marks_pushed(client, api, db, settings):
    owner, member, gid = member_with_group(api)
    assert client.post("/devices", json=sub(), headers=api.h(member)).status_code == 201
    bodies = []

    def handler(request: httpx.Request):
        bodies.append(json.loads(request.content))  # must be valid JSON (datetimes serialised)
        assert request.headers["content-type"] == "application/json"
        return httpx.Response(200, json={"ok": True, "delivered": 1, "failed": 0, "invalid_endpoints": []})

    use_webhook(settings, handler)
    event_id = api.event(owner, [gid])

    assert len(bodies) == 1  # owner has no devices: no request for them
    body = bodies[0]
    assert body["event_id"] == event_id
    assert body["recipient"]["type"] == "user"
    assert isinstance(body["created_at"], str)
    assert body["devices"] == [{"endpoint": sub()["endpoint"], "keys": {"p256dh": P256DH, "auth": AUTH}}]
    rows = db.scalars(select(Notification).where(Notification.event_id == event_id)).all()
    assert rows and all(n.pushed_at is not None for n in rows)


def test_webhook_prunes_invalid_endpoints(client, api, db, settings):
    owner, member, gid = member_with_group(api)
    client.post("/devices", json=sub(1), headers=api.h(member))
    client.post("/devices", json=sub(2), headers=api.h(member))

    def handler(request):
        return httpx.Response(200, json={"ok": True, "delivered": 1, "failed": 1, "invalid_endpoints": [sub(1)["endpoint"]]})

    use_webhook(settings, handler)
    api.event(owner, [gid])
    db.expire_all()
    assert [d.endpoint for d in db.scalars(select(PushDevice))] == [sub(2)["endpoint"]]


def test_webhook_failure_leaves_notification_for_retry(client, api, db, settings):
    owner, member, gid = member_with_group(api)
    client.post("/devices", json=sub(), headers=api.h(member))
    use_webhook(settings, lambda request: httpx.Response(502, json={"ok": False}))
    event_id = api.event(owner, [gid])
    db.expire_all()
    pending = db.scalars(select(Notification).where(Notification.event_id == event_id, Notification.user_id.is_not(None))).all()
    assert any(n.pushed_at is None for n in pending)


# --------------------------------------------------------------------------- /devices


def test_register_list_and_delete_device(client, api):
    token = api.register()
    assert client.post("/devices", json=sub(), headers=api.h(token)).json() == {"ok": True}
    # PushSubscription.toJSON() shape is accepted, and re-registering is an upsert
    assert client.post("/devices", json=sub(expirationTime=None), headers=api.h(token)).status_code == 201
    listed = client.get("/devices", headers=api.h(token)).json()
    assert len(listed) == 1 and listed[0]["current"] is True
    endpoint = sub()["endpoint"]
    assert client.delete("/devices", params={"endpoint": endpoint}, headers=api.h(token)).status_code == 204
    assert client.get("/devices", headers=api.h(token)).json() == []


def test_device_validation(client, api):
    token = api.register()
    bad = [
        {**sub(), "endpoint": "http://push.example.com/x"},
        {**sub(), "endpoint": "javascript:alert(1)"},
        {**sub(), "keys": {"p256dh": "short", "auth": AUTH}},
        {**sub(), "keys": {"p256dh": P256DH, "auth": "not base64!*&^%$#@!x"}},
        {**sub(), "platform": "ios"},
    ]
    for body in bad:
        assert client.post("/devices", json=body, headers=api.h(token)).status_code == 422, body
    assert client.post("/devices", json=sub()).status_code == 401


def test_same_browser_switching_accounts_repoints_device(client, api, db):
    alice, bob = api.register("Alice"), api.register("Bob")
    client.post("/devices", json=sub(), headers=api.h(alice))
    client.post("/devices", json=sub(), headers=api.h(bob))
    assert client.get("/devices", headers=api.h(alice)).json() == []
    assert len(client.get("/devices", headers=api.h(bob)).json()) == 1
    # Alice can't delete Bob's subscription
    client.delete("/devices", params={"endpoint": sub()["endpoint"]}, headers=api.h(alice))
    assert len(client.get("/devices", headers=api.h(bob)).json()) == 1


def test_device_cap_per_person(client, api):
    token = api.register()
    for n in range(10):
        assert client.post("/devices", json=sub(n), headers=api.h(token)).status_code == 201
    r = client.post("/devices", json=sub(99), headers=api.h(token))
    assert r.status_code == 409 and r.json()["error"]["code"] == "too_many_devices"
    assert client.post("/devices", json=sub(3), headers=api.h(token)).status_code == 201  # existing one still updates


def test_guest_devices_follow_upgrade_and_logout_removes_them(client, api, db):
    owner = api.register("Olga")
    gid = api.group(owner)
    guest = api.invite_guest(owner, gid, "gus@example.com")
    assert client.post("/devices", json=sub(), headers=api.h(guest)).status_code == 201

    r = client.post("/auth/guest/upgrade", json={"password": "password123"}, headers=api.h(guest))
    assert r.status_code == 200, r.text
    user = r.json()["token"]
    listed = client.get("/devices", headers=api.h(user)).json()
    assert len(listed) == 1 and listed[0]["current"] is True

    assert client.post("/auth/logout", headers=api.h(user)).status_code == 200
    db.expire_all()
    assert db.scalars(select(PushDevice)).all() == []
