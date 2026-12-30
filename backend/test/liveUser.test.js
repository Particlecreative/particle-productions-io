/** A sign-in counts only while the account does: switched off → out on the next click, another role → that role's rights. */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only';
const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const live = require('../src/lib/liveUser');
const { verifyJWT, requireEditor } = require('../src/middleware/auth');

const token = (o) => jwt.sign({ id: 'u1', role: 'Admin', super_admin: false, ...o }, process.env.JWT_SECRET);
const call = (tok, { method = 'GET', url = '/api/productions' } = {}) => new Promise((done) => {
  const req = { headers: { authorization: `Bearer ${tok}` }, method, originalUrl: url, path: url, baseUrl: '', query: {}, body: {} };
  const res = { on() {}, status(c) { this.c = c; return this; }, json(b) { done({ status: this.c, body: b, req }); } };
  verifyJWT(req, res, () => done({ status: 200, req, res }));
});

test('a switched-off, deleted or missing account is signed out; a working one goes on', async () => {
  for (const [row, status] of [[{ role: 'Admin', active: true }, 200], [{ role: 'Admin', active: false }, 401], [{ role: 'Admin', active: true, deleted_at: new Date() }, 401], [null, 401]]) {
    live.setLookup(async () => row);
    const r = await call(token());
    assert.equal(r.status, status, JSON.stringify(row));
    if (status === 401) assert.equal(r.body.code, 'signed_out');
  }
});

test('switched off while signed in: out on the next click, not when the sign-in ends', async () => {
  let row = { role: 'Admin', active: true }; let asked = 0;
  live.setLookup(async () => { asked += 1; return row; });
  assert.equal((await call(token())).status, 200);
  assert.equal((await call(token())).status, 200);
  assert.equal(asked, 1, 'the answer is kept for a few seconds');
  row = { role: 'Admin', active: false }; live.forget('u1');            // what routes/users.js does after a change
  assert.equal((await call(token())).status, 401);
});

test('today’s role counts, not the one in the sign-in', async () => {
  live.setLookup(async () => ({ role: 'Creative', active: true, super_admin: false }));
  const r = await call(token({ super_admin: true }), { url: '/api/budgets' });
  assert.equal(r.status, 403); assert.equal(r.body.code, 'creative_only');
  live.setLookup(async () => ({ role: 'Admin', active: true, super_admin: false }));
  const a = await call(token({ role: 'Growth', super_admin: true }), { url: '/api/budgets' });
  assert.equal(a.status, 200); assert.equal(a.req.user.role, 'Admin'); assert.equal(a.req.user.super_admin, false);
});

test('a change during a look-up isn’t kept', async () => {
  let release; live.setLookup(() => new Promise((r) => { release = r; }));
  const first = call(token()); live.forget('u1'); release({ role: 'Admin', active: true }); await first;
  let asked = 0; const p = live.get('u1'); asked += typeof p?.then === 'function' ? 1 : 0; release({ role: 'Admin', active: false }); await p;
  assert.equal(asked, 1, 'asks again');
});

test('database trouble: try again, never a silent yes; a token that isn’t a sign-in is refused', async () => {
  live.setLookup(async () => { throw new Error('down'); });
  const log = console.error; console.error = () => {};
  assert.equal((await call(token())).status, 503); console.error = log;
  live.setLookup(async () => ({ role: 'Admin', active: true }));
  assert.equal((await call(jwt.sign({ uid: 'u1', purpose: 'frameio' }, process.env.JWT_SECRET))).status, 401);
});

test('the company’s Monday key and Gmail are for Editors and Admins', () => {
  for (const f of ['monday', 'gmail']) {
    const r = require(`../src/routes/${f}`);
    const layer = r.stack.find((l) => l.route);
    assert.ok(layer.route.stack.some((h) => h.handle === requireEditor), f);
  }
  const may = (role) => { let ok = false; requireEditor({ user: { role } }, { status() { return this; }, json() {} }, () => { ok = true; }); return ok; };
  assert.deepEqual(['Viewer', 'Accounting', 'Studio', 'Growth', 'Creative', 'Brand', 'Editor', 'Admin'].filter(may), ['Editor', 'Admin']);
});
