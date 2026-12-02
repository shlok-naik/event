// Unit test for public/sw.js: load it in a fake service-worker scope and fire push / click events.
const vm = require('node:vm'); const fs = require('node:fs'); const assert = require('node:assert/strict');
const handlers = {}; const shown = []; const opened = []; const focused = [];
const self_ = {
  addEventListener: (t, f) => { handlers[t] = f; }, skipWaiting() {}, location: { origin: 'https://app.example' },
  registration: { showNotification: (title, o) => { shown.push({ title, ...o }); return Promise.resolve(); } },
  clients: { claim: () => Promise.resolve(), matchAll: async () => (self_.__clients), openWindow: async (u) => { opened.push(u); } }, __clients: [],
};
vm.runInNewContext(fs.readFileSync(__dirname + '/../public/sw.js', 'utf8'), { self: self_, URL, console });
const run = async (type, ev) => { let p; handlers[type]({ ...ev, waitUntil: (x) => { p = x; } }); await p; };
(async () => {
  await run('push', { data: { json: () => ({ title: 'Coming up: BBQ', body: 'Starts in 24h', tag: 'event_reminder:e1', url: 'https://app.example/events/e1', id: 'n1' }) } });
  assert.equal(shown[0].title, 'Coming up: BBQ'); assert.equal(shown[0].tag, 'event_reminder:e1'); assert.equal(shown[0].data.url, 'https://app.example/events/e1'); console.log('✓ push -> notification with title/body/tag/deep link');
  await run('push', { data: { json: () => { throw new Error('bad'); }, text: () => 'plain text' } });
  assert.equal(shown[1].title, 'Gather'); assert.equal(shown[1].body, 'plain text'); console.log('✓ non-JSON push payload still shows something');
  await run('push', {}); assert.equal(shown[2].title, 'Gather'); console.log('✓ empty push does not crash');
  let closed = false; await run('notificationclick', { notification: { close: () => { closed = true; }, data: { url: '/events/e1' } } });
  assert.ok(closed); assert.deepEqual(opened, ['https://app.example/events/e1']); console.log('✓ click with no open window opens the deep link');
  let nav = null; self_.__clients = [{ url: 'https://app.example/', focus: async () => { focused.push(1); }, navigate: async (u) => { nav = u; } }];
  await run('notificationclick', { notification: { close() {}, data: { url: '/groups/g1' } } });
  assert.equal(focused.length, 1); assert.equal(nav, 'https://app.example/groups/g1'); console.log('✓ click with an open tab focuses it and navigates');
  opened.length = 0; await run('notificationclick', { notification: { close() {}, data: { url: 'https://evil.example/x' } } });
  assert.equal(nav, 'https://app.example/'); console.log('✓ foreign URLs in a payload are ignored (opens the app home instead)');
})().catch((e) => { console.log('FAIL', e.message); process.exit(1); });
