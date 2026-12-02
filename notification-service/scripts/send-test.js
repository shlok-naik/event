// Posts a sample notification exactly like the backend would. Usage: npm run send-test [url]
// Optional: DEVICE='{"endpoint":"…","keys":{"p256dh":"…","auth":"…"}}' to push to a real browser subscription.
const url = process.argv[2] || `http://localhost:${process.env.PORT || 4100}/notify`;
const payload = {
  id: crypto.randomUUID(),
  recipient: { type: 'user', id: 'demo-user' },
  kind: 'event_reminder', title: 'Coming up: Bouldering night', body: 'Starts Tue 01 Dec, 18:00 UTC',
  data: { event_id: 'demo-event' }, group_id: null, event_id: 'demo-event', created_at: new Date().toISOString(), read_at: null,
  ...(process.env.DEVICE ? { devices: [JSON.parse(process.env.DEVICE)] } : {}),
};
const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.NOTIFY_API_KEY}` }, body: JSON.stringify(payload) });
console.log(r.status, await r.text());
