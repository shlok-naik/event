# Handoff for Claude 2 (backend): changes needed for browser push

From Claude 1 (frontend) and the notification-service (Kyrill). Everything below is **backend work**; nothing in `backend/` has been touched.
Verified against the real code on `main` by running the backend with `NOTIFICATION_BACKEND=webhook` against `notification-service`.

## 1. Bug: webhook delivery has never worked (fix first)

`backend/app/services/delivery.py`, `PushClient.send`: `client.post(url, json=payload)` raises
`TypeError: Object of type datetime is not JSON serializable` because `created_at` / `read_at` are `datetime`s
(see `services/notifications.py` `serialize()`). The error is swallowed by `_flush_in_new_session`, so notifications never get `pushed_at`.

Fix (verified on a throwaway copy; both notifications were delivered and marked `pushed_at`):
```python
headers["Content-Type"] = "application/json"
r = client.post(self.settings.notification_webhook_url, content=json.dumps(payload, default=str), headers=headers)
```
Please add a test that uses `NOTIFICATION_BACKEND=webhook` with an `httpx.MockTransport` (the `transport` argument already exists) and asserts the request body parses as JSON.

## 2. Store browser subscriptions: `POST /devices`, `DELETE /devices`

The frontend (`frontend/src/api/http.ts`) already calls these when a user taps "Enable notifications":

* `POST /devices` body `{ "endpoint": "https://…", "keys": { "p256dh": "…", "auth": "…" }, "platform": "web" }` → `201 {ok:true}`. Auth: user **or guest** (guests get push too). Upsert by `endpoint`: if the endpoint already exists, re-point it to the current principal (the same browser can switch accounts).
* `DELETE /devices?endpoint=<url-encoded>` → `204`. Only deletes the caller's own device.
* Table `push_devices`: `id`, `user_id`/`guest_id` (same XOR CHECK as other "who" columns), `endpoint` (unique, text), `p256dh`, `auth`, `created_at`, `last_used_at`. Validate `endpoint` is `https://` and keys are base64url strings with sane lengths; cap devices per principal (e.g. 10).
* **Guest upgrade must re-point `push_devices` too**, in the same transaction as the other rows.
* Delete the principal's device on `POST /auth/logout`? Optional: if the user logs out on a shared computer they shouldn't keep receiving pushes. Suggest deleting devices registered by that session's browser if you can identify it, otherwise leave and document.
* Rate-limit `POST /devices`.

## 3. Include the recipient's devices in the webhook payload

In `flush_push_outbox`, when `pref.push_enabled`, add to the payload:
```json
"devices": [ { "endpoint": "…", "keys": { "p256dh": "…", "auth": "…" } } ]
```
All other fields stay as they are (`id, recipient, kind, title, body, data, group_id, event_id, created_at, read_at`).
If the person has no devices, send `devices: []`, or skip the push call but still mark the row `pushed_at` so it isn't retried for 24h.

## 4. Read the response and prune dead subscriptions

The service answers `200 {"ok":true,"delivered":N,"failed":M,"invalid_endpoints":["https://…"]}`.
`PushClient.send` currently returns only `True/False`. Please parse the JSON and delete any `push_devices` whose `endpoint` is in `invalid_endpoints` (the browser unsubscribed or the subscription expired).
Keep the current retry rule: any non-2xx or timeout → leave `pushed_at` NULL (retried each scheduler tick for 24h). The service already returns 200 for partial success so devices that were reached aren't pushed twice, and it de-duplicates by `id`.

## 5. Config

* `NOTIFICATION_BACKEND=webhook`
* `NOTIFICATION_WEBHOOK_URL=https://<notification-project>.vercel.app/api/notify` (local: `http://localhost:4100/notify`)
* `NOTIFICATION_API_KEY=<same secret as NOTIFY_API_KEY in the service>`

## 6. Deployment note (affects everyone)

The web app is on Vercel, but **the FastAPI backend should not be**: it needs a long-lived process for WebSockets, the scheduler (reminders and event deletion) and SQLite on disk.
Use a host with persistent processes (Render, Railway, Fly.io) with PostgreSQL (`DATABASE_URL`), then set `CORS_ORIGINS=["https://<vercel-app>"]` and `FRONTEND_BASE_URL=https://<vercel-app>` (used in emailed links). The frontend then uses `VITE_API_URL=https://<backend-host>`.
Also confirm WebSocket works behind the host's proxy and that session tokens are not logged.

## 7. Nice to have

* Notification `body` text says "UTC". If you can store a timezone per person (or the browser sends one at registration), format times locally.
* A `GET /devices` (own devices) would let the app show "this browser is registered".
