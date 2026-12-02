# Notification service (Web Push)

The event backend decides **what** to notify and **who** gets it. This small service only **delivers** it:
the backend POSTs each notification here and we send a Web Push message to the recipient's browsers.
Web Push is the browser's built-in standard (VAPID keys, no third-party account, free), so it works for the Vercel-hosted web app.

```
FastAPI backend ──POST /api/notify (Bearer key)──►  this service ──Web Push──► browser service worker ──► OS notification
   (decides, applies preferences,                    (validates, dedupes,                                 (tap → opens /events/<id>)
    schedules reminders, retries)                     encrypts + signs, prunes dead devices)
```

## The webhook URL

| Where it runs | `NOTIFICATION_WEBHOOK_URL` for the backend |
|---|---|
| your laptop (`npm start`) | `http://localhost:4100/notify` |
| Vercel (this folder as its own project) | `https://<your-notification-project>.vercel.app/api/notify` |

Set the backend's `NOTIFICATION_BACKEND=webhook` and `NOTIFICATION_API_KEY=<same value as NOTIFY_API_KEY here>`.

## Run the stand-in locally (2 minutes)

```bash
cd notification-service
npm install
cp .env.example .env            # set NOTIFY_API_KEY to any long random string
npm start                       # dry-run mode: validates + logs every payload, pushes nothing
npm run send-test               # in another terminal: sends a sample notification
```
`GET /health` shows whether the key and VAPID keys are configured. `GET /received` (Bearer key) shows the last notifications received.

## Turn on real browser push

1. `npm run vapid` → prints a public/private key pair. Put `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` in this service's env, and `VITE_VAPID_PUBLIC_KEY` (public only) in `frontend/.env`.
2. Set `APP_URL` (the web app's public URL) so notification taps open the right page.
3. The backend must send each recipient's saved browser subscriptions in the payload (`devices`); see "Backend contract for push" below. Until then the service runs happily but has no one to push to.
4. In the app: Alerts → Reminders & settings → **Enable notifications**.

You can test push without the backend: enable notifications in the app, copy the subscription (`(await (await navigator.serviceWorker.getRegistration('/sw.js')).pushManager.getSubscription()).toJSON()` in the browser console), then `DEVICE='<that json>' npm run send-test`.

## Deploy on Vercel

1. New Vercel project from this repo with **Root Directory = `notification-service`** (no build step needed).
2. Environment variables: `NOTIFY_API_KEY`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (`mailto:you@…`), `APP_URL`.
3. Deploy, then check `https://<project>.vercel.app/api/health`.
4. Give the backend `https://<project>.vercel.app/api/notify` as its webhook URL.

## Contract

Request (from the backend): `POST` JSON + `Authorization: Bearer <NOTIFY_API_KEY>`
```json
{ "id": "uuid", "recipient": {"type": "user|guest", "id": "uuid"}, "kind": "event_reminder",
  "title": "…", "body": "…", "data": {}, "group_id": null, "event_id": "uuid",
  "created_at": "2026-12-01T18:00:00Z", "read_at": null,
  "devices": [{ "endpoint": "https://fcm.googleapis.com/…", "keys": { "p256dh": "…", "auth": "…" } }] }
```
Response `200 { ok, id, delivered, failed, invalid_endpoints: [...], mode }`.

| Situation | Status | Backend behaviour |
|---|---|---|
| accepted (even with 0 devices / dry run) | 200 | marked delivered |
| same `id` seen again | 200 `duplicate:true` | nothing re-sent |
| bad/missing key | 401 | retries (fix the key!) |
| malformed payload | 400 | retries for 24 h, so keep the backend payload valid |
| key not configured | 503 | retries |
| every push attempt failed transiently | 502 | retries |
| some devices got it, some failed | 200 | not retried (avoids duplicate pushes) |
| a subscription is gone (push service says 404/410) | 200 with `invalid_endpoints` | backend should delete those devices |

## Backend contract for push

What the backend has to provide (the app already calls these):

* `POST /devices` `{endpoint, keys:{p256dh, auth}, platform:"web"}` (users **and** guests; upsert by `endpoint`) and `DELETE /devices?endpoint=…`, backed by a `push_devices` table. A guest upgrading to a user must keep their devices.
* In the webhook payload, include the recipient's `devices` (when push is enabled for them), as shown above.
* Read the response and delete every endpoint listed in `invalid_endpoints`. Keep the retry rule: any non-2xx or timeout leaves the notification undelivered so it is retried.
* Webhook requests must be sent as JSON text: `datetime` values such as `created_at` must be serialised (e.g. `content=json.dumps(payload, default=str)` with `Content-Type: application/json`), otherwise the request fails before it is sent.
* Config: `NOTIFICATION_BACKEND=webhook`, `NOTIFICATION_WEBHOOK_URL=<url above>`, `NOTIFICATION_API_KEY=<NOTIFY_API_KEY>`.
* Hosting: the FastAPI backend needs a long-lived process (WebSockets, scheduler), so run it on Render/Railway/Fly rather than Vercel.

## Limits and honest notes

* **Duplicate protection is per instance memory.** On Vercel (serverless) two instances could both see a retried `id`. Rare (retries come a minute apart); for a hard guarantee add a shared store (e.g. Upstash Redis) in `lib/handle.js`.
* **iPhone/iPad:** Safari only allows web push for apps added to the Home Screen (iOS 16.4+). The app tells users this. Android Chrome, desktop Chrome/Edge/Firefox work in the browser.
* Tested: auth, validation, dedupe, partial failures, pruning, and real Web Push encryption/VAPID signing against a generated subscription (`npm test`); plus the full backend → service hop with the real FastAPI backend. **Not tested:** delivery to a real browser through Google/Mozilla/Apple push servers (needs a deployed HTTPS site and a real device).
* Why not OneSignal / Firebase? They'd also work and add dashboards and analytics, but need accounts and SDKs. Plain Web Push has no vendor and fits "simple".
