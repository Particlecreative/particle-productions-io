// The public request link (/api/ticket-share/:token) — 28 Dec 2026: the "20 tickets a day per visitor" cap was really
// 20 a day for the whole team (every visitor reached the api as the same proxy address), and tickets went to Monday
// from CP's account even when the requester had connected their own. Real router, stand-in Monday / tickets / links.
//   cd backend && node --test test/ticketShareLimits.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/lib/liveUser').setLookup(() => ({ active: true }));   // everyone here has a working account

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-share';
const jwt = require('jsonwebtoken');
const express = require('express');

const stub = (rel, exports) => {
  const p = require.resolve(rel);
  require.cache[p] = { id: p, filename: p, loaded: true, exports };
};
const PEOPLE = [{ id: '41', name: 'Person A', enabled: true }, { id: '42', name: 'Person B', enabled: true }, { id: '60', name: 'Studio Owner', enabled: true }];
stub('../src/lib/monday', {
  cached: async (_k, _ttl, fn) => fn(),
  mondayQuery: async () => ({ users: PEOPLE }),
});
stub('../src/lib/mondayUser', {   // CP user "cp-a" connected Monday account 41 (Person A); nobody else did
  tokenFor: async (id) => (id === 'cp-a' ? { token: 'tok-a', monday_user_id: '41', name: 'Person A' } : null),
  // "Connect with Monday" on the link: 'signed-A' is Person A's signed connection, their token is held here
  readLinkId: (v) => (v === 'signed-A' ? { id: '41', name: 'Person A' } : null),
  tokenForMonday: async (id) => (id === '41' ? { token: 'link-tok-a', name: 'Person A' } : null),
  oauthReady: async () => true,
  linkConnectUrl: async (l) => `https://auth.monday.com/oauth2/authorize?state=${l}`,
  forgetLink: async () => {},
});
stub('../src/lib/studio/ticketLinks', {
  resolve: async (t) => (t === 'LINK' ? { brand_id: 'particle' } : null),
  readFile: () => null, signFile: (id) => id, used: async () => {},
});
stub('../src/lib/studio/sources', { saveUpload: async () => ({ id: 'f1' }) });
stub('../src/lib/creative/config', { getCreativeConfig: async () => ({}) });
stub('../src/routes/studio', { ticketPeople: async () => ({ requesters: PEOPLE.map(({ id, name }) => ({ id, name })) }) });
const submits = [];
let failNext = 0;
stub('../src/lib/studio/tickets', {
  ticketForm: async () => ({ boards: { video: { fields: [{ key: 'task_name' }, { key: 'assignee' }] } } }),
  emptyFields: () => ({}),
  draftTicket: async () => ({ fields: {}, reply: 'ok' }),
  planTickets: async () => ({ mode: 'single' }),
  submitTicket: async ({ user, fields }) => {
    if (failNext > 0) { failNext -= 1; throw new Error('Monday is down'); }
    submits.push({ ...user, requested_by: fields.requested_by });
    return { id: String(submits.length), url: null, name: 'T', as_user: !!user?.id };
  },
});

let base; let server;
test.before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/ticket-share', require('../src/routes/ticketShare'));
  await new Promise(r => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}/api/ticket-share/LINK`;
});
test.after(() => server.close());

const submit = (personId, { signIn, link } = {}) => fetch(`${base}/submit`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...(signIn ? { Authorization: `Bearer ${signIn}` } : {}), ...(link ? { 'X-Monday-Link': link } : {}) },
  body: JSON.stringify({ confirm: true, board: 'video', fields: { task_name: 'x' }, requester: { id: personId } }),
}).then(async r => ({ status: r.status, body: await r.json() }));
const cpToken = (id) => jwt.sign({ id, name: 'x', role: 'Growth' }, process.env.JWT_SECRET);

test('own Monday only when signed in to CP as the person the ticket is from', async () => {
  submits.length = 0;
  const signedInAsA = await submit('41', { signIn: cpToken('cp-a') });
  assert.equal(signedInAsA.status, 200);
  assert.equal(submits.at(-1).id, 'cp-a', 'Person A, signed in, picked themselves → their Monday');
  assert.equal(signedInAsA.body.as_user, true);

  await submit('60', { signIn: cpToken('cp-a') });
  assert.equal(submits.at(-1).id, undefined, 'signed in as A but picked someone else → never A’s Monday, never theirs');

  await submit('41');
  assert.equal(submits.at(-1).id, undefined, 'picking a name with no sign-in → CP’s account');

  await submit('41', { signIn: jwt.sign({ id: 'cp-a' }, 'some-other-secret') });
  assert.equal(submits.at(-1).id, undefined, 'a forged sign-in → CP’s account');

  await submit('42', { signIn: cpToken('cp-b') });
  assert.equal(submits.at(-1).id, undefined, 'signed in, but never connected their Monday → CP’s account');
  assert.match(submits.at(-1).name, /Person B — via the request link/);
});

test('the daily limit is per person (not per address), and only tickets really made count', async () => {
  // Person B already sent 1 above. A failed ticket doesn't use up the allowance.
  failNext = 3;
  for (let i = 0; i < 3; i++) assert.equal((await submit('42')).status, 500);
  for (let i = 0; i < 59; i++) assert.equal((await submit('42')).status, 200, `ticket ${i + 2}`);
  const over = await submit('42');
  assert.equal(over.status, 429);
  assert.match(over.body.error, /60 tickets through this link today/);
  // Same address, someone else: still fine
  assert.equal((await submit('41')).status, 200);
});

test('connected with Monday on the link: it’s them, from their own Monday — whatever name the page sends', async () => {
  const before = submits.length;
  const r = await submit('60', { link: 'signed-A' });   // the page claims Studio Owner; the connection says Person A
  assert.equal(r.status, 200);
  const u = submits.at(-1);
  assert.equal(submits.length, before + 1);
  assert.equal(u.monday_token, 'link-tok-a', 'their own Monday sign-in');
  assert.deepEqual(u.requested_by, ['Person A']);
  assert.match(u.name, /^Person A — via the request link/);

  await submit('41', { link: 'forged' });
  assert.equal(submits.at(-1).monday_token, null, 'a forged connection → CP’s account');

  const me = await fetch(`${base}/me`, { headers: { 'X-Monday-Link': 'signed-A' } }).then(x => x.json());
  assert.deepEqual(me, { id: '41', name: 'Person A', photo: null, ready: true });
  assert.equal((await fetch(`${base}/me`)).status, 401);
  const form = await fetch(base).then(x => x.json());
  assert.equal(form.monday_connect, true);
  const c = await fetch(`${base}/monday/connect`).then(x => x.json());
  assert.match(c.url, /^https:\/\/auth\.monday\.com\/oauth2\/authorize/);
});
