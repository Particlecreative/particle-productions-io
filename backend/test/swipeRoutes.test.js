// SWIPE 🃏 — the real /api/swipe router end to end (30 Nov 2026: the access middleware once failed every request with
// "next is not a function"; the screens' fixture never runs the API, so this test does). Fake database, signed tokens.
//   cd backend && node --test test/swipeRoutes.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/lib/liveUser').setLookup(() => ({ active: true }));   // everyone here has a working account

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-swipe';
const jwt = require('jsonwebtoken');
const express = require('express');
const db = require('../src/db');

const settings = { config: {} };
db.query = async (sql) => {
  const s = String(sql);
  if (/FROM swipe_settings/.test(s)) return { rows: [{ config: settings.config, updated_at: null, updated_by: null }] };
  if (/UPDATE swipe_settings SET config = \$1/.test(s)) return { rows: [], rowCount: 1 };
  if (/FROM swipe_crawls/.test(s)) return { rows: [] };
  if (/FROM swipe_files/.test(s)) return { rows: [{ file_key: 'P', name: 'MEDIA-Products-2026', role: 'products', lane: 'Particle', year: 2026 }] };
  if (/FROM swipe_jobs/.test(s)) return { rows: [] };
  if (/FROM swipe_runs/.test(s)) return { rows: [{ n: 0, active: 0 }] };
  if (/FROM swipe_switch_log/.test(s)) return { rows: [] };
  if (/higgsfield_tokens/.test(s)) return { rows: [{ ok: false }] };
  return { rows: [], rowCount: 0 };
};
require('../src/lib/swipe/figma').status = async () => ({ connected: true, account: 'captain' });

let base; let server;
test.before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/swipe', require('../src/routes/swipe'));
  await new Promise(r => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}/api/swipe`;
});
test.after(() => server.close());

const token = (role) => jwt.sign({ id: 'u1', name: 'Test', role }, process.env.JWT_SECRET);
const call = (path, { role, method = 'GET', body } = {}) => fetch(base + path, {
  method, headers: { 'Content-Type': 'application/json', ...(role ? { Authorization: `Bearer ${token(role)}` } : {}) }, body: body ? JSON.stringify(body) : undefined,
}).then(async r => ({ status: r.status, body: await r.json().catch(() => null) }));

test('an Admin gets through the access check to the overview and the backpanel', async () => {
  const o = await call('/overview', { role: 'Admin' });
  assert.equal(o.status, 200, JSON.stringify(o.body));
  assert.equal(o.body.mode, 'rehearsal'); assert.equal(o.body.admin, true);
  const st = await call('/settings', { role: 'Admin' });
  assert.equal(st.status, 200); assert.equal(st.body.settings.mode, 'rehearsal');
});

test('the pilot is Admin-only; no token is refused; On Air needs ON AIR', async (t) => {
  assert.equal((await call('/overview', { role: 'Editor' })).status, 403);
  assert.equal((await call('/overview')).status, 401);
  // put away on 31 Dec 2026: closed for now, and it still asks for the words once it's taken off the list
  const { PARTS } = require('../src/lib/archived');
  assert.equal((await call('/mode', { role: 'Admin', method: 'POST', body: { to: 'on_air', confirm: 'ON AIR' } })).status, 410);
  PARTS.delete('swipe-on-air'); t.after(() => PARTS.add('swipe-on-air'));
  const m = await call('/mode', { role: 'Admin', method: 'POST', body: { to: 'on_air' } });
  assert.equal(m.status, 400); assert.match(m.body.error, /ON AIR/);
  // editors reach it once access is opened to them — but never the backpanel
  settings.config = { access: 'editor' };
  assert.equal((await call('/overview', { role: 'Editor' })).status, 200);
  assert.equal((await call('/settings', { role: 'Editor' })).status, 403);
  settings.config = {};
});
