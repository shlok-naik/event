// Local stand-in: node server.js  ->  POST http://localhost:4100/notify
import { createServer } from 'node:http';
import { handleNotify, recent } from './lib/handle.js';

const PORT = Number(process.env.PORT || 4100);
const send = (res, status, json) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(json)); };

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/health') return send(res, 200, { ok: true, push: Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY), keyConfigured: Boolean(process.env.NOTIFY_API_KEY) });
  if (url.pathname === '/received' && req.method === 'GET') {
    if (req.headers.authorization !== `Bearer ${process.env.NOTIFY_API_KEY}`) return send(res, 401, { error: 'invalid api key' });
    return send(res, 200, recent());
  }
  if (url.pathname !== '/notify' && url.pathname !== '/api/notify') return send(res, 404, { error: 'not found' });
  let raw = ''; let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > 64_000) return send(res, 413, { error: 'payload too large' }); raw += chunk; }
  let body; try { body = raw ? JSON.parse(raw) : undefined; } catch { return send(res, 400, { error: 'invalid JSON' }); }
  const r = await handleNotify({ method: req.method, headers: req.headers, body }, { env: process.env });
  send(res, r.status, r.json);
}).listen(PORT, () => {
  console.log(`notification stand-in listening on http://localhost:${PORT}/notify`);
  if (!process.env.NOTIFY_API_KEY) console.warn('! NOTIFY_API_KEY is not set – every request will be rejected (503). Copy .env.example to .env');
  if (!process.env.VAPID_PUBLIC_KEY) console.warn('  (no VAPID keys: running in dry-run mode – payloads are logged, nothing is pushed)');
});
