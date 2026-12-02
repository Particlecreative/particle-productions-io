// 29 Nov 2026 — team invites: personal links, people choose their own password, first step Monday + BambooHR, the inviter
// is notified at every step. Runs the real lib/invites.js against an in-memory stand-in for Postgres.
//   cd backend && node --test test/invites.test.js
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-invites';

const db = require('../src/db');
const jwt = require('jsonwebtoken');

function fakeDb() {
  const st = { users: [], invites: [], monday: new Set(), bamboo: new Set(), notes: [], nextInvite: 1, nextUser: 1 };
  const now = () => new Date();
  const q = async (sql, p = []) => {
    const s = String(sql).replace(/\s+/g, ' ');
    const ok = (rows = [], rowCount = rows.length) => ({ rows, rowCount });
    if (/^(BEGIN|COMMIT|ROLLBACK)/.test(s) || /CREATE (TABLE|INDEX)|ALTER TABLE/.test(s)) return ok();
    if (/cp_activity/.test(s)) return ok();
    if (/SELECT id, active, deleted_at FROM users WHERE lower\(email\)/.test(s)) return ok(st.users.filter(u => u.email === String(p[0]).toLowerCase()));
    if (/FROM user_invites WHERE lower\(email\) = \$1 AND accepted_at IS NULL/.test(s)) return ok(st.invites.filter(i => i.email === p[0] && !i.accepted_at && !i.revoked_at && i.expires_at > now()).slice(-1));
    if (/INSERT INTO user_invites/.test(s)) {
      const inv = { id: st.nextInvite++, token_hash: p[0], token_sealed: p[1], email: p[2], role: p[3], brand_ids: p[4], invited_by: p[5], invited_by_name: p[6], created_at: now(), expires_at: new Date(Date.now() + p[7] * 86400000), opened_at: null, accepted_at: null, user_id: null, revoked_at: null, bamboo_skipped_at: null, studio_brands: p[8] ?? null, hr_off: p[9] ?? null };
      st.invites.push(inv);
      return ok([inv]);
    }
    if (/SELECT \* FROM user_invites WHERE token_hash = \$1/.test(s)) return ok(st.invites.filter(i => i.token_hash === p[0]));
    if (/UPDATE user_invites SET opened_at/.test(s)) { const i = st.invites.find(x => x.id === p[0]); if (i && !i.opened_at) i.opened_at = now(); return ok([], 1); }
    if (/UPDATE user_invites SET accepted_at = NOW\(\) WHERE id = \$1 AND accepted_at IS NULL/.test(s)) {
      const i = st.invites.find(x => x.id === p[0] && !x.accepted_at && !x.revoked_at);
      if (!i) return ok([], 0);
      i.accepted_at = now();
      return ok([{ id: i.id }], 1);
    }
    if (/INSERT INTO users/.test(s)) {
      const u = { id: `00000000-0000-4000-8000-${String(st.nextUser++).padStart(12, '0')}`, email: p[0], name: p[1], role: p[2], brand_id: p[3], password_hash: p[4], active: true, deleted_at: null, super_admin: false, must_change_password: false };
      st.users.push(u);
      return ok([u]);
    }
    if (/INSERT INTO user_brand_access/.test(s)) return ok([], 1);
    if (/UPDATE user_invites SET brand_ids = \$2, studio_brands = \$3, hr_off = \$4, role = \$5 WHERE id = \$1 RETURNING \*/.test(s)) { const i = st.invites.find(x => x.id === p[0]); Object.assign(i, { brand_ids: p[1], studio_brands: p[2], hr_off: p[3], role: p[4] }); return ok([i], 1); }
    if (/UPDATE users SET studio_brands/.test(s)) { const u = st.users.find(x => x.id === p[0]); if (u) Object.assign(u, { studio_brands: p[1], hr_off: p[2] ?? null }); return ok([], 1); }
    if (/SELECT to_jsonb\(u\)->'hr_off' AS h FROM users u/.test(s)) return ok(st.users.filter(u => String(u.id) === p[0]).map(u => ({ h: u.hr_off ?? null })));
    if (/UPDATE user_invites SET user_id/.test(s)) { st.invites.find(x => x.id === p[0]).user_id = p[1]; return ok([], 1); }
    if (/FROM user_invites WHERE user_id = \$1 AND accepted_at IS NOT NULL/.test(s)) return ok(st.invites.filter(i => i.user_id === p[0] && i.accepted_at));
    if (/SELECT 1 FROM user_monday/.test(s)) return ok(st.monday.has(p[0]) ? [{}] : []);
    if (/SELECT 1 FROM user_bamboohr/.test(s)) return ok(st.bamboo.has(p[0]) ? [{}] : []);
    if (/SELECT name FROM users WHERE id::text/.test(s)) return ok(st.users.filter(u => u.id === p[0]).map(u => ({ name: u.name })));
    if (/SELECT invited_by_name FROM user_invites WHERE lower\(email\)/.test(s)) return ok(st.invites.filter(i => i.email === String(p[0]).toLowerCase() && !i.accepted_at && !i.revoked_at && i.expires_at > now()).slice(-1));
    if (/FROM notification_settings/.test(s)) return ok();
    if (/INSERT INTO notifications/.test(s)) {
      if (p[7] && st.notes.some(n => n.user_id === p[0] && n.dedupe === p[7])) return ok([], 0);
      st.notes.push({ user_id: p[0], type: p[1], message: p[2], link: p[4], dedupe: p[7] });
      return ok([], 1);
    }
    if (/UPDATE user_invites SET bamboo_skipped_at/.test(s)) { const i = st.invites.find(x => x.id === p[0]); i.bamboo_skipped_at = i.bamboo_skipped_at || now(); return ok([], 1); }
    if (/UPDATE user_invites SET revoked_at = NOW\(\) WHERE id = \$1 AND accepted_at IS NULL AND revoked_at IS NULL/.test(s)) {
      const i = st.invites.find(x => x.id === p[0] && !x.accepted_at && !x.revoked_at);
      if (!i) return ok([], 0);
      i.revoked_at = now();
      return ok([], 1);
    }
    return ok();
  };
  return { st, q };
}

function withDb(fn) {
  return async () => {
    const keep = { query: db.query, connect: db.connect };
    const f = fakeDb();
    db.query = f.q;
    db.connect = async () => ({ query: f.q, release() {} });
    try { await fn(f.st, require('../src/lib/invites')); } finally { db.query = keep.query; db.connect = keep.connect; }
  };
}
const TOMER = { id: 'aaaaaaaa-0000-4000-8000-000000000001', name: 'Tomer Wilf Lezmy' };
const tokenOf = (url) => url.split('/join/')[1];

test('Invites: one personal link per e-mail — reused while pending; existing accounts and non-e-mails are reported', withDb(async (st, I) => {
  st.users.push({ id: 'u-old', email: 'kerry@particleformen.com', active: true, deleted_at: null });
  const r = await I.create({ emails: 'isaac@particleformen.com, NATALIE.A@particleformen.com\nkerry@particleformen.com nope', by: TOMER, appUrl: 'https://cp.example' });
  assert.deepEqual(r.map(x => [x.email, x.status]), [['isaac@particleformen.com', 'sent'], ['natalie.a@particleformen.com', 'sent'], ['kerry@particleformen.com', 'exists'], ['nope', 'invalid']]);
  assert.match(r[0].url, /^https:\/\/cp\.example\/join\/[A-Za-z0-9_-]{32}$/);
  assert.ok(!st.invites.some(i => JSON.stringify(i).includes(tokenOf(r[0].url))), 'the token itself is never stored');
  const again = await I.create({ emails: ['isaac@particleformen.com'], by: TOMER, appUrl: 'https://cp.example' });
  assert.equal(again[0].url, r[0].url);
  await assert.rejects(I.create({ emails: ['x@y.co'], role: 'Admin', by: TOMER }), /Pick a role/);
}));

test('Join: the page shows who the link is for; a weak password or no name is refused; then the user exists, is signed in, and Tomer hears it', withDb(async (st, I) => {
  const [inv] = await I.create({ emails: ['natalie.a@particleformen.com'], by: TOMER, appUrl: 'https://cp.example' });
  const t = tokenOf(inv.url);
  const peek = await I.peek(t);
  assert.deepEqual(peek, { status: 'opened', email: 'natalie.a@particleformen.com', name: 'Natalie A', role: 'Creative', invited_by: 'Tomer Wilf Lezmy' });
  assert.ok(st.invites[0].opened_at);
  await assert.rejects(I.accept(t, { name: 'Natalie Amar', password: 'short' }), { code: 'password' });
  await assert.rejects(I.accept(t, { name: 'Natalie Amar', password: 'natalie.a-2026!' }), { code: 'password' });   // her e-mail name
  await assert.rejects(I.accept(t, { name: 'N', password: 'Good-Pass-2026' }), { code: 'name' });
  const r = await I.accept(t, { name: '  Natalie   Amar ', password: 'Good-Pass-2026' });
  assert.equal(r.user.name, 'Natalie Amar');
  assert.equal(r.user.role, 'Creative');
  assert.equal(jwt.verify(r.token, process.env.JWT_SECRET).email, 'natalie.a@particleformen.com');
  assert.notEqual(st.users[0].password_hash, 'Good-Pass-2026');
  assert.deepEqual(st.notes.map(n => [n.user_id, n.type]), [[TOMER.id, 'invite']]);
  assert.match(st.notes[0].message, /Natalie Amar joined CP/);
  assert.equal(st.notes[0].link, `/activity?who=${r.user.id}`);
  await assert.rejects(I.accept(t, { name: 'Someone Else', password: 'Another-Pass-1' }), { code: 'used' });
  assert.equal((await I.peek(t)).status, 'joined');
  assert.equal((await I.peek('not-a-real-token-at-all-xyz')).status, 'invalid');
}));

test('First step: Monday then BambooHR — Tomer is told each one, then "all set", once each', withDb(async (st, I) => {
  const [inv] = await I.create({ emails: ['doron.s@particleformen.com'], by: TOMER, appUrl: 'https://cp.example' });
  const { user } = await I.accept(tokenOf(inv.url), { name: 'Doron Schreiber', password: 'Edit-Room-77' });
  assert.deepEqual(await I.onboarding(user), { required: true, monday: false, bamboo: false, bamboo_skipped: false, bamboo_unmatched: false, bamboo_name: null, done: false });
  st.monday.add(String(user.id));
  await I.milestone(user.id, 'monday');
  await I.milestone(user.id, 'monday');   // a second connect doesn't notify twice
  assert.equal((await I.onboarding(user)).done, false);
  st.bamboo.add(String(user.id));
  await I.milestone(user.id, 'bamboo');
  assert.equal((await I.onboarding(user)).done, true);
  assert.deepEqual(st.notes.map(n => n.message.replace(/ [—🎉✅(].*$/u, '')), ['Doron Schreiber joined CP', 'Doron Schreiber connected Monday', 'Doron Schreiber is linked to BambooHR', 'Doron Schreiber is all set']);
}));

test('Not on BambooHR: they can skip that step, Tomer is told, and it counts as done once Monday is in', withDb(async (st, I) => {
  const [inv] = await I.create({ emails: ['kerry@particleformen.com'], by: TOMER, appUrl: 'https://cp.example' });
  const { user } = await I.accept(tokenOf(inv.url), { name: 'Kerry Levi', password: 'Figma-Frames-9' });
  st.monday.add(String(user.id));
  const r = await I.skipBamboo(user);
  assert.equal(r.done, true);
  assert.equal(r.bamboo_skipped, true);
  assert.ok(st.notes.some(n => /aren’t on BambooHR/.test(n.message)));
  assert.ok(st.notes.some(n => /is all set/.test(n.message) && !/BambooHR connected/.test(n.message)));
  // Someone who didn't come from an invite (and isn't Creative) has no first step
  const other = await I.onboarding({ id: 'someone-else', role: 'Editor' });
  assert.equal(other.required, false);
  assert.equal(other.done, true);
}));

test('Cancelled and expired links stop working', withDb(async (st, I) => {
  const [a] = await I.create({ emails: ['omri@particleformen.com'], by: TOMER, appUrl: 'https://cp.example' });
  await I.revoke(a.id);
  assert.equal((await I.peek(tokenOf(a.url))).status, 'revoked');
  await assert.rejects(I.accept(tokenOf(a.url), { name: 'Omri', password: 'Timeline-55' }), { status: 404 });
  const [b] = await I.create({ emails: ['dan@particleformen.com'], by: TOMER, appUrl: 'https://cp.example' });
  st.invites.find(i => i.id === b.id).expires_at = new Date(Date.now() - 1000);
  assert.equal((await I.peek(tokenOf(b.url))).status, 'expired');
  await assert.rejects(I.accept(tokenOf(b.url), { name: 'Dan', password: 'Cut-Down-30s' }), { status: 410 });
}));

test('Signing in before joining: the sign-in page says to open the invite link (never shows the link); after joining, no hint', withDb(async (st, I) => {
  const [inv] = await I.create({ emails: ['isaac@particleformen.com'], by: TOMER, appUrl: 'https://cp.example' });
  const hint = await I.pendingHint(' Isaac@ParticleForMen.com ');
  assert.match(hint, /haven’t set up your CP account yet/);
  assert.match(hint, /Tomer sent you/);
  assert.ok(!hint.includes('/join/'));
  assert.equal(await I.pendingHint('nobody@particleformen.com'), null);
  await I.accept(tokenOf(inv.url), { name: 'Isaac Yashar', password: 'Long-Enough-2026' });
  assert.equal(await I.pendingHint('isaac@particleformen.com'), null);
}));

test('Access: the first-step endpoints are open to the creative and growth teams; inviting is admins only', () => {
  const { creativeMay, growthMay } = require('../src/middleware/auth');
  for (const may of [creativeMay, growthMay]) {
    assert.equal(may('GET', '/api/me/onboarding'), true);
    assert.equal(may('POST', '/api/me/onboarding/skip-bamboo'), true);
    assert.equal(may('GET', '/api/users/invites'), false);
    assert.equal(may('POST', '/api/users/invites'), false);
  }
  const { TYPES } = require('../src/lib/notify/store');
  assert.ok(TYPES.invite && TYPES.team, 'invite notifications have their own switch');
  assert.equal(require('../src/lib/invites').nameGuess('omer.ben@particleformen.com'), 'Omer Ben');
});

test('Growth managers: the invite carries their studio brands to the new user (2 Dec 2026)', withDb(async (st, I) => {
  const [inv] = await I.create({ emails: ['efi@example.com'], role: 'Growth', brandIds: ['particle', 'biomella', 'blurr'], studioBrands: ['blurr', 'biomella', 'Levitas', 'Clearstep', 'bogus'], by: TOMER, appUrl: 'https://cp.example' });
  assert.deepEqual(st.invites[0].studio_brands, ['Clearstep', 'Levitas', 'Biomella', 'Blurr']);
  // inviting again keeps the same link and takes the access chosen now
  const [again] = await I.create({ emails: ['efi@example.com'], role: 'Growth', brandIds: ['particle'], studioBrands: ['Blurr'], by: TOMER, appUrl: 'https://cp.example' });
  assert.equal(again.url, inv.url);
  assert.deepEqual(st.invites[0].studio_brands, ['Blurr']);
  const r = await I.accept(tokenOf(inv.url), { name: 'Efi Example', password: 'Growth-Brands-26' });
  assert.equal(r.user.role, 'Growth');
  assert.deepEqual(r.user.studio_brands, ['Blurr']);
  assert.deepEqual(st.users.find(u => u.id === r.user.id).studio_brands, ['Blurr']);
}));

test('Growth managers without BambooHR: Monday is the only step, and "all set" comes after it (2 Dec 2026)', withDb(async (st, I) => {
  const [inv] = await I.create({ emails: ['roei@example.com'], role: 'Growth', studioBrands: ['Blurr'], hrOff: true, by: TOMER, appUrl: 'https://cp.example' });
  assert.equal(st.invites[0].hr_off, true);
  const { user } = await I.accept(tokenOf(inv.url), { name: 'Roei Example', password: 'No-Bamboo-2026' });
  assert.equal(user.hr_off, true);
  const before = await I.onboarding(user);
  assert.equal(before.hr_off, true);
  assert.equal(before.bamboo_skipped, true);
  assert.equal(before.done, false);
  st.monday.add(String(user.id));
  await I.milestone(user.id, 'monday');
  assert.equal((await I.onboarding(user)).done, true);
  assert.ok(st.notes.some(n => /all set/.test(n.message)), 'the inviter hears "all set" after Monday');
  assert.ok(!st.notes.some(n => /BambooHR/.test(n.message)), 'nobody is told about BambooHR');
}));

test('Brand partners: switching a pending invite to the Brand role keeps the same link (2 Dec 2026)', withDb(async (st, I) => {
  const [a] = await I.create({ emails: ['efi@example.com'], role: 'Growth', studioBrands: ['Blurr', 'Biomella'], hrOff: true, by: TOMER, appUrl: 'https://cp.example' });
  const [b] = await I.create({ emails: ['efi@example.com'], role: 'Brand', studioBrands: ['Blurr', 'Biomella'], hrOff: true, by: TOMER, appUrl: 'https://cp.example' });
  assert.equal(b.url, a.url);
  assert.equal(b.role, 'Brand');
  assert.equal(st.invites.filter(i => !i.revoked_at).length, 1);
  const r = await I.accept(tokenOf(a.url), { name: 'Efi Example', password: 'Brand-Partner-26' });
  assert.equal(r.user.role, 'Brand');
}));
