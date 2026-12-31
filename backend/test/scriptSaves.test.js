// 30 Dec 2026 — two tabs can't write over each other, super admin rules, signed Google / Dropbox connections, one signed PDF.
//   cd backend && node --test test/scriptSaves.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-saves';
const Saves = require('../src/lib/scriptSaves');
const { refuse } = require('../src/lib/userGuard');
const oauth = require('../src/lib/oauthState');
const { decide } = require('../src/lib/signedPdf');

const A = 'tab-aaaaaa', B = 'tab-bbbbbb';

test('saves: my own writes never block me, someone else’s do', () => {
  let log = Saves.next(null, { tab: A, name: 'Ann' });
  assert.equal(Saves.revOf(log), 1);
  assert.equal(Saves.foreignSince(log, 0, A), null);
  assert.equal(Saves.foreignSince(log, 0, B).n, 'Ann');
  log = Saves.next(log, { tab: B, name: 'Ben' });
  log = Saves.next(log, { tab: A, name: 'Ann' });                    // Ann's picture arrives after Ben saved
  assert.equal(Saves.foreignSince(log, 1, A).n, 'Ben', 'Ben’s save is not hidden behind my own later write');
  assert.equal(Saves.foreignSince(log, 3, A), null);
  assert.equal(Saves.foreignSince(log, null, A), null, 'a page from before this keeps working');
  assert.equal(Saves.foreignSince(Saves.next(log, { name: 'x' }), 3, A).t, null, 'a write without a tab is someone else’s');
});

test('saves: the log stays short, and a very old page is refused rather than trusted', () => {
  let log = null;
  for (let i = 0; i < 100; i++) log = Saves.next(log, { tab: A, name: 'Ann' });
  assert.equal(log.length, Saves.KEEP);
  assert.equal(Saves.revOf(log), 100);
  assert.ok(Saves.foreignSince(log, 3, A));
  assert.equal(Saves.foreignSince(log, 99, A), null);
  const out = Saves.strip({ id: 1, save_log: log });
  assert.deepEqual(out, { id: 1, scenes_rev: 100 });
});

// A share link with edit rights (31 Dec 2026): what the guest changed is in Versions as it was before them, once per sitting
test('guest edits: the text before them is kept once per sitting, not on every autosave', async () => {
  const db = require('../src/db');
  const real = { query: db.query, connect: db.connect };
  const st = { title: 'Ad', scenes: [{ hear: 'one' }], log: null, versions: [] };
  const client = {
    release() {},
    query: async (sql, p = []) => {
      if (/SELECT save_log/.test(sql)) return { rows: [{ save_log: st.log }] };
      if (/AS changed/.test(sql)) return { rows: [{ changed: JSON.stringify(st.scenes) !== p[1] || (p[2] != null && p[2] !== st.title) }] };
      if (/INSERT INTO script_versions/.test(sql)) { st.versions.push({ scenes: p[2] ? JSON.parse(p[2]) : st.scenes, by: p[4], why: p[5] }); return { rows: [{ version_number: st.versions.length }] }; }
      return { rows: [] };
    },
  };
  db.query = async () => ({ rows: [] }); db.connect = async () => client;
  const put = (text, who, over = {}) => Saves.save({ scriptId: 's', scenes: [{ hear: text }], title: 'Ad', body: { tab: who.tab, ...over }, name: who.name, guest: who.guest,
    write: async (_c, log) => { st.scenes = [{ hear: text }]; st.log = JSON.parse(log); return { id: 's', save_log: st.log }; } });
  const team = { tab: A, name: 'Ann' }, guest = { tab: B, name: 'Gil (shared link)', guest: true };
  try {
    await put('one more', team);
    assert.equal(st.versions.length, 0, 'the team’s own autosaves make no versions');
    await put('one more', guest);
    assert.equal(st.versions.length, 0, 'a guest’s save that changes nothing makes none');
    await put('guest 1', guest); await put('guest 2', guest); await put('guest 3', guest);
    assert.deepEqual(st.versions, [{ scenes: [{ hear: 'one more' }], by: 'Gil (shared link)', why: 'Before Gil (shared link) edited it' }]);
    await put('team again', team); await put('guest 4', guest);
    assert.equal(st.versions.length, 2, 'the team wrote in between, so their text is kept too');
    assert.deepEqual([st.versions[1].scenes, st.versions[1].by], [[{ hear: 'team again' }], 'Ann']);
    st.log.at(-1).at = new Date(Date.now() - Saves.SITTING - 1000).toISOString();
    await put('guest 5', guest);
    assert.equal(st.versions.length, 3, 'back after four hours: a new sitting');
    await put('guest 6', { name: 'Old page', guest: true }); await put('guest 7', { name: 'Old page', guest: true });
    assert.equal(st.versions.length, 4, 'a page that sends no tab: once too');
  } finally { Object.assign(db, real); }
});

test('super admins: only a super admin changes one or makes one, and one always stays', () => {
  const boss = { id: '1', role: 'Admin', active: true, super_admin: true }, admin = { id: '2', role: 'Admin', active: true, super_admin: false }, ed = { id: '3', role: 'Editor', active: true, super_admin: false };
  assert.match(refuse({ actor: admin, target: admin, patch: { super_admin: true } }), /Only a super admin/);
  assert.match(refuse({ actor: admin, target: ed, patch: { super_admin: true } }), /Only a super admin/);
  assert.match(refuse({ actor: admin, target: boss, patch: { password: 'x' } }), /super admin’s account/);
  assert.match(refuse({ actor: admin, target: boss, removing: true }), /super admin’s account/);
  assert.match(refuse({ actor: admin, patch: { super_admin: true } }), /make someone/);
  assert.equal(refuse({ actor: admin, target: ed, patch: { name: 'New', role: 'Admin', super_admin: false } }), null);
  assert.equal(refuse({ actor: boss, target: admin, patch: { super_admin: true } }), null);
  assert.equal(refuse({ actor: boss, target: boss, patch: { name: 'Me' }, otherSupers: 0 }), null);
  assert.match(refuse({ actor: boss, target: boss, patch: { active: false }, otherSupers: 0 }), /only super admin/);
  assert.match(refuse({ actor: boss, target: boss, patch: { role: 'Editor' }, otherSupers: 0 }), /only super admin/);
  assert.equal(refuse({ actor: boss, target: boss, patch: { super_admin: false }, otherSupers: 1 }), null);
});

test('connections: the state is signed, for one service, once, for 15 minutes', () => {
  const s = oauth.make('google', '7');
  assert.equal(oauth.read('dropbox', s), null);
  assert.equal(oauth.read('google', s.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'))), null);
  assert.equal(oauth.read('google', '7'), null, 'the old plain user id');
  assert.equal(oauth.read('google', undefined), null);
  assert.equal(oauth.read('google', s), '7');
  assert.equal(oauth.read('google', s), null, 'only once');
  const now = Date.now(); const t = oauth.make('dropbox', '7', now);
  assert.equal(oauth.read('dropbox', t, now + 16 * 60 * 1000), null);
});

test('signed PDF: nothing before everyone signed, the first one stays, a stand-in is replaced once', () => {
  const done = [{ signed_at: 'x' }, { signed_at: 'y' }], half = [{ signed_at: 'x' }, { signed_at: null }];
  assert.equal(decide({ driveUrl: null, events: [], signatures: half }), 'early');
  assert.equal(decide({ driveUrl: null, events: [], signatures: [] }), 'early');
  assert.equal(decide({ driveUrl: null, events: null, signatures: done }), 'take');
  assert.equal(decide({ driveUrl: 'u', events: [{ type: 'signed' }], signatures: done }), 'keep');
  assert.equal(decide({ driveUrl: 'u', events: [{ type: 'pdf_standin' }], signatures: done }), 'take');
  assert.equal(decide({ driveUrl: 'u', events: JSON.stringify([{ type: 'pdf_standin' }, { type: 'pdf_saved' }]), signatures: done }), 'keep');
});

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });

test('page: one save at a time, the newest text last', async () => {
  const { createSaver } = await import('../../src/lib/scriptSaver.js');
  const got = []; let open = 0, most = 0, rev = 5;
  const s = createSaver({ delay: 1, send: async (p, m) => { open++; most = Math.max(most, open); await wait(15); got.push([p.t, m.base_rev]); open--; return reply(200, { scenes_rev: ++rev }); } });
  s.reset(5);
  s.queue({ t: 1 }); await wait(6); s.queue({ t: 2 }); s.queue({ t: 3 });
  assert.equal(await s.flush(), true);
  assert.deepEqual(got, [[1, 5], [3, 6]]); assert.equal(most, 1); assert.equal(s.state().status, 'saved');
});

test('page: a failed save says so, keeps the text, and goes through later', async () => {
  const { createSaver } = await import('../../src/lib/scriptSaver.js');
  const seen = []; let n = 0; const sent = [];
  const s = createSaver({ delay: 1, retryIn: [10], emit: (x) => seen.push(x.status), send: async (p) => { sent.push(p.t); n++; if (n === 1) throw new Error('offline'); if (n === 2) return reply(502, {}); return reply(200, { scenes_rev: 1 }); } });
  s.reset(0); s.queue({ t: 'a' });
  await wait(6); assert.equal(s.state().status, 'failed'); assert.equal(s.waiting(), true);
  await wait(60); assert.equal(s.state().status, 'saved'); assert.deepEqual(sent, ['a', 'a', 'a']); assert.ok(seen.includes('failed'));
  const big = createSaver({ delay: 1, send: async () => reply(413, {}) });
  big.queue({ t: 'x' }); assert.equal(await big.flush(), false); assert.match(big.state().problem.text, /too big/);
});

test('page: after a conflict it stops, and "Use mine" saves the newest text over it', async () => {
  const { createSaver, TAB } = await import('../../src/lib/scriptSaver.js');
  const sent = [];
  const s = createSaver({ delay: 1, send: async (p, m) => { sent.push([p.t, m.base_rev, !!m.replace, m.tab === TAB]); return m.base_rev < 9 ? reply(409, { code: 'conflict', by: 'Ben', at: 'now', rev: 9 }) : reply(200, { scenes_rev: 10 }); } });
  s.reset(3); s.queue({ t: 'mine' });
  assert.equal(await s.flush(), false); assert.equal(s.state().problem.by, 'Ben');
  s.queue({ t: 'mine, more' }); await wait(10);
  assert.equal(sent.length, 1, 'no more tries by itself');
  assert.equal(await s.useMine(), true); assert.deepEqual(sent.at(-1), ['mine, more', 9, true, true], 'says it replaces, so their text goes to Versions');
  assert.equal(s.state().status, 'saved');
});

test('page: typing after a conflict is kept too, before the newest opens', async () => {
  const { createSaver } = await import('../../src/lib/scriptSaver.js');
  const sent = [];
  const s = createSaver({ delay: 1, send: async (p, m) => { sent.push([p.t, m.base_rev, !!m.replace]); return reply(409, { code: 'conflict', by: 'Ben', at: 'now', rev: 9 }); } });
  s.reset(3); s.queue({ t: 'first' }); await s.flush();
  assert.equal(await s.keepMine(), true); assert.equal(sent.length, 1, 'already in Versions, not sent twice');
  s.queue({ t: 'first and more' });
  assert.equal(await s.keepMine(), true); assert.deepEqual(sent.at(-1), ['first and more', 3, false], 'sent as mine-on-the-old-text, so it is refused and kept');
  s.reset(9); assert.equal(s.state().status, 'saved'); s.stop(); await wait(5); assert.equal(sent.length, 2);
});

test('sign-in limits: right passwords never count, ten wrong ones for one e-mail do', async () => {
  const express = require('express');
  const { authLimiter, loginLimiter } = require('../src/lib/authLimits');
  const app = express(); app.set('trust proxy', 1); app.use(express.json());
  app.use('/api/auth/login', loginLimiter);
  app.use('/api/auth', authLimiter, (req, res) => (req.body?.password === 'right' || req.method === 'GET' ? res.json({}) : res.status(401).json({})));
  const srv = app.listen(0); const url = `http://127.0.0.1:${srv.address().port}/api/auth`;
  const go = async (email, password, ip) => (await fetch(`${url}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip }, body: JSON.stringify({ email, password }) })).status;
  try {
    for (let i = 0; i < 80; i++) assert.equal(await go(`p${i}@example.com`, 'right', '10.0.0.1'), 200, 'the office signs in all morning');
    for (let i = 0; i < 10; i++) assert.equal(await go('a@example.com', 'wrong', '10.0.0.1'), 401);
    assert.equal(await go('A@example.com ', 'wrong', '10.0.0.1'), 429, 'the eleventh is stopped, however it is typed');
    assert.equal(await go('b@example.com', 'right', '10.0.0.1'), 200, 'others at the same address still get in');
    let stopped = 0; for (let i = 0; i < 65; i++) if (await go(`x${i}@example.com`, 'wrong', '10.0.0.2') === 429) stopped++;
    assert.equal(stopped, 5, 'one address guessing over many e-mails is stopped at 60');
  } finally { srv.close(); }
});
