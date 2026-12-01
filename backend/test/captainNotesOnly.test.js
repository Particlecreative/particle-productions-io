// Captain Caption — notes only, and corrections stick (Tomer's team, 1 Dec 2026: "he should only give notes without
// moving it out of review" · "he gives wrong notes and doesn't take it in when corrected"; then Tomer: "only for Aviad,
// Anton and Tom's requests — the rest should be autopilot").
//   cd backend && node --test test/captainNotesOnly.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
process.env.CAPTAIN_MONDAY_TOKEN ||= 'test-token';   // the status move checks the Captain's token is set (nothing is sent)

const { readReply, matcher } = require('../src/lib/captain/corrections');

// Requested By on the two test tickets: Anton (on the notes-only list) and someone who isn't
const ANTON = '41215707';
const REQUESTER = { '13600000001': { requester: 'Anton Shpakovskiy', requester_ids: [ANTON] }, '13600000002': { requester: 'Someone Else', requester_ids: ['99999999'] } };

test('a reply that only says it’s fixed is not a correction — anything else is (English and Hebrew)', () => {
  for (const t of ['Fixed', 'done 👍', 'תוקן', 'תוקן, תודה', 'סודר!', 'updated', 'ok']) assert.equal(readReply(t), 'fixed', t);
  for (const t of ['זה נכון, ככה כתוב בבריף', 'This is correct — it’s the brand name', '@Captain no, this is intentional', 'לא צריך נקודה פה', 'Gravité is spelled with the accent', 'fixed? no — the client asked for it this way, it stays like this on every size']) assert.equal(readReply(t), 'correction', t);
  assert.equal(readReply('   '), null);
});

test('a finding the team corrected is recognised when it comes back (same words, same kind)', () => {
  const corrected = matcher([{ type: 'spelling', found: 'Gravité', fix: 'Gravite' }, { type: 'punctuation', found: null, fix: 'Add a period' }]);
  assert.equal(corrected({ type: 'spelling', found: 'Gravité!', fix: 'Gravite' }), true);
  assert.equal(corrected({ type: 'punctuation', found: 'Shop now', fix: 'add a period.' }), true);
  assert.equal(corrected({ type: 'spelling', found: 'recieve', fix: 'receive' }), false);
  assert.equal(corrected({ type: 'grammar', found: 'Gravité', fix: 'x' }), false);   // another kind of note isn't the same note
});

// ── review(): with notes only (the default) he never touches the status ──
const db = require('../src/db');
const mondayPath = require.resolve('../src/lib/monday');
const mondayCalls = [];
require.cache[mondayPath] = { id: mondayPath, filename: mondayPath, loaded: true, exports: {
  mondayQuery: async (q) => { mondayCalls.push(q); return {}; }, boardMeta: async () => ({ statusMaps: { status: {} } }), statusValue: () => ({ index: 3 }),
  cached: async (k, ttl, fn) => fn(), activityLogs: async () => ({ events: [] }), fetchAllItems: async () => ({ items: [] }), normLabel: (s) => s,
} };
const capMondayPath = path.join(__dirname, '../src/lib/captain/monday.js');
require.cache[require.resolve(capMondayPath)] = { id: capMondayPath, filename: capMondayPath, loaded: true, exports: {
  readItem: async (id) => ({ id, board_id: '8036329818', name: 'Face Cream | Social Proof Statics | Meta | Search Bar', status: 'For Approval', brand: 'Particle', ...REQUESTER[id] }),
  status: async () => ({ user_id: '1' }), PREFIX: '🧑‍✈️ Captain Caption:',
} };
const designPath = path.join(__dirname, '../src/lib/captain/design.js');
require.cache[require.resolve(designPath)] = { id: designPath, filename: designPath, loaded: true, exports: { runDesignJob: async () => ({ results: [{ label: 'Search Bar', status: 'issues', check_id: '00000000-0000-0000-0000-000000000001' }] }) } };
const configPath = path.join(__dirname, '../src/lib/captain/config.js');
const realConfig = require(configPath);
let saved = { autopilot: { mode: 'live' } };
require.cache[require.resolve(configPath)].exports = { ...realConfig, getConfig: async () => ({ ...realConfig.DEFAULTS, autopilot: { ...realConfig.DEFAULTS.autopilot, ...saved.autopilot } }) };
const events = [];
db.query = async (sql) => {
  const s = String(sql);
  if (/INSERT INTO captain_events/.test(s)) { events.push(s); return { rows: [] }; }
  if (/SELECT rounds, last FROM captain_autopilot/.test(s)) return { rows: [{ rounds: 1, last: { to: 'Fixes Round' } }] };
  if (/SELECT id, status, asset->>'previous_check'/.test(s)) return { rows: [{ id: '00000000-0000-0000-0000-000000000001', status: 'issues', prev: null }] };
  if (/COUNT\(\*\) FILTER \(WHERE i.severity = 'must_fix'\)/.test(s)) return { rows: [{ must_fix: 1, notes: 0, unposted: 0 }] };
  return { rows: [], rowCount: 0 };
};
const autopilot = require('../src/lib/captain/autopilot');

const moves = () => mondayCalls.filter(q => /change_column_value/.test(q)).length;
const reviewOf = (item_id) => autopilot.review({ discipline: 'design', board_id: '8036329818', item_id, status: 'For Approval', event_at: Date.now() });

test('who gets notes only: Aviad, Anton and Tom by default, matched by Monday id (or by name)', () => {
  assert.equal(realConfig.DEFAULTS.autopilot.notes_only, false);
  assert.deepEqual(realConfig.DEFAULTS.autopilot.notes_only_for.map(p => p.name), ['Aviad Eilam', 'Anton Shpakovskiy', 'Tom Tabaritzi']);
  const list = realConfig.DEFAULTS.autopilot.notes_only_for;
  assert.equal(autopilot.notesOnlyFor({ requester_ids: [ANTON] }, list), 'Anton Shpakovskiy');
  assert.equal(autopilot.notesOnlyFor({ requester: 'Lilian Krumholz, Tom Tabaritzi', requester_ids: [] }, list), 'Tom Tabaritzi');
  assert.equal(autopilot.notesOnlyFor({ requester: 'Tomer Wilf Lezmy', requester_ids: ['60980766'] }, list), null);   // Tom ≠ Tomer
  assert.equal(autopilot.notesOnlyFor({ requester: null, requester_ids: [] }, list), null);
});

test('a ticket Anton requested: a must-fix is left as a note — it stays in For Approval', async () => {
  const before = moves();
  const r = await reviewOf('13600000001');
  assert.equal(r.to, null);
  assert.equal(r.notes_only, true);
  assert.equal(r.requested_by, 'Anton Shpakovskiy');
  assert.equal(r.would_move_to, 'Fixes Round');
  assert.equal(moves(), before);
});

test('anyone else’s ticket: autopilot as before — moved to Fixes Round', async () => {
  const before = moves();
  const r = await reviewOf('13600000002');
  assert.equal(r.to, 'Fixes Round');
  assert.equal(moves(), before + 1);
});

test('“notes only on every ticket” switched on: nobody’s ticket moves', async () => {
  saved = { autopilot: { mode: 'live', notes_only: true } };
  const before = moves();
  const r = await reviewOf('13600000002');
  assert.equal(r.to, null);
  assert.equal(r.notes_only, true);
  assert.equal(moves(), before);
});

test('the list saved from Settings is cleaned (ids only, no repeats)', async () => {
  let stored = null;
  const realQuery = db.query;
  db.query = async (sql, params) => {
    if (/UPDATE settings SET captain_config/.test(sql)) { stored = JSON.parse(params[0]); return { rows: [] }; }
    if (/SELECT captain_config FROM settings/.test(sql)) return { rows: [{ captain_config: stored || {} }] };
    return realQuery(sql, params);
  };
  await realConfig.saveConfig({ autopilot: { mode: 'live', first_clean_to: 'Approved', notes_only: 'yes', notes_only_for: [{ id: ANTON, name: 'Anton Shpakovskiy' }, { id: ANTON, name: 'again' }, { id: 'drop table', name: 'x' }, null] } });
  db.query = realQuery;
  assert.equal(stored.autopilot.notes_only, false);
  assert.deepEqual(stored.autopilot.notes_only_for, [{ id: ANTON, name: 'Anton Shpakovskiy' }]);
});
