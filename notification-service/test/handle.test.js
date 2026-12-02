import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import webpush from 'web-push';
import { handleNotify, toPushMessage, link } from '../lib/handle.js';

const vapid = webpush.generateVAPIDKeys();
const env = { NOTIFY_API_KEY: 'secret-key', VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey, VAPID_SUBJECT: 'mailto:t@t.dev', APP_URL: 'https://app.example' };
const auth = { authorization: 'Bearer secret-key' };
let n = 0;
const payload = (o = {}) => ({ id: `id-${++n}`, recipient: { type: 'user', id: 'u1' }, kind: 'new_event', title: 'Hi', body: 'There', data: {}, group_id: null, event_id: 'e1', created_at: new Date().toISOString(), read_at: null, ...o });
const post = (body, headers = auth, deps = {}) => handleNotify({ method: 'POST', headers, body }, { env, ...deps });
// a browser-style subscription (P-256 public key + 16-byte auth secret), as PushManager.subscribe() would produce
const sub = (endpoint = 'https://push.example/abc') => { const e = createECDH('prime256v1'); e.generateKeys(); return { endpoint, keys: { p256dh: e.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') } }; };

test('rejects missing/wrong key, wrong method, bad payloads; fails closed without a configured key', async () => {
  assert.equal((await post(payload(), {})).status, 401);
  assert.equal((await post(payload(), { authorization: 'Bearer nope' })).status, 401);
  assert.equal((await handleNotify({ method: 'GET', headers: auth, body: {} }, { env })).status, 405);
  assert.equal((await post({ title: 'x' })).status, 400);
  assert.equal((await post(payload({ devices: 'x' }))).status, 400);
  assert.equal((await handleNotify({ method: 'POST', headers: auth, body: payload() }, { env: {} })).status, 503);
});

test('dry-run mode (no VAPID keys) accepts and logs without pushing', async () => {
  const r = await handleNotify({ method: 'POST', headers: auth, body: payload({ devices: [sub()] }) }, { env: { NOTIFY_API_KEY: 'secret-key' } });
  assert.equal(r.status, 200); assert.match(r.json.mode, /dry-run/); assert.equal(r.json.delivered, 0);
});

test('is idempotent: the same id is acknowledged but not sent twice', async () => {
  let sent = 0; const send = async () => { sent++; };
  const p = payload({ devices: [sub()] });
  assert.equal((await post(p, auth, { send })).json.delivered, 1);
  const again = await post(p, auth, { send });
  assert.equal(again.status, 200); assert.equal(again.json.duplicate, true); assert.equal(sent, 1);
});

test('sends one push per device with a compact message and deep link', async () => {
  const calls = []; const send = async (s, m, o) => { calls.push({ s, m: JSON.parse(m), o }); };
  const r = await post(payload({ kind: 'event_cancelled', title: 'Cancelled: BBQ', devices: [sub('https://push.example/1'), sub('https://push.example/2')] }), auth, { send });
  assert.equal(r.json.delivered, 2);
  assert.equal(calls[0].m.url, 'https://app.example/events/e1'); assert.equal(calls[0].m.title, 'Cancelled: BBQ');
  assert.equal(calls[0].o.urgency, 'high'); assert.equal(calls[0].o.vapidDetails.publicKey, vapid.publicKey);
});

test('reports expired subscriptions (404/410) so the backend can prune them; other failures retry only if nothing was delivered', async () => {
  const gone = Object.assign(new Error('gone'), { statusCode: 410 });
  const r = await post(payload({ devices: [sub('https://push.example/dead'), sub('https://push.example/ok')] }), auth, { send: async (s) => { if (s.endpoint.endsWith('dead')) throw gone; } });
  assert.equal(r.status, 200); assert.deepEqual(r.json.invalid_endpoints, ['https://push.example/dead']); assert.equal(r.json.delivered, 1);
  const flaky = Object.assign(new Error('boom'), { statusCode: 503 });
  assert.equal((await post(payload({ devices: [sub()] }), auth, { send: async () => { throw flaky; } })).status, 502);          // nothing delivered -> backend retries
  const mixed = await post(payload({ devices: [sub('a://1'), sub('a://2')] }), auth, { send: async (s) => { if (s.endpoint === 'a://2') throw flaky; } });
  assert.equal(mixed.status, 200);                                                                                              // partial success -> don't re-send to the device that got it
});

test('real Web Push encryption + VAPID signing works against a browser-style subscription', async () => {
  const s = sub('https://push.example/real');
  const d = webpush.generateRequestDetails(s, toPushMessage(payload({ title: 'Real' }), env.APP_URL), { vapidDetails: { subject: 'mailto:t@t.dev', publicKey: vapid.publicKey, privateKey: vapid.privateKey } });
  assert.equal(d.method, 'POST'); assert.equal(d.endpoint, s.endpoint);
  assert.match(d.headers.Authorization, /^vapid t=/); assert.equal(d.headers['Content-Encoding'], 'aes128gcm'); assert.ok(d.body.length > 50);
});

test('link(): event > group > fallback', () => {
  assert.equal(link({ event_id: 'e' }, 'https://a/'), 'https://a/events/e');
  assert.equal(link({ group_id: 'g' }, 'https://a'), 'https://a/groups/g');
  assert.equal(link({}, 'https://a'), 'https://a/notifications');
});
