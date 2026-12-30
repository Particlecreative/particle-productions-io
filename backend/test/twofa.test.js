// 30 Dec 2026 — two-step login with Google Authenticator: the codes (RFC 6238), one use per code, the ticket between the
// password and the code, who may reset whom, and the repeat-loop memory (seenEvents).
//   cd backend && node --test test/twofa.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-2fa';
const jwt = require('jsonwebtoken');
const T = require('../src/lib/twofa');
const { nextSeen } = require('../src/lib/seenEvents');

const RFC = T.toBase32(Buffer.from('12345678901234567890'));   // the RFC's own test secret

test('codes match the RFC 6238 examples (last 6 of the 8 digits)', () => {
  assert.equal(RFC, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  for (const [sec, code] of [[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037'], [20000000000, '353130']]) {
    assert.equal(T.codeAt(RFC, T.stepOf(sec * 1000)), code);
  }
});

test('base32 goes both ways', () => {
  const s = T.newSecret();
  assert.match(s, /^[A-Z2-7]{32}$/);
  assert.equal(T.toBase32(T.fromBase32(s)), s);
});

test('a code works one step early or late, not two, and never twice', () => {
  const now = 1_800_000_000_000, step = T.stepOf(now);
  const at = (d) => T.codeAt(RFC, step + d);
  assert.equal(T.matchStep(RFC, at(0), { now }), step);
  assert.equal(T.matchStep(RFC, ` ${at(-1).slice(0, 3)} ${at(-1).slice(3)}`, { now }), step - 1);
  assert.equal(T.matchStep(RFC, at(1), { now }), step + 1);
  assert.equal(T.matchStep(RFC, at(2), { now }), null);
  assert.equal(T.matchStep(RFC, at(-2), { now }), null);
  assert.equal(T.matchStep(RFC, at(0), { now, lastStep: step }), null, 'already used');
  assert.equal(T.matchStep(RFC, at(-1), { now, lastStep: step }), null, 'older than the last one used');
  for (const junk of ['', null, undefined, '12345', '1234567', 'abcdef', {}, []]) assert.equal(T.matchStep(RFC, junk, { now }), null);
});

test('no key or a damaged one never matches', () => {
  const now = 1_800_000_000_000;
  for (const key of ['', null, undefined, 'AAAA', '!!!!']) assert.equal(T.matchStep(key, T.codeAt(key, T.stepOf(now)), { now }), null);
});

test('recovery codes: ten, all different, forgiving about dashes and case', () => {
  const codes = T.newRecoveryCodes();
  assert.equal(new Set(codes).size, 10);
  for (const c of codes) assert.match(c, /^[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{2}$/);
  assert.equal(T.hashRecovery(codes[0]), T.hashRecovery(codes[0].toLowerCase().replace(/-/g, ' ')));
  assert.notEqual(T.hashRecovery(codes[0]), T.hashRecovery(codes[1]));
});

test('the ticket is not a session: verifyJWT refuses it', () => {
  const ticket = T.signTicket('7', 'code');
  assert.throws(() => jwt.verify(ticket, process.env.JWT_SECRET));
  const { verifyJWT } = require('../src/middleware/auth');
  let status = null, passed = false;
  verifyJWT({ headers: { authorization: `Bearer ${ticket}` }, method: 'GET', originalUrl: '/api/auth/me', path: '/me', baseUrl: '/api/auth', query: {} },
    { status(s) { status = s; return this; }, json() { return this; }, set() { return this; } }, () => { passed = true; });
  assert.equal(passed, false);
  assert.equal(status, 401);
});

test('a session is not a ticket, and a setup ticket can’t be used as a code ticket', async () => {
  const session = jwt.sign({ id: 7, uid: '7', step: 'code' }, process.env.JWT_SECRET);
  await assert.rejects(T.verify({ ticket: session, code: '123456' }), { code: 'ticket', status: 401 });
  await assert.rejects(T.verify({ ticket: T.signTicket('7', 'setup'), code: '123456' }), { code: 'ticket' });
  await assert.rejects(T.confirmSetup({ ticket: T.signTicket('7', 'code'), code: '123456' }), { code: 'ticket' });
  await assert.rejects(T.verify({}), { code: 'ticket' });
});

test('who may reset a lost phone', () => {
  const boss = { role: 'Admin', super_admin: true }, admin = { role: 'Admin' }, editor = { role: 'Editor' };
  assert.equal(T.mayReset(boss, admin), true);
  assert.equal(T.mayReset(admin, editor), true);
  assert.equal(T.mayReset(admin, { role: 'Admin' }), false);
  assert.equal(T.mayReset(admin, { role: 'Editor', super_admin: true }), false);
  assert.equal(T.mayReset(editor, editor), false);
  assert.equal(T.mayReset(null, editor), false);
});

test('the setup link says who and which app', () => {
  const u = new URL(T.otpauthUrl('dana+x@example.com', RFC));
  assert.equal(u.protocol, 'otpauth:');
  assert.equal(u.searchParams.get('secret'), RFC);
  assert.equal(u.searchParams.get('issuer'), 'Particle CP');
  assert.match(decodeURIComponent(u.pathname), /Particle CP:dana\+x@example\.com$/);
});

test('handled changes: the newest is always remembered, also past the cap', () => {
  let seen = [];
  for (let i = 1; i <= 1500; i++) seen = nextSeen([{ id: `e${i}` }, { id: `e${i - 1}` }], new Set(seen));
  assert.equal(seen.length, 1000);
  assert.equal(seen[0], 'e1500');
  assert.ok(!seen.includes('e1'));
  assert.deepEqual(nextSeen([{ id: 'a' }, { id: 'b' }, {}], ['b', 'c'], 1), ['a', 'b'], 'everything just fetched stays, whatever the cap');
  assert.deepEqual(nextSeen([], ['x']), ['x']);
  assert.deepEqual(nextSeen(null, null), []);
});
