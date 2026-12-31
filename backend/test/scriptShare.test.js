// Script sharing & client approval (2 Dec 2026): roles, expiry, passwords, unlock keys, the token check every share
// endpoint runs (new links + the original single link), approve / request changes with a stubbed database, and the
// real routers end to end. No real database, no notifications sent (notify is stubbed).
//   cd backend && node --test test/scriptShare.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/lib/liveUser').setLookup(() => ({ active: true }));   // everyone here has a working account

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-script-share';
const jwt = require('jsonwebtoken');
const express = require('express');
const db = require('../src/db');
const notifyStore = require('../src/lib/notify/store');
const S = require('../src/lib/scriptShare');

// ── a tiny in-memory database for the queries the share code runs ──
const SCRIPT_ID = '11111111-1111-4111-8111-111111111111';
const OWNER_ID = '22222222-2222-4222-8222-222222222222';
const SHARER_ID = '33333333-3333-4333-8333-333333333333';
const LEGACY_TOKEN = 'a'.repeat(64);
let mem;
function reset() {
  mem = {
    scripts: [{
      id: SCRIPT_ID, brand_id: 'particle', title: 'Morning Ritual 30s', status: 'review', production_id: null, created_by: OWNER_ID,
      scenes: [{ id: 's1', location: 'INT. BATHROOM', what_we_see: 'He wakes up.', what_we_hear: 'VO: Mornings.' }],
      share_token: LEGACY_TOKEN, share_mode: 'comment', share_expires_at: null,
      shoot: { status: 'ready', step: null, script_hash: 'x', setups: [{ id: 'A', location: 'Bathroom', description: 'Mirror', minutes: 30 }],
        shots: [{ id: 'sh1', order: 0, scene_id: 's1', code: '1A', size: 'MS', setup: 'A', duration: 3, frame: null }] },
      updated_at: new Date().toISOString(),
    }],
    links: [], opens: [], versions: [], approvals: [], comments: [],
  };
}
reset();
const script = () => mem.scripts[0];

db.query = async (sql, p = []) => {
  const s = String(sql).replace(/\s+/g, ' ').trim();
  if (/^(CREATE|ALTER)/.test(s)) return { rows: [], rowCount: 0 };
  if (/FROM script_share_links WHERE token = \$1/.test(s)) return { rows: mem.links.filter(l => l.token === p[0]) };
  if (/FROM script_share_links WHERE id = \$1/.test(s) && /^SELECT \*/.test(s)) return { rows: mem.links.filter(l => l.id === p[0]) };
  if (/FROM script_share_links l JOIN scripts s/.test(s)) return { rows: mem.links.filter(l => l.id === p[0]) };
  if (/FROM script_share_links WHERE script_id = \$1/.test(s)) return { rows: mem.links.filter(l => l.script_id === p[0]).map(l => ({ ...l, has_password: !!l.password_hash })) };
  if (/^INSERT INTO script_share_links/.test(s)) {
    const [id, script_id, token, role, label, views, expires_at, password_hash, created_by, created_by_name] = p;
    const l = { id, script_id, token, role, label, views: JSON.parse(views), expires_at, password_hash, created_by, created_by_name, created_at: new Date(), revoked_at: null, open_count: 0 };
    mem.links.push(l);
    return { rows: [{ ...l, has_password: !!password_hash }] };
  }
  if (/^UPDATE script_share_links SET open_count/.test(s)) { const l = mem.links.find(x => x.id === p[0]); if (l) l.open_count++; return { rows: [], rowCount: 1 }; }
  if (/^UPDATE script_share_links SET revoked_at/.test(s)) { const l = mem.links.find(x => x.id === p[0]); if (l) l.revoked_at = new Date(); return { rows: [], rowCount: 1 }; }
  if (/^UPDATE script_share_links SET/.test(s)) {
    const l = mem.links.find(x => x.id === p[p.length - 1]);
    const cols = [...s.matchAll(/(\w+) = \$(\d+)/g)].filter(m => m[1] !== 'id');
    for (const [, col, n] of cols) l[col] = col === 'views' ? JSON.parse(p[+n - 1]) : p[+n - 1];
    return { rows: [{ ...l, has_password: !!l.password_hash }] };
  }
  if (/FROM scripts WHERE share_token = \$1/.test(s)) return { rows: mem.scripts.filter(x => x.share_token === p[0]) };
  if (/^SELECT \* FROM scripts WHERE id = \$1/.test(s)) return { rows: mem.scripts.filter(x => x.id === p[0]) };
  if (/FROM scripts s LEFT JOIN productions p .* WHERE s.id = \$1/.test(s)) return { rows: mem.scripts.filter(x => x.id === p[0]).map(x => ({ ...x, project_name: null, stage: null, brand_name: 'Test Brand' })) };
  if (/FROM scripts WHERE id = \$1 AND \(\$2::text IS NULL OR brand_id = \$2\)/.test(s)) return { rows: mem.scripts.filter(x => x.id === p[0] && (!p[1] || x.brand_id === p[1])) };
  if (/MAX\(version_number\)::int AS number/.test(s)) { const v = mem.versions.filter(x => x.script_id === p[0]); return { rows: [{ number: v.length ? Math.max(...v.map(x => x.version_number)) : null, at: null }] }; }
  if (/COALESCE\(MAX\(version_number\), 0\) \+ 1 AS next/.test(s)) { const v = mem.versions.filter(x => x.script_id === p[0]); return { rows: [{ next: (v.length ? Math.max(...v.map(x => x.version_number)) : 0) + 1 }] }; }
  if (/^INSERT INTO script_versions/.test(s)) { const v = { id: p[0], script_id: p[1], version_number: p[2], scenes: JSON.parse(p[3]), change_summary: p[6] }; mem.versions.push(v); return { rows: [v] }; }
  if (/^UPDATE scripts SET scenes = \$1/.test(s)) { const x = mem.scripts.find(y => y.id === p[p.length - 1]); x.scenes = JSON.parse(p[0]); return { rows: [{ ...x }] }; }
  if (/^UPDATE scripts SET status = \$1/.test(s)) { const x = mem.scripts.find(y => y.id === p[1]); x.status = p[0]; return { rows: [], rowCount: 1 }; }
  if (/^INSERT INTO script_approvals/.test(s)) {
    const a = { id: p[0], script_id: p[1], link_id: p[2], link_label: p[3], decision: p[4], name: p[5], note: p[6], version_id: p[7], version_number: p[8], shoot_snapshot: p[9], created_at: new Date() };
    mem.approvals.push(a); return { rows: [a] };
  }
  if (/FROM script_approvals a LEFT JOIN script_versions v/.test(s)) {
    const a = mem.approvals.filter(x => x.script_id === p[0] && x.decision === 'approved').slice(-1)[0];
    return { rows: a ? [{ ...a, version_scenes: mem.versions.find(v => v.id === a.version_id)?.scenes || null }] : [] };
  }
  if (/FROM script_approvals WHERE script_id = \$1/.test(s)) return { rows: mem.approvals.filter(x => x.script_id === p[0]).reverse() };
  if (/^INSERT INTO script_comments/.test(s)) { const c = { id: p[0], script_id: p[1], sql: s, params: p }; mem.comments.push(c); return { rows: [c] }; }
  if (/^UPDATE script_share_opens/.test(s)) {
    const o = mem.opens.find(x => x.visit_id === p[0] && x.script_id === p[1]);
    if (!o) return { rows: [] };
    if (p[2] !== 'Anonymous') o.viewer_name = p[2];
    return { rows: [{ id: o.id }] };
  }
  if (/^INSERT INTO script_share_opens/.test(s)) { mem.opens.push({ id: p[0], script_id: p[1], link_id: p[2], visit_id: p[3], viewer_name: p[4], opened_at: new Date() }); return { rows: [], rowCount: 1 }; }
  if (/FROM script_share_opens WHERE script_id = \$1/.test(s)) return { rows: mem.opens.filter(o => o.script_id === p[0]).reverse() };
  if (/FROM settings WHERE brand_id/.test(s)) return { rows: [] };
  return { rows: [], rowCount: 0 };
};

// saving locks the script's row first (lib/scriptSaves.js, 30 Dec 2026)
db.connect = async () => ({
  release() {},
  query: async (sql, p = []) => {
    if (/^(BEGIN|COMMIT|ROLLBACK)/.test(sql)) return { rows: [] };
    if (/^SELECT save_log FROM scripts WHERE id = \$1 FOR UPDATE/.test(sql)) return { rows: mem.scripts.filter(x => x.id === p[0]).map(x => ({ save_log: x.save_log })) };
    return db.query(sql, p);
  },
});

const sent = [];
notifyStore.notify = async (args) => { sent.push(args); return args.userIds.length; };

async function addLink(fields = {}) {
  const { link } = await S.createLink(script(), { role: 'comment', ...fields }, { id: SHARER_ID, name: 'Tomer' });
  return mem.links.find(l => l.id === link.id);
}

// ── pure rules ──

test('roles: view reads, comment and suggest can decide, only edit edits', () => {
  assert.equal(S.can('view', 'view'), true);
  assert.equal(S.can('view', 'comment'), false);
  assert.equal(S.can('view', 'decide'), false);
  assert.equal(S.can('comment', 'decide'), true);
  assert.equal(S.can('comment', 'suggest'), false);
  assert.equal(S.can('suggest', 'suggest'), true);
  assert.equal(S.can('suggest', 'edit'), false);
  assert.equal(S.can('edit', 'edit'), true);
  assert.equal(S.can('hacker', 'comment'), false, 'unknown roles are view');
  assert.deepEqual(S.cleanViews(['play', 'table', 'nope']), ['table', 'play']);
  assert.deepEqual(S.cleanViews([]), ['table', 'storyboard', 'shoot', 'play']);
});

test('expiry: none, 7 / 30 days, a date (end of day), never in the past', () => {
  const now = new Date('2026-12-02T10:00:00Z');
  assert.equal(S.expiryFrom('none', now).at, null);
  assert.equal(S.expiryFrom(undefined, now).at, null);
  assert.equal(S.expiryFrom('7', now).at.toISOString(), '2026-12-09T10:00:00.000Z');
  assert.equal(S.expiryFrom(30, now).at.toISOString(), '2027-01-01T10:00:00.000Z');
  assert.equal(S.expiryFrom('2026-12-20', now).at.toISOString(), '2026-12-20T23:59:59.000Z');
  assert.match(S.expiryFrom('2026-11-01', now).error, /future/);
  assert.match(S.expiryFrom('soon', now).error, /date/);
  assert.match(S.expiryFrom('900', now).error, /365/);
  assert.equal(S.isExpired('2026-12-01T00:00:00Z', now), true);
  assert.equal(S.isExpired(null, now), false);
});

test('passwords are scrypt-hashed, never plain; unlock keys expire and die with a new password', async () => {
  const h = await S.hashPassword('lemon-tree');
  assert.match(h, /^scrypt\$16384\$8\$1\$/);
  assert.ok(!h.includes('lemon-tree'));
  assert.equal(await S.verifyPassword('lemon-tree', h), true);
  assert.equal(await S.verifyPassword('Lemon-tree', h), false);
  assert.equal(await S.verifyPassword('', h), false);
  assert.equal(await S.verifyPassword('lemon-tree', 'lemon-tree'), false, 'a plain stored value never matches');
  assert.match(S.passwordProblem('abc'), /at least 4/);

  const link = { token: 'tok_' + 'x'.repeat(20), password_hash: h };
  const now = Date.now();
  const { key } = S.makeKey(link, now);
  assert.equal(S.checkKey(link, key, now + 1000), true);
  assert.equal(S.checkKey(link, key, now + S.KEY_TTL_MS + 1000), false, 'expired');
  assert.equal(S.checkKey(link, key.slice(0, -2) + 'zz', now), false, 'tampered');
  assert.equal(S.checkKey({ ...link, password_hash: await S.hashPassword('new-one') }, key, now), false, 'new password');
  assert.equal(S.checkKey(link, null, now), false);
});

test('decisions: who may, what moves, a note is required to ask for changes, production is locked', () => {
  assert.equal(S.planDecision({ role: 'view', status: 'review', decision: 'approve' }).status, 403);
  const a = S.planDecision({ role: 'comment', status: 'review', decision: 'approve', name: '  Dana  ' });
  assert.equal(a.nextStatus, 'approved'); assert.equal(a.name, 'Dana'); assert.equal(a.decision, 'approved');
  assert.equal(S.planDecision({ role: 'suggest', status: 'draft', decision: 'changes', note: '  ' }).status, 400);
  const c = S.planDecision({ role: 'edit', status: 'approved', decision: 'changes', note: 'Shorter VO' });
  assert.equal(c.nextStatus, 'review'); assert.match(c.comment, /Shorter VO/); assert.equal(c.name, 'Anonymous');
  assert.equal(S.planDecision({ role: 'comment', status: 'production', decision: 'approve' }).status, 409);
  assert.equal(S.planDecision({ role: 'comment', status: 'review', decision: 'maybe' }).status, 400);
});

// ── the token check ──

test('the original link keeps working: its share_mode is its role, every view, its expiry', async () => {
  reset();
  const r = await S.resolveShare(LEGACY_TOKEN);
  assert.equal(r.ok, true); assert.equal(r.role, 'comment'); assert.equal(r.legacy, true);
  assert.deepEqual(r.views, ['table', 'storyboard', 'shoot', 'play']);
  script().share_mode = 'edit';
  assert.equal((await S.resolveShare(LEGACY_TOKEN)).role, 'edit');
  script().share_expires_at = '2020-01-01T00:00:00Z';
  assert.equal((await S.resolveShare(LEGACY_TOKEN)).code, 'expired');
  script().share_expires_at = null; script().share_mode = 'none';
  assert.equal((await S.resolveShare(LEGACY_TOKEN)).status, 404);
  assert.equal((await S.resolveShare('../../etc')).status, 404, 'odd tokens never reach the database');
});

test('new links: role, views, revoked, expired, password → key', async () => {
  reset();
  const l = await addLink({ role: 'suggest', views: ['storyboard', 'shoot'], label: 'Client' });
  let r = await S.resolveShare(l.token);
  assert.equal(r.ok, true); assert.equal(r.role, 'suggest'); assert.deepEqual(r.views, ['storyboard', 'shoot']); assert.equal(r.legacy, false);

  l.expires_at = new Date(Date.now() - 1000);
  assert.equal((await S.resolveShare(l.token)).code, 'expired');
  l.expires_at = null; l.revoked_at = new Date();
  assert.equal((await S.resolveShare(l.token)).code, 'revoked');

  const p = await addLink({ password: 'open-sesame' });
  assert.ok(p.password_hash && !p.password_hash.includes('open-sesame'));
  r = await S.resolveShare(p.token);
  assert.equal(r.status, 401); assert.equal(r.code, 'password_required');
  const { key } = S.makeKey(p);
  assert.equal((await S.resolveShare(p.token, { key })).ok, true);
});

test('what a viewer gets: no tokens, the effective role, Shoot Mode only when the link shows it', async () => {
  reset();
  const l = await addLink({ role: 'view', views: ['table'] });
  const r = await S.resolveShare(l.token);
  const out = S.publicScript({ ...script(), project_name: null }, r);
  assert.equal(out.share_token, undefined); assert.equal(out.created_by, undefined);
  assert.equal(out.share_mode, 'view'); assert.equal(out.share.role, 'view');
  assert.equal(out.shoot, null);
  const all = S.publicScript(script(), await S.resolveShare(LEGACY_TOKEN));
  assert.equal(all.shoot.shots.length, 1); assert.equal(all.shoot.script_hash, undefined, 'no job internals');
});

// ── approve / request changes with the stubbed database ──

test('Approve: a version is stamped, status approved, recorded with the link, a comment, the owner + sharer notified', async () => {
  reset(); sent.length = 0;
  const l = await addLink({ role: 'comment', label: 'Agency' });
  const r = await S.resolveShare(l.token);
  const out = await S.applyDecision(r, { decision: 'approve', name: 'Dana', note: 'Love it' });
  assert.equal(out.ok, true); assert.equal(out.status, 'approved');
  assert.equal(script().status, 'approved');
  assert.equal(mem.versions.length, 1);
  assert.match(mem.versions[0].change_summary, /Approved by Dana via “Agency” link/);
  assert.deepEqual(mem.versions[0].scenes, script().scenes);
  const a = mem.approvals[0];
  assert.equal(a.decision, 'approved'); assert.equal(a.name, 'Dana'); assert.equal(a.link_id, l.id); assert.equal(a.link_label, 'Agency');
  assert.equal(a.version_number, 1); assert.ok(a.shoot_snapshot, 'Shoot Mode is kept with the approval');
  assert.match(mem.comments[0].params[2], /Approved — Love it/);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].userIds.sort(), [OWNER_ID, SHARER_ID].sort());
  assert.equal(sent[0].type, 'status'); assert.match(sent[0].message, /Dana approved “Morning Ritual 30s” \(v1\)/);
  assert.equal(sent[0].link, `/scripts?script_id=${SCRIPT_ID}`);

  // the stamp the share page shows, and "changed since" once the script moves on
  let ex = await S.shareExtras(SCRIPT_ID, script());
  assert.equal(ex.approval.name, 'Dana'); assert.equal(ex.approval.version_number, 1); assert.equal(ex.approval.changed_since, false);
  assert.equal(ex.version.number, 1);
  ex = await S.shareExtras(SCRIPT_ID, { ...script(), scenes: [{ id: 's1', what_we_see: 'Changed' }] });
  assert.equal(ex.approval.changed_since, true);
  ex = await S.shareExtras(SCRIPT_ID, { ...script(), status: 'draft' });
  assert.equal(ex.approval, null, 'no stamp once it went back to draft');
});

test('Request changes: needs a note, back to review, the note lands as a comment, notified as a comment', async () => {
  reset(); sent.length = 0;
  script().status = 'approved';
  const r = await S.resolveShare(LEGACY_TOKEN);           // the original link (comment) can decide too
  const bad = await S.applyDecision(r, { decision: 'changes', name: 'Dana', note: '' });
  assert.equal(bad.status, 400); assert.equal(script().status, 'approved'); assert.equal(sent.length, 0);
  const out = await S.applyDecision(r, { decision: 'changes', name: 'Dana', note: 'Make the VO shorter' });
  assert.equal(out.status, 'review'); assert.equal(script().status, 'review');
  assert.equal(mem.versions.length, 0, 'no version for a change request');
  assert.equal(mem.approvals[0].decision, 'changes_requested'); assert.equal(mem.approvals[0].link_label, 'Original link');
  assert.match(mem.comments[0].params[2], /Changes requested: Make the VO shorter/);
  assert.equal(sent[0].type, 'comment'); assert.deepEqual(sent[0].userIds, [OWNER_ID]);

  script().share_mode = 'view';
  const viewOnly = await S.applyDecision(await S.resolveShare(LEGACY_TOKEN), { decision: 'approve', name: 'X' });
  assert.equal(viewOnly.status, 403); assert.equal(script().status, 'review');
});

test('suggestions: suggest links only, a real change, stored with from → to', async () => {
  reset(); sent.length = 0;
  const v = await S.addSuggestion(await S.resolveShare((await addLink({ role: 'comment' })).token), { scene_id: 's1', cell: 'what_we_see', text: 'x' });
  assert.equal(v.status, 403);
  const r = await S.resolveShare((await addLink({ role: 'suggest' })).token);
  assert.equal((await S.addSuggestion(r, { scene_id: 's1', cell: 'what_we_see', text: 'He wakes up.' })).status, 400, 'same text');
  assert.equal((await S.addSuggestion(r, { scene_id: 'nope', cell: 'what_we_see', text: 'New' })).status, 404);
  const ok = await S.addSuggestion(r, { scene_id: 's1', cell: 'what_we_see', text: 'He jolts awake.', name: 'Dana' });
  assert.equal(ok.ok, true);
  const sug = JSON.parse(mem.comments[0].params[7]);
  assert.deepEqual(sug, { scene_id: 's1', cell: 'what_we_see', from: 'He wakes up.', to: 'He jolts awake.', status: 'open' });
  assert.equal(sent.length, 1);
});

test('seen by: one row per visit, the typed name replaces Anonymous, no IP stored', async () => {
  reset();
  const l = await addLink({ role: 'view' });
  const r = await S.resolveShare(l.token);
  await S.logOpen(r, { name: '', visit: 'visit-1234abcd' });
  await S.logOpen(r, { name: 'Dana', visit: 'visit-1234abcd' });
  await S.logOpen(r, { name: 'Lior', visit: 'visit-9999abcd' });
  assert.equal(mem.opens.length, 2);
  assert.deepEqual(mem.opens.map(o => o.viewer_name).sort(), ['Dana', 'Lior']);
  assert.ok(mem.opens.every(o => !('ip' in o)));
  assert.equal(l.open_count, 2);
  const links = await S.listLinks(script());
  const mine = links.find(x => x.id === l.id);
  assert.equal(mine.seen_count, 2); assert.equal(mine.seen_by.length, 2);
  assert.equal(links[0].id, 'legacy', 'the original link is listed first while it is on');
  assert.equal(mine.password_hash, undefined, 'never sent to the dialog');
});

// ── the real routers ──

let base; let server;
test.before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/script-share', require('../src/routes/scriptsShare'));
  app.use('/api/scripts', require('../src/routes/scripts'));
  await new Promise(r => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(() => server.close());

const auth = { Authorization: `Bearer ${jwt.sign({ id: OWNER_ID, name: 'Tomer', role: 'Admin', brand_id: 'particle' }, process.env.JWT_SECRET)}` };
const call = (path, { method = 'GET', body, headers = {} } = {}) => fetch(base + path, {
  method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined,
}).then(async r => ({ status: r.status, body: await r.json().catch(() => null) }));

test('HTTP: make a password link, the page needs the password, unlock, read, approve', async (t) => {
  reset(); sent.length = 0;
  assert.equal((await call(`/script-share/manage/${SCRIPT_ID}/links`, { method: 'POST', body: { role: 'comment' } })).status, 401, 'signed-in only');
  const made = await call(`/script-share/manage/${SCRIPT_ID}/links`, { method: 'POST', headers: auth, body: { role: 'comment', expires: '7', password: 'lemon-tree', views: ['storyboard'], label: 'Client' } });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  assert.equal(made.body.link.has_password, true); assert.equal(made.body.link.password_hash, undefined);
  const token = made.body.link.token;

  let page = await call(`/scripts/share/${token}`);
  assert.equal(page.status, 401); assert.equal(page.body.code, 'password_required');
  assert.equal((await call(`/script-share/t/${token}/unlock`, { method: 'POST', body: { password: 'nope' } })).status, 401);
  const un = await call(`/script-share/t/${token}/unlock`, { method: 'POST', body: { password: 'lemon-tree' } });
  assert.equal(un.status, 200); assert.ok(un.body.key);
  const key = { 'X-Share-Key': un.body.key };

  page = await call(`/scripts/share/${token}`, { headers: key });
  assert.equal(page.status, 200, JSON.stringify(page.body));
  assert.equal(page.body.share_token, undefined, 'the original link’s token never leaks to a new link');
  assert.equal(page.body.share.role, 'comment'); assert.deepEqual(page.body.share.views, ['storyboard']);
  assert.equal(page.body.shoot, null, 'Shoot Mode not on this link');
  assert.equal(page.body.status_label, 'In review');

  assert.equal((await call(`/scripts/share/${token}/comments`, { headers: key })).status, 200);
  assert.equal((await call(`/scripts/share/${token}/voices`, { headers: key })).status, 404, 'voices are for edit links');
  assert.equal((await call(`/scripts/share/${token}`, { method: 'PUT', headers: key, body: { scenes: [] } })).status, 404, 'comment links can’t edit');

  assert.equal((await call(`/script-share/t/${token}/open`, { method: 'POST', headers: key, body: { name: 'Dana', visit: 'visit-abcdef12' } })).status, 200);
  // put away on 31 Dec 2026: closed for now, and working again the moment it's taken off the list
  const { PARTS } = require('../src/lib/archived');
  const off = await call(`/script-share/t/${token}/decision`, { method: 'POST', headers: key, body: { decision: 'approve', name: 'Dana' } });
  assert.equal(off.status, 410);
  PARTS.delete('script-approvals'); t.after(() => PARTS.add('script-approvals'));
  const dec = await call(`/script-share/t/${token}/decision`, { method: 'POST', headers: key, body: { decision: 'approve', name: 'Dana' } });
  assert.equal(dec.status, 200, JSON.stringify(dec.body)); assert.equal(dec.body.status, 'approved');
  page = await call(`/scripts/share/${token}`, { headers: key });
  assert.equal(page.body.approval.name, 'Dana'); assert.equal(page.body.version.number, 1);

  const list = await call(`/script-share/manage/${SCRIPT_ID}/links`, { headers: auth });
  const row = list.body.links.find(x => x.token === token);
  assert.equal(row.seen_by[0].name, 'Dana');
  const hist = await call(`/script-share/manage/${SCRIPT_ID}/approvals`, { headers: auth });
  assert.equal(hist.body.approvals[0].decision, 'approved');

  // revoke → the page says so
  assert.equal((await call(`/script-share/manage/links/${row.id}`, { method: 'DELETE', headers: auth })).status, 200);
  page = await call(`/scripts/share/${token}`, { headers: key });
  assert.equal(page.status, 410); assert.equal(page.body.code, 'revoked');
});

test('HTTP: the original link still opens, edits and refuses a bad mode', async () => {
  reset();
  script().share_mode = 'edit';
  const page = await call(`/scripts/share/${LEGACY_TOKEN}`);
  assert.equal(page.status, 200); assert.equal(page.body.share_mode, 'edit'); assert.equal(page.body.share.legacy, true);
  assert.equal(page.body.shoot.shots.length, 1, 'the original link shows every view');
  const put = await call(`/scripts/share/${LEGACY_TOKEN}`, { method: 'PUT', body: { scenes: [{ id: 's1', what_we_see: 'Edited' }] } });
  assert.equal(put.status, 200);
  assert.equal(put.body.scenes[0].what_we_see, 'Edited'); assert.ok(!('save_log' in put.body), 'who saved is not for link visitors');
  assert.equal((await call(`/scripts/${SCRIPT_ID}/share`, { method: 'POST', headers: auth, body: { share_mode: 'owner' } })).status, 400);
});
