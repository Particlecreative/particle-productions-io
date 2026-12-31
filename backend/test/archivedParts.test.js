// 31 Dec 2026 — the parts nobody uses are hidden for 30 days: gone from the screens, closed on the server, readable, kept.
//   cd backend && node --test test/archivedParts.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const back = require('../src/lib/archived');

const ROOT = path.join(__dirname, '../..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const files = (dir, out = []) => { for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) { const p = `${dir}/${e.name}`; if (e.isDirectory()) files(p, out); else if (/\.jsx?$/.test(e.name)) out.push(p); } return out; };

test('the two lists agree, and every hidden part is really asked about on a screen', async () => {
  const front = await import(path.join(ROOT, 'src/lib/archived.js'));
  assert.deepEqual([...front.ARCHIVED_FORMS].sort(), [...back.CLOSED].sort());
  assert.deepEqual([...front.ARCHIVED_ROLES].sort(), [...back.ROLES].sort());
  const only = [...front.ARCHIVED_PARTS].filter((p) => !back.PARTS.has(p));
  assert.deepEqual(only, ['receipts'], 'receipts are still written down when a bill is paid');
  assert.deepEqual([...back.PARTS].filter((p) => !front.ARCHIVED_PARTS.has(p)), []);
  const screens = files('src').filter((f) => f !== 'src/lib/archived.js' && f !== 'src/pages/Manual.jsx').map(read).join('\n');
  for (const p of front.ARCHIVED_PARTS) assert.ok(screens.includes(`shown('${p}')`), `${p} is on the list but no screen hides it`);
});

test('every closed part has its way in closed on the server', () => {
  const routes = files('backend/src/routes').map(read).join('\n');
  for (const p of back.PARTS) assert.ok(routes.includes(`closedPart('${p}'`) || routes.includes(`PARTS.has('${p}')`), p);
});

test('a closed part answers 410 in plain words; anything else passes', () => {
  const run = (mw) => { const o = { next: 0 }; const res = { status: (s) => { o.status = s; return res; }, json: (b) => { o.body = b; } }; mw({}, res, () => { o.next += 1; }); return o; };
  const no = run(back.closedPart('script-blocks'));
  assert.equal(no.status, 410); assert.equal(no.body.code, 'archived'); assert.match(no.body.error, /kept/); assert.equal(no.next, 0);
  assert.equal(run(back.closedPart('script-approvals', 'Leave a comment')).body.error, 'Leave a comment');
  assert.equal(run(back.closedPart('something-in-use')).next, 1);
});

test('roles: the four nobody has are not offered or given, and whoever has one keeps it', async () => {
  const { rolesFor } = await import(path.join(ROOT, 'src/lib/archived.js'));
  const all = ['Viewer', 'Growth', 'Creative', 'Brand', 'Studio', 'Editor', 'Admin', 'Accounting'];
  assert.deepEqual(rolesFor(all), ['Growth', 'Creative', 'Brand', 'Admin']);
  assert.deepEqual(rolesFor(all, 'Editor'), ['Growth', 'Creative', 'Brand', 'Editor', 'Admin']);
  for (const r of ['Growth', 'Creative', 'Brand', 'Admin', undefined, '']) assert.equal(back.roleRefused(r), null);
  assert.match(back.roleRefused('Editor'), /Pick Creative/);
  assert.equal(back.roleRefused('Editor', 'Editor'), null);
});

test('production Updates stay: the weekly report reads them', () => {
  assert.match(read('src/pages/ProductionBoard.jsx'), /activeTab === 'Updates'/);
  assert.match(read('src/components/dashboard/WeeklyView.jsx'), /getComments\(/);
});
