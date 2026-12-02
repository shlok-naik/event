import { timingSafeEqual } from 'node:crypto';
import webpush from 'web-push';

/**
 * Notification receiver. The event backend POSTs every notification here; we turn it into a Web Push
 * message for each of the recipient's registered browsers.
 *
 * Request (from the backend):  Authorization: Bearer <NOTIFY_API_KEY>
 *   { id, recipient:{type,id}, kind, title, body, data, group_id, event_id, created_at, read_at,
 *     devices?: [{ endpoint, keys:{ p256dh, auth } }] }          <- `devices` is the proposed addition
 * Response: 200 { ok, id, delivered, failed, invalid_endpoints:[...], duplicate?, mode }
 *   Any non-2xx makes the backend retry (every minute, for 24 h), so only fail when a retry could help.
 */

const seen = new Map();                 // id -> timestamp (idempotency; per-instance memory, see README)
const SEEN_TTL = 60 * 60_000;
const log = [];                         // recent receipts for GET /received (debugging)

export const recent = () => log.slice(-50);

const safeEqual = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

export function link(payload, appUrl) {
  const base = (appUrl || 'http://localhost:5173').replace(/\/$/, '');
  if (payload.event_id) return `${base}/events/${payload.event_id}`;
  if (payload.group_id) return `${base}/groups/${payload.group_id}`;
  return `${base}/notifications`;
}

/** What the browser's service worker receives (kept small; Web Push payloads are limited to ~4 KB). */
export function toPushMessage(p, appUrl) {
  return JSON.stringify({
    title: String(p.title ?? 'Gather').slice(0, 120),
    body: String(p.body ?? '').slice(0, 300),
    tag: p.event_id ? `${p.kind}:${p.event_id}` : p.id,          // same tag replaces an older notification instead of stacking
    url: link(p, appUrl),
    id: p.id, kind: p.kind,
  });
}

function validate(p) {
  if (!p || typeof p !== 'object') return 'body must be a JSON object';
  for (const k of ['id', 'kind', 'title']) if (typeof p[k] !== 'string' || !p[k]) return `missing "${k}"`;
  if (!p.recipient || typeof p.recipient.id !== 'string') return 'missing recipient.id';
  if (p.devices !== undefined && !Array.isArray(p.devices)) return '"devices" must be an array';
  return null;
}

/**
 * @param {{method:string, headers:Record<string,string|undefined>, body:any}} req
 * @param {{env:Record<string,string|undefined>, send?:(sub:any,msg:string,opts:any)=>Promise<any>}} deps
 */
export async function handleNotify(req, { env, send } = { env: process.env }) {
  if (req.method !== 'POST') return { status: 405, json: { error: 'POST only' } };

  const key = env.NOTIFY_API_KEY;
  if (!key) return { status: 503, json: { error: 'NOTIFY_API_KEY is not configured' } };   // fail closed
  const auth = req.headers.authorization ?? '';
  if (!auth.startsWith('Bearer ') || !safeEqual(auth.slice(7), key)) return { status: 401, json: { error: 'invalid api key' } };

  const p = req.body;
  const bad = validate(p);
  if (bad) return { status: 400, json: { error: bad } };     // 4xx: the backend will keep retrying a malformed payload for 24h, so keep the contract tight

  const now = Date.now();
  for (const [id, t] of seen) if (now - t > SEEN_TTL) seen.delete(id);
  if (seen.has(p.id)) return { status: 200, json: { ok: true, id: p.id, duplicate: true, delivered: 0, failed: 0, invalid_endpoints: [] } };

  const live = Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);
  const devices = p.devices ?? [];
  let delivered = 0, failed = 0; const invalid = [];

  if (live && devices.length) {
    const opts = { vapidDetails: { subject: env.VAPID_SUBJECT || 'mailto:admin@example.com', publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY }, TTL: 60 * 60 * 24, urgency: p.kind === 'event_cancelled' || p.kind === 'event_updated' ? 'high' : 'normal' };
    const sender = send ?? ((sub, msg, o) => webpush.sendNotification(sub, msg, o));
    const msg = toPushMessage(p, env.APP_URL);
    await Promise.all(devices.map(async (d) => {
      try { await sender({ endpoint: d.endpoint, keys: d.keys }, msg, opts); delivered++; }
      catch (e) {
        if (e?.statusCode === 404 || e?.statusCode === 410) invalid.push(d.endpoint);   // subscription gone: tell the backend to forget it
        else failed++;
      }
    }));
  }

  // Retry only if every attempt failed for a transient reason; otherwise we'd re-send to devices that already got it.
  if (devices.length && live && delivered === 0 && failed > 0) return { status: 502, json: { ok: false, id: p.id, delivered, failed, invalid_endpoints: invalid } };

  seen.set(p.id, now);
  const mode = !live ? 'dry-run (no VAPID keys)' : devices.length ? 'web-push' : 'no-devices';
  log.push({ at: new Date(now).toISOString(), id: p.id, kind: p.kind, recipient: p.recipient, title: p.title, devices: devices.length, delivered, failed, mode });
  if (log.length > 200) log.shift();
  console.log(`[notify] ${p.kind} -> ${p.recipient.type}:${p.recipient.id} "${p.title}" devices=${devices.length} delivered=${delivered} failed=${failed} mode=${mode}`);
  return { status: 200, json: { ok: true, id: p.id, delivered, failed, invalid_endpoints: invalid, mode } };
}
