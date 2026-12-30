// "Connect with Monday" on the public request link (Tomer, 28 Dec 2026: "make them connect their Monday account and
// authorise like an app"). Real lib/mondayUser + the real /api/me callback; stand-in database, secrets, Monday and
// Monday's OAuth token endpoint.
//   cd backend && node --test test/mondayLinkConnect.test.js
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-link';
process.env.APP_URL = 'https://cp.example';
const express = require('express');
const db = require('../src/db');

const linkRows = new Map();
db.query = async (sql, params = []) => {
  const s = String(sql);
  if (/INSERT INTO link_monday/.test(s)) { linkRows.set(params[0], { token_sealed: params[1], name: params[2], refresh_sealed: params[5], expires_at: params[6] }); return { rows: [] }; }
  if (/FROM link_monday/.test(s)) return { rows: linkRows.has(params[0]) ? [linkRows.get(params[0])] : [] };
  if (/DELETE FROM link_monday/.test(s)) { linkRows.delete(params[0]); return { rows: [] }; }
  if (/FROM user_monday WHERE monday_user_id/.test(s)) return { rows: [] };
  return { rows: [], rowCount: 0 };
};
const stub = (rel, exports) => { const p = require.resolve(rel); require.cache[p] = { id: p, filename: p, loaded: true, exports }; };
stub('../src/lib/studio/secrets', {
  seal: (v) => `sealed:${v}`, unseal: (v) => String(v).replace(/^sealed:/, ''),
  getSecret: async (name) => (name === 'monday_app' ? { client_id: 'cid', client_secret: 'csecret' } : null),
});
stub('../src/lib/monday', {
  mondayQuery: async (_q, _v, opts = {}) => ({ me: opts.token
    ? { id: '41', name: 'Person A', email: 'a@example.com', account: { id: '7', slug: 'particle-for-men', name: 'Particle For Men' } }
    : { account: { id: '7', slug: 'particle-for-men', name: 'Particle For Men' } } }),
});
stub('../src/lib/activity', { record: () => {}, watch: () => {} });
stub('../src/lib/invites', { milestone: () => {} });
const realFetch = global.fetch;
let challenge = null;   // the PKCE challenge the authorize URL carried (OAuth 2.1, 30 Dec 2026)
global.fetch = async (url, init) => {
  if (String(url) === 'https://auth.monday.com/oauth_ms/oauth/token') {
    const body = JSON.parse(init.body);
    assert.equal(body.redirect_uri, 'https://cp.example/api/me/monday/callback');
    assert.equal(body.grant_type, 'authorization_code');
    assert.equal(body.client_secret, 'csecret');
    assert.equal(require('crypto').createHash('sha256').update(body.code_verifier).digest('base64url'), challenge, 'the verifier matches the challenge');
    return new Response(JSON.stringify({ access_token: 'oauth-token-A', refresh_token: 'refresh-A1', expires_in: 86400 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  return realFetch(url, init);
};
const MU = require('../src/lib/mondayUser');
const LINK = 'AbCdEfGhIjKlMnOpQrStUvWx';

let base; let server;
test.before(async () => {
  const app = express();
  app.use('/api/me', require('../src/routes/me'));
  await new Promise(r => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

test('Monday sign-in from the request link comes back to the link, connected', async () => {
  assert.equal(await MU.oauthReady(), true);
  const url = new URL(await MU.linkConnectUrl(LINK));
  assert.equal(url.origin + url.pathname, 'https://auth.monday.com/oauth2/authorize');
  assert.equal(url.searchParams.get('redirect_uri'), 'https://cp.example/api/me/monday/callback');
  const state = url.searchParams.get('state');
  assert.equal(MU.readState(state).k, 'link');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('force_install_if_needed'), 'true');
  challenge = url.searchParams.get('code_challenge');
  assert.match(challenge, /^[A-Za-z0-9_-]{43}$/);
  assert.ok(!url.href.includes('code_verifier'), 'the verifier never goes through the browser');

  const r = await realFetch(`${base}/api/me/monday/callback?code=abc&state=${encodeURIComponent(state)}`, { redirect: 'manual' });
  assert.equal(r.status, 302);
  const to = new URL(r.headers.get('location'));
  assert.equal(to.pathname, `/request/${LINK}`);
  const identity = new URLSearchParams(to.hash.slice(1)).get('monday');
  assert.deepEqual(MU.readLinkId(identity), { id: '41', name: 'Person A' });
  assert.equal((await MU.tokenForMonday('41')).token, 'Bearer oauth-token-A', 'the token stays on the server, sealed — sent as Bearer');
  assert.equal(linkRows.get('41').refresh_sealed, 'sealed:refresh-A1', 'the refresh token is kept, sealed');
  assert.ok(linkRows.get('41').expires_at > new Date(Date.now() + 23 * 3600000), 'expires in about a day');
  assert.ok(!to.href.includes('oauth-token-A'), 'the token never goes to the browser');

  // Monday said no → back to the link with the reason
  const no = await realFetch(`${base}/api/me/monday/callback?error=access_denied&state=${encodeURIComponent(state)}`, { redirect: 'manual' });
  assert.match(no.headers.get('location'), new RegExp(`/request/${LINK}#monday_error=access_denied`));
});

test('the signed connection can’t be forged or edited', () => {
  const good = MU.signLinkId({ id: '41', name: 'Person A' });
  assert.equal(MU.readLinkId(good).id, '41');
  const [body, sig] = good.split('.');
  const edited = Buffer.from(JSON.stringify({ m: '60', n: 'Studio Owner', t: Date.now() })).toString('base64url');
  assert.equal(MU.readLinkId(`${edited}.${sig}`), null, 'someone else’s id with A’s signature');
  assert.equal(MU.readLinkId(`${body}.xxxx`), null);
  assert.equal(MU.readLinkId(''), null);
  const old = Buffer.from(JSON.stringify({ m: '41', n: 'A', t: Date.now() - 400 * 86400000 })).toString('base64url');
  const crypto = require('crypto');
  const key = crypto.createHash('sha256').update(`cp-monday-link-id:${process.env.JWT_SECRET}`).digest();
  assert.equal(MU.readLinkId(`${old}.${crypto.createHmac('sha256', key).update(old).digest('base64url')}`), null, 'older than a year');
});

test('a CP sign-in callback still goes to the welcome page', async () => {
  const state = MU.signState('cp-user-1');
  const r = await realFetch(`${base}/api/me/monday/callback?error=access_denied&state=${encodeURIComponent(state)}`, { redirect: 'manual' });
  assert.match(r.headers.get('location'), /\/welcome\?monday_error=access_denied/);
});
