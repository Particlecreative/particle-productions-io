// The public request link (/api/ticket-share/:token) — 28 Dec 2026: the "20 tickets a day per visitor" cap was really
// 20 a day for the whole team (every visitor reached the api as the same proxy address), and tickets went to Monday
// from CP's account even when the requester had connected their own. Since 31 Dec 2026 the link is for people who connect
// their Monday; outside partners write a name and an e-mail and are marked NOT VERIFIED. Real router, stand-in Monday /
// tickets / links.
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
let ready = true;   // the Monday app is set up
const PEOPLE = [{ id: '41', name: 'Person A', enabled: true }, { id: '42', name: 'Person B', enabled: true }, { id: '60', name: 'Studio Owner', enabled: true }];
stub('../src/lib/monday', {
  cached: async (_k, _ttl, fn) => fn(),
  mondayQuery: async () => ({ users: PEOPLE }),
});
stub('../src/lib/mondayUser', {   // CP user "cp-a" connected Monday account 41 (Person A); nobody else did
  tokenFor: async (id) => (id === 'cp-a' ? { token: 'tok-a', monday_user_id: '41', name: 'Person A' } : null),
  // "Connect with Monday" on the link: 'signed-A' is Person A's signed connection, their token is held here
  readLinkId: (v) => (v === 'signed-A' ? { id: '41', name: 'Person A' } : v === 'signed-B' ? { id: '42', name: 'Person B' } : null),
  tokenForMonday: async (id) => (id === '41' ? { token: 'link-tok-a', name: 'Person A' } : null),
  oauthReady: async () => ready,
  linkConnectUrl: async (l) => `https://auth.monday.com/oauth2/authorize?state=${l}`,
  forgetLink: async () => {},
});
stub('../src/lib/studio/ticketLinks', {
  resolve: async (t) => (t === 'LINK' ? { brand_id: 'particle' } : null),
  readFile: () => null, signFile: (id) => id, used: async () => {},
});
const uploads = [];
stub('../src/lib/studio/sources', { saveUpload: async ({ user }) => { uploads.push(user.name); return { id: 'f1' }; } });
stub('../src/lib/creative/config', { getCreativeConfig: async () => ({}) });
stub('../src/routes/studio', { ticketPeople: async () => ({ requesters: PEOPLE.map(({ id, name }) => ({ id, name })) }) });
const submits = [];
let failNext = 0;
stub('../src/lib/studio/tickets', {
  ticketForm: async () => ({ boards: { video: { fields: [{ key: 'task_name' }, { key: 'assignee' }] } } }),
  emptyFields: () => ({}),
  draftTicket: async () => ({ fields: {}, reply: 'ok' }),
  planTickets: async () => ({ mode: 'single' }),
  submitTicket: async ({ user, fields, notice }) => {
    if (failNext > 0) { failNext -= 1; throw new Error('Monday is down'); }
    submits.push({ ...user, requested_by: fields.requested_by, notice });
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

const headers = ({ signIn, link } = {}) => ({ ...(signIn ? { Authorization: `Bearer ${signIn}` } : {}), ...(link ? { 'X-Monday-Link': link } : {}) });
const post = (what, body, who) => fetch(`${base}/${what}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers(who) }, body: JSON.stringify(body) })
  .then(async r => ({ status: r.status, body: await r.json() }));
const submit = (requester, who) => post('submit', { confirm: true, board: 'video', fields: { task_name: 'x', requested_by: ['Studio Owner'], assignee: ['Someone'] }, requester }, who);
const cpToken = (id, secret = process.env.JWT_SECRET) => jwt.sign({ id, name: 'x', role: 'Growth' }, secret);
const partner = (n = 1) => ({ outside: true, name: `Partner ${n}`, email: `partner${n}@agency.example` });

test('nobody gets through by picking or typing a colleague’s name', async () => {
  submits.length = 0;
  for (const [requester, who] of [
    [{ id: '60' }, {}], [{ id: '60', name: 'Studio Owner' }, {}], [{ name: 'Studio Owner', email: 'owner@agency.example' }, {}], [undefined, {}],
    [{ id: '41' }, { link: 'forged' }], [{ id: '41' }, { signIn: cpToken('cp-a', 'some-other-secret') }], [{ id: '42' }, { signIn: cpToken('cp-b') }],   // cp-b never connected their Monday
  ]) {
    const r = await submit(requester, who);
    assert.equal(r.status, 403); assert.equal(r.body.code, 'connect_monday'); assert.match(r.body.error, /Connect your Monday/);
  }
  for (const what of ['draft', 'plan']) assert.equal((await post(what, { messages: [{ role: 'user', text: 'hi' }], requester: { id: '60' } })).status, 403, what);
  assert.equal(submits.length, 0);
  const form = await fetch(base).then(x => x.json());
  assert.equal(form.monday_connect, true);
  assert.equal(JSON.stringify(form).includes('Studio Owner'), false, 'the page no longer gets the team’s names');
});

test('signed in to CP with their Monday connected: it’s them, whoever the page says it is', async () => {
  const r = await submit({ id: '60' }, { signIn: cpToken('cp-a') });
  assert.equal(r.status, 200);
  assert.equal(r.body.as_user, true);
  const s = submits.at(-1);
  assert.deepEqual([s.id, s.requested_by, s.notice], ['cp-a', ['Person A'], null]);
  const me = await fetch(`${base}/me`, { headers: headers({ signIn: cpToken('cp-a') }) }).then(x => x.json());
  assert.deepEqual(me, { id: '41', name: 'Person A', photo: null, ready: true, cp: true });
});

test('connected with Monday on the link: it’s them, from their own Monday', async () => {
  const r = await submit({ id: '60', outside: true, name: 'Studio Owner', email: 'o@agency.example' }, { link: 'signed-A' });   // the page claims something else
  assert.equal(r.status, 200); assert.equal(r.body.unverified, undefined);
  const s = submits.at(-1);
  assert.equal(s.monday_token, 'link-tok-a', 'their own Monday sign-in');
  assert.deepEqual(s.requested_by, ['Person A']);
  assert.match(s.name, /^Person A — via the request link/);
  const me = await fetch(`${base}/me`, { headers: { 'X-Monday-Link': 'signed-A' } }).then(x => x.json());
  assert.deepEqual(me, { id: '41', name: 'Person A', photo: null, ready: true });
  assert.equal((await fetch(`${base}/me`)).status, 401);
  const c = await fetch(`${base}/monday/connect`).then(x => x.json());
  assert.match(c.url, /^https:\/\/auth\.monday\.com\/oauth2\/authorize/);
});

test('an outside partner: allowed, marked NOT VERIFIED, requested by nobody, even with a colleague’s name', async () => {
  const r = await submit({ outside: true, id: '60', name: ' Studio  Owner ', email: 'Owner@Agency.example' });
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.unverified, r.body.email, r.body.tagged, r.body.requester], [true, 'owner@agency.example', false, 'Studio Owner']);
  const s = submits.at(-1);
  assert.deepEqual([s.requested_by, s.id, s.monday_token], [[], undefined, null]);
  assert.match(s.name, /NOT VERIFIED/);
  assert.match(s.notice, /^⚠️ NOT VERIFIED.*Studio Owner, owner@agency\.example/);
  assert.equal((await submit({ outside: true, name: 'Partner' })).status, 400, 'no e-mail');
  assert.equal((await submit({ outside: true, name: 'Partner', email: 'not an e-mail' })).status, 400);
  assert.equal((await submit({ outside: true, name: '', email: 'p@agency.example' })).status, 400);
  const own = await submit({ outside: true, name: 'Person A', email: 'person.a@ParticleForMen.com' });
  assert.deepEqual([own.status, own.body.code], [403, 'connect_monday'], 'a Particle e-mail connects Monday');
  ready = false;   // the Monday app isn’t set up: nobody is locked out
  assert.equal((await submit({ outside: true, name: 'Person A', email: 'person.a@particleformen.com' })).status, 200);
  ready = true;
});

test('files need someone too', async () => {
  const send = (requester, who) => { const f = new FormData(); if (requester) f.append('requester', JSON.stringify(requester)); f.append('file', new Blob(['x']), 'a.txt'); return fetch(`${base}/files`, { method: 'POST', headers: headers(who), body: f }).then(r => r.status); };
  assert.equal(await send(null), 403);
  assert.equal(await send({ id: '60' }), 403);
  assert.equal(uploads.length, 0);
  assert.equal(await send(partner()), 200);
  assert.equal(await send(null, { link: 'signed-A' }), 200);
  assert.deepEqual(uploads, ['Partner 1 (request link)', 'Person A (request link)']);
});

test('the daily limit is per person (not per address), and only tickets really made count', async () => {
  const B = { link: 'signed-B' };
  failNext = 3;
  for (let i = 0; i < 3; i++) assert.equal((await submit(null, B)).status, 500);
  for (let i = 0; i < 60; i++) assert.equal((await submit(null, B)).status, 200, `ticket ${i + 1}`);
  const over = await submit(null, B);
  assert.equal(over.status, 429);
  assert.match(over.body.error, /60 tickets through this link today/);
  assert.equal((await submit(null, { link: 'signed-A' })).status, 200, 'same address, someone else: still fine');
});

test('outside partners: ten a day each and forty together, without using up the team’s room', async () => {
  for (let i = 0; i < 10; i++) assert.equal((await submit(partner(2))).status, 200, `ticket ${i + 1}`);
  assert.match((await submit(partner(2))).body.error, /10 tickets/);
  let made = 0;
  for (let n = 3; n < 60 && made < 60; n++) if ((await submit(partner(n))).status === 200) made += 1; else break;
  assert.equal(made, 28, 'forty in all: 2 above, 10 from partner 2, 28 here');
  assert.equal((await submit(partner(99))).status, 429);
  assert.equal((await submit(null, { link: 'signed-A' })).status, 200);
});
