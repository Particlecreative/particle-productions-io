// Monday app sign-ins expire about daily (OAuth 2.1 — Tomer's new "Cpcreative" app, 30 Dec 2026). CP renews them a few
// minutes early, once even when two requests arrive together (Monday's refresh tokens work once — a second use signs the
// person out everywhere), and forgets a sign-in Monday refuses to renew. Pasted personal tokens are untouched.
// Real lib/mondayUser; stand-in database (with a row lock), secrets and Monday's token endpoint.
//   cd backend && node --test test/mondayOauthRenew.test.js
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-renew';
const db = require('../src/db');

const rows = { user_monday: new Map(), link_monday: new Map() };
const tableOf = (sql) => (/link_monday/.test(sql) ? 'link_monday' : 'user_monday');
function run(sql, params = []) {
  const s = String(sql);
  const t = rows[tableOf(s)];
  if (/^\s*(BEGIN|COMMIT|ROLLBACK)/.test(s) || /CREATE TABLE|ALTER TABLE/.test(s)) return { rows: [] };
  if (/^\s*SELECT/.test(s) && /WHERE user_id = \$1|WHERE monday_user_id = \$1/.test(s) && !/ORDER BY/.test(s)) return { rows: t.has(params[0]) ? [{ ...t.get(params[0]) }] : [] };
  if (/FROM user_monday WHERE monday_user_id/.test(s)) return { rows: [...rows.user_monday.entries()].filter(([, r]) => r.monday_user_id === params[0]).map(([k, r]) => ({ user_id: k, ...r })) };
  if (/^\s*UPDATE .* SET token_sealed/.test(s)) { t.set(params[0], { ...t.get(params[0]), token_sealed: params[1], refresh_sealed: params[2], expires_at: params[3] }); return { rows: [] }; }
  if (/^\s*UPDATE/.test(s)) return { rows: [] };
  if (/^\s*DELETE/.test(s)) { t.delete(params[0]); return { rows: [] }; }
  return { rows: [] };
}
db.query = async (sql, params) => run(sql, params);
// One lock for the whole stand-in database: a client holds it from BEGIN to COMMIT/ROLLBACK, like SELECT … FOR UPDATE.
let lock = Promise.resolve();
db.connect = async () => {
  let release = null;
  return {
    async query(sql, params) {
      if (/^\s*BEGIN/.test(sql)) { const prev = lock; lock = new Promise(r => { release = r; }); await prev; }
      const out = run(sql, params);
      if (/^\s*(COMMIT|ROLLBACK)/.test(sql) && release) { release(); release = null; }
      return out;
    },
    release() { if (release) { release(); release = null; } },
  };
};
const stub = (rel, exports) => { const p = require.resolve(rel); require.cache[p] = { id: p, filename: p, loaded: true, exports }; };
stub('../src/lib/studio/secrets', {
  seal: (v) => `sealed:${v}`, unseal: (v) => String(v).replace(/^sealed:/, ''),
  getSecret: async (name) => (name === 'monday_app' ? { client_id: 'cid', client_secret: 'csecret' } : null),
});
stub('../src/lib/monday', { mondayQuery: async () => ({}) });

let refreshes = [];
let answer = null;
global.fetch = async (url, init) => {
  assert.equal(String(url), 'https://auth.monday.com/oauth_ms/oauth/token');
  const body = JSON.parse(init.body);
  assert.equal(body.grant_type, 'refresh_token');
  assert.equal(body.client_id, 'cid');
  assert.equal(body.client_secret, 'csecret');
  refreshes.push(body.refresh_token);
  await new Promise(r => setTimeout(r, 20));   // Monday takes a moment — a second request arrives meanwhile
  const [status, json] = answer(body.refresh_token);
  return new Response(JSON.stringify(json), { status, headers: { 'Content-Type': 'application/json' } });
};
const MU = require('../src/lib/mondayUser');
const soon = () => new Date(Date.now() + 60 * 1000);           // inside the renew-early window
const later = () => new Date(Date.now() + 12 * 3600 * 1000);
const gone = () => new Date(Date.now() - 60 * 1000);

test.beforeEach(() => { rows.user_monday.clear(); rows.link_monday.clear(); refreshes = []; });

test('a pasted personal token goes as it is and is never renewed', async () => {
  rows.user_monday.set('u1', { token_sealed: 'sealed:personal-1', refresh_sealed: null, expires_at: null, name: 'P', monday_user_id: '9' });
  assert.equal((await MU.tokenFor('u1')).token, 'personal-1');
  assert.equal(refreshes.length, 0);
});

test('a Monday app sign-in that is still good goes as Bearer, no renewal', async () => {
  rows.user_monday.set('u1', { token_sealed: 'sealed:acc-1', refresh_sealed: 'sealed:ref-1', expires_at: later(), name: 'P', monday_user_id: '9' });
  assert.equal((await MU.tokenFor('u1')).token, 'Bearer acc-1');
  assert.equal(refreshes.length, 0);
});

test('about to expire → renewed once, even when two requests arrive together; the new refresh token is kept', async () => {
  rows.user_monday.set('u1', { token_sealed: 'sealed:acc-1', refresh_sealed: 'sealed:ref-1', expires_at: soon(), name: 'P', monday_user_id: '9' });
  answer = (rt) => (rt === 'ref-1' ? [200, { access_token: 'acc-2', refresh_token: 'ref-2', expires_in: 86400, token_type: 'Bearer' }] : [400, { error: 'invalid_grant' }]);
  const [a, b] = await Promise.all([MU.tokenFor('u1'), MU.tokenFor('u1')]);
  assert.equal(a.token, 'Bearer acc-2');
  assert.equal(b.token, 'Bearer acc-2');
  assert.deepEqual(refreshes, ['ref-1'], 'the refresh token was used once');
  const r = rows.user_monday.get('u1');
  assert.equal(r.refresh_sealed, 'sealed:ref-2');
  assert.ok(r.expires_at > new Date(Date.now() + 23 * 3600000));
});

test('the request link’s sign-ins renew the same way', async () => {
  rows.link_monday.set('41', { token_sealed: 'sealed:acc-L1', refresh_sealed: 'sealed:ref-L1', expires_at: gone(), name: 'Person A' });
  answer = () => [200, { access_token: 'acc-L2', refresh_token: 'ref-L2', expires_in: 86400 }];
  assert.equal((await MU.tokenForMonday('41')).token, 'Bearer acc-L2');
  assert.equal(rows.link_monday.get('41').refresh_sealed, 'sealed:ref-L2');
});

test('Monday refuses to renew (app removed or access revoked) → CP forgets the sign-in; CP’s own account is used', async () => {
  rows.user_monday.set('u1', { token_sealed: 'sealed:acc-1', refresh_sealed: 'sealed:ref-1', expires_at: gone(), name: 'P', monday_user_id: '9' });
  answer = () => [400, { error: 'invalid_grant', error_description: 'refresh token revoked' }];
  assert.equal(await MU.tokenFor('u1'), null);
  assert.equal(rows.user_monday.has('u1'), false, 'they connect again');
});

test('Monday down for a moment → the old token while it still works, and the sign-in is kept', async () => {
  rows.user_monday.set('u1', { token_sealed: 'sealed:acc-1', refresh_sealed: 'sealed:ref-1', expires_at: soon(), name: 'P', monday_user_id: '9' });
  answer = () => [503, { error: 'temporarily_unavailable' }];
  assert.equal((await MU.tokenFor('u1')).token, 'Bearer acc-1');
  assert.equal(rows.user_monday.get('u1').refresh_sealed, 'sealed:ref-1', 'nothing forgotten');
  rows.user_monday.set('u1', { ...rows.user_monday.get('u1'), expires_at: gone() });
  assert.equal(await MU.tokenFor('u1'), null, 'expired and Monday down → CP’s own account this time');
  assert.equal(rows.user_monday.has('u1'), true);
});
