// Captain Caption — he only leaves notes (Tomer, 31 Dec 2026: "should only comment and not move any assignments between
// statuses"), and corrections stick (1 Dec 2026: "he gives wrong notes and doesn't take it in when corrected").
//   cd backend && node --test test/captainNotesOnly.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
process.env.CAPTAIN_MONDAY_TOKEN ||= 'test-token';   // nothing is sent

const { readReply, matcher } = require('../src/lib/captain/corrections');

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

// ── review(): he never touches the status ──
const db = require('../src/db');
const mondayPath = require.resolve('../src/lib/monday');
const mondayCalls = [];
require.cache[mondayPath] = { id: mondayPath, filename: mondayPath, loaded: true, exports: {
  mondayQuery: async (q) => { mondayCalls.push(q); return {}; }, boardMeta: async () => ({ statusMaps: { status: {} } }), statusValue: () => ({ index: 3 }),
  cached: async (k, ttl, fn) => fn(), activityLogs: async () => ({ events: [] }), fetchAllItems: async () => ({ items: [] }), normLabel: (s) => s,
} };
const capMondayPath = path.join(__dirname, '../src/lib/captain/monday.js');
require.cache[require.resolve(capMondayPath)] = { id: capMondayPath, filename: capMondayPath, loaded: true, exports: {
  readItem: async (id) => ({ id, board_id: '8036329818', name: 'Face Cream | Social Proof Statics | Meta | Search Bar', status: 'For Approval', brand: 'Particle' }),
  status: async () => ({ user_id: '1' }), PREFIX: '🧑‍✈️ Captain Caption:',
} };
const designPath = path.join(__dirname, '../src/lib/captain/design.js');
require.cache[require.resolve(designPath)] = { id: designPath, filename: designPath, loaded: true, exports: { runDesignJob: async () => ({ results: [{ label: 'Search Bar', status: 'issues', check_id: '00000000-0000-0000-0000-000000000001' }] }) } };
const configPath = path.join(__dirname, '../src/lib/captain/config.js');
const realConfig = require(configPath);
let saved = { autopilot: { mode: 'live' } };
require.cache[require.resolve(configPath)].exports = { ...realConfig, getConfig: async () => ({ ...realConfig.DEFAULTS, autopilot: { ...realConfig.DEFAULTS.autopilot, ...saved.autopilot } }) };
const events = [];
let mustFix = 1;
db.query = async (sql) => {
  const s = String(sql);
  if (/INSERT INTO captain_events/.test(s)) { events.push(s); return { rows: [] }; }
  if (/SELECT rounds, last FROM captain_autopilot/.test(s)) return { rows: [{ rounds: 1, last: { to: 'Fixes Round' } }] };
  if (/SELECT id, status, asset->>'previous_check'/.test(s)) return { rows: [{ id: '00000000-0000-0000-0000-000000000001', status: 'issues', prev: null }] };
  if (/COUNT\(\*\) FILTER \(WHERE i.severity = 'must_fix'\)/.test(s)) return { rows: [{ must_fix: mustFix, notes: 0, unposted: 0 }] };
  return { rows: [], rowCount: 0 };
};
const autopilot = require('../src/lib/captain/autopilot');

const reviewOf = (status = 'For Approval') => autopilot.review({ discipline: 'design', board_id: '8036329818', item_id: '13600000001', status, event_at: Date.now() });
const writes = () => mondayCalls.filter(q => /mutation/.test(q)).length;

test('must-fixes left, or all clean: he leaves his notes and the status stays, whatever is saved in Settings', async () => {
  for (const setting of [{}, { notes_only: false }, { notes_only: false, notes_only_for: [], first_clean_to: 'Approved', max_rounds: 9 }]) {
    saved = { autopilot: { mode: 'live', ...setting } };
    for (const [n, opinion] of [[1, 'Fixes Round'], [0, 'Approved']]) {
      mustFix = n;
      const r = await reviewOf();
      assert.equal(r.to, null); assert.equal(r.would_move_to, opinion); assert.equal(r.notes_only, true);
    }
  }
  assert.equal(writes(), 0);
});

test('nothing in the Captain’s code can change a column on Monday — comments and updates only', () => {
  const dir = path.join(__dirname, '../src/lib/captain');
  for (const f of require('fs').readdirSync(dir).filter(x => x.endsWith('.js'))) {
    const text = require('fs').readFileSync(path.join(dir, f), 'utf8');
    assert.ok(!/change_(simple_|multiple_)?column_values?|move_item_to|archive_item|delete_item/.test(text), f);
    for (const m of text.match(/mutation[^{]*\{\s*\w+/g) || []) assert.match(m, /\{\s*create_update$/, `${f}: ${m}`);
  }
});

test('saving the settings can’t turn moving back on, not even for an older version of CP', async () => {
  let stored = null;
  const realQuery = db.query;
  db.query = async (sql, params) => {
    if (/UPDATE settings SET captain_config/.test(sql)) { stored = JSON.parse(params[0]); return { rows: [] }; }
    if (/SELECT captain_config FROM settings/.test(sql)) return { rows: [{ captain_config: stored || { autopilot: { mode: 'live', notes_only: true } } }] };
    return realQuery(sql, params);
  };
  await realConfig.saveConfig({ autopilot: { mode: 'live', notes_only: false, notes_only_for: [{ id: '1', name: 'x' }] } });
  db.query = realQuery;
  assert.equal(stored.autopilot.notes_only, true); assert.equal(stored.autopilot.mode, 'live'); assert.equal('notes_only_for' in stored.autopilot, false);
});
