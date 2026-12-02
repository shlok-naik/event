// Browser notification flow in the mock app: permission -> service worker -> local test notification.
const { chromium } = require('playwright'); const assert = require('node:assert/strict');
const BASE = process.env.BASE || 'http://127.0.0.1:5173';
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, }); ctx.setDefaultTimeout(8000); await ctx.grantPermissions(['notifications'], { origin: BASE });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE + '/login'); await p.getByRole('button', { name: 'Fill demo login' }).click(); await p.getByRole('button', { name: 'Sign in' }).click();
  await p.getByRole('heading', { name: 'Upcoming events' }).waitFor();
  await p.getByRole('link', { name: 'Alerts' }).click(); await p.getByRole('tab', { name: /Reminders & settings/ }).click();
  await p.getByText('Browser notifications').waitFor();
  // permission is pre-granted by the test context; without VITE_VAPID_PUBLIC_KEY the card goes straight to "on"
  await p.getByRole('button', { name: 'Send a test' }).waitFor(); console.log('✓ permission granted -> card shows the test button');
  const reg = await p.evaluate(async () => { await navigator.serviceWorker.register('/sw.js'); const r = await navigator.serviceWorker.ready; return { scope: r.scope, active: !!r.active }; });
  assert.ok(reg.active); console.log('✓ service worker /sw.js is active (scope ' + reg.scope + ')');
  // (headless Chromium never displays notifications, so display logic is covered by e2e/sw.test.cjs)
  await p.screenshot({ path: '/tmp/claude-0/shots/push-settings.png' });
  assert.equal(errs.length, 0, errs.join(';')); console.log('✓ no page errors'); await b.close();
})().catch((e) => { console.log('FAIL', e.message); process.exit(1); });
