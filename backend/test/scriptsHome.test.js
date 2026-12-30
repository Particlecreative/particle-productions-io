// Scripts, day to day (1 Dec 2026): the home cards' list shaping, the on-set shooting order / progress / offline tick
// queue (src/components/scripts/set/setLogic.js), tick merging, the hand-off text, results, and the /api/scripts-home
// router end to end on a fake database (nothing reaches Monday, AfterLife or Postgres).
//   cd backend && node --test test/scriptsHome.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/lib/liveUser').setLookup(() => ({ active: true }));   // everyone here has a working account
const path = require('path');
const { pathToFileURL } = require('url');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-scripts-home';
const H = require('../src/lib/scriptsHome');
const setLogic = () => import(pathToFileURL(path.join(__dirname, '../../src/components/scripts/set/setLogic.js')).href);

const ID = '11111111-1111-4111-8111-111111111111';
const baseRow = {
  id: ID, title: 'Mirror Test', status: 'approved', production_id: 'PRD26-01', created_by: 'u1', created_by_name: 'Dana',
  created_at: '2026-11-20T10:00:00Z', updated_at: '2026-11-30T10:00:00Z', project_name: 'Mirror 2026', product_type: ['Face Cream'],
  scene_count: 3, open_comments: 2, scene_frame: 'https://img.example/a.jpg',
  scene_timing: [['5s', 0], ['', 26], ['', 0]],
  shoot_counts: null, shoot_status: null, shoot_product: null, setup_count: 0, handed_off_at: null, ad_links: null,
};

// ── list shaping ──
test('cards: a row becomes a card — product from the production, length from the scenes, mine', () => {
  const c = H.shapeCard(baseRow, { userId: 'u1' });
  assert.equal(c.status, 'approved');
  assert.equal(c.product, 'Face Cream');
  assert.equal(c.owner, 'Dana');
  assert.equal(c.mine, true);
  assert.equal(c.frame, 'https://img.example/a.jpg');
  assert.equal(c.seconds, 5 + 12 + 4);          // "5s" · 26 VO words at 130 wpm → 12s · nothing → 4s
  assert.equal(c.shoot, null);
  assert.equal(c.results, null);
  assert.equal(H.shapeCard(baseRow, { userId: 'someone-else' }).mine, false);
  assert.equal(H.shapeCard({ ...baseRow, created_by: null }, { userId: null }).mine, false);
});

test('cards: Shoot Mode — the frame, the product, the length from the shots and the progress', () => {
  const c = H.shapeCard({
    ...baseRow, scene_frame: null, shoot_product: 'Gravité', shoot_status: 'ready', setup_count: 4,
    shoot_counts: { shots: 18, drawn: 12, done: 5, seconds: 41.5, frame: 'https://img.example/shot1.jpg' },
  });
  assert.equal(c.frame, 'https://img.example/shot1.jpg');
  assert.equal(c.product, 'Gravité');
  assert.equal(c.seconds, 42);
  assert.deepEqual(c.shoot, { status: 'ready', shots: 18, drawn: 12, done: 5, setups: 4 });
});

test('cards: odd data — unknown status → draft, data: frames never sent, a shoot still breaking down', () => {
  const c = H.shapeCard({ ...baseRow, status: 'weird', scene_frame: 'data:image/png;base64,AAAA', product_type: null, shoot_status: 'breaking' });
  assert.equal(c.status, 'draft');
  assert.equal(c.frame, null);
  assert.equal(c.product, null);
  assert.deepEqual(c.shoot, { status: 'breaking', shots: 0, drawn: 0, done: 0, setups: 0 });
  assert.equal(H.shapeCard({ ...baseRow, status: 'production' }).status, 'production');
});

test('cards: the list SQL never selects scenes or shot lists whole', () => {
  const sql = H.listSql('');
  assert.doesNotMatch(sql, /s\.scenes\s*,|s\.scenes\s+AS|s\.shoot\s*,|s\.shoot\s+AS/);
  assert.match(sql, /scene_frame/);
  assert.match(sql, /shoot_counts/);
});

test('scene seconds: the same rules as the editor', () => {
  assert.equal(H.sceneSeconds(['0:05-0:12', 0]), 7);
  assert.equal(H.sceneSeconds(['1:05', 0]), 65);
  assert.equal(H.sceneSeconds(['6 sec', 99]), 6);
  assert.equal(H.sceneSeconds(['', 3]), 2);     // a few words → at least 2s
  assert.equal(H.sceneSeconds(['', 0]), 4);
  assert.equal(H.sceneSeconds(['about five', 0]), 4);
});

test('results summary: spend, return, live, kinds', () => {
  assert.equal(H.summarizeResults([]), null);
  const s = H.summarizeResults([
    { kind: 'meta', ref: 'k1', snapshot: { spend: 1000, revenue: 2500, live: true }, snapshot_at: '2026-11-30T00:00:00Z' },
    { kind: 'meta', ref: 'k2', snapshot: { spend: 500, roas: 2 } },
    { kind: 'tv', ref: 'GR1', snapshot: { spend: 500, revenue: 250, orders: 5 }, snapshot_at: '2026-12-01T00:00:00Z' },
    { kind: 'tv', ref: 'GR2', snapshot: null },
  ]);
  assert.equal(s.count, 4);
  assert.deepEqual(s.kinds, ['meta', 'tv']);
  assert.equal(s.spend, 2000);
  assert.equal(s.revenue, 3750);
  assert.equal(s.roas, 1.88);
  assert.equal(s.live, true);
  assert.equal(s.at, '2026-12-01T00:00:00Z');
  assert.equal(H.summarizeResults([{ kind: 'tv', ref: 'X', snapshot: null }]).spend, null);
});

// ── ticks ──
test('ticks: last write wins by when the tick was made, a late queued tick never undoes a newer one', () => {
  const now = '2026-12-01T12:00:00.000Z';
  const shotIds = new Set(['s1', 's2', 's3']);
  const cur = { s1: { done: true, at: '2026-12-01T11:50:00.000Z' } };
  const r = H.mergeTicks(cur, [
    { shot_id: 's1', done: false, at: '2026-12-01T11:40:00.000Z' },   // older than the saved tick → ignored
    { shot_id: 's2', done: true, at: '2026-12-01T11:55:00.000Z' },
    { shot_id: 'nope', done: true },                                  // not a shot any more
    { shot_id: '../x', done: true },                                  // not an id
  ], { by: 'Dana', now, shotIds });
  assert.deepEqual(r.applied, ['s2']);
  assert.equal(r.ticks.s1.done, true);
  assert.deepEqual(r.ticks.s2, { done: true, at: '2026-12-01T11:55:00.000Z', by: 'Dana' });
  assert.equal(r.ticks.nope, undefined);
  assert.equal(cur.s2, undefined, 'the saved object is not changed in place');
});

test('ticks: a phone clock far ahead is capped to the server time, a missing time is now', () => {
  const now = '2026-12-01T12:00:00.000Z';
  const r = H.mergeTicks(null, [{ shot_id: 's1', done: true, at: '2027-01-01T00:00:00Z' }, { shot_id: 's2', done: true }], { now });
  assert.equal(r.ticks.s1.at, now);
  assert.equal(r.ticks.s2.at, now);
  // and a later untick wins over that capped tick
  const r2 = H.mergeTicks(r.ticks, [{ shot_id: 's1', done: false, at: '2026-12-01T12:01:00.000Z' }], { now: '2026-12-01T12:01:30.000Z' });
  assert.equal(r2.ticks.s1.done, false);
});

test('on set view: the plan without picture prompts, frames kept, ticks passed through', () => {
  const v = H.setView({
    id: ID, title: 'T', status: 'approved', production_id: null,
    shoot: { status: 'ready', setups: [{ id: 'A', location: 'Bathroom', minutes: 30 }], cast: [{ name: 'Dan', description: '30s' }],
      shots: [{ id: 's1', code: '1A', setup: 'A', frame_prompt: 'secret words', frame: { url: 'https://img.example/1.jpg', prompt: 'p', engine: 'x' } }, { id: 's2', code: '1B', frame: { url: 'javascript:alert(1)' } }, null] },
    set_ticks: { s1: { done: true, at: 'x' } },
  });
  assert.equal(v.shoot.shots.length, 2);
  assert.equal(v.shoot.shots[0].frame_prompt, undefined);
  assert.deepEqual(v.shoot.shots[0].frame, { url: 'https://img.example/1.jpg' });
  assert.equal(v.shoot.shots[1].frame, null);
  assert.equal(v.shoot.shots[1].order, 1);
  assert.equal(v.ticks.s1.done, true);
  assert.equal(v.shoot.enabled, true);
  assert.equal(H.setView({ id: ID, shoot: null }).shoot.shots.length, 0);
});

// ── on set (the page's own logic) ──
const plan = {
  setups: [{ id: 'B', location: 'Kitchen', minutes: 60 }, { id: 'A', location: 'Bathroom', minutes: 40 }, { id: 'P', location: 'Packshot table', minutes: 20 }],
  shots: [
    { id: 's1', order: 0, code: '1A', setup: 'A' }, { id: 's2', order: 1, code: '1B', setup: 'A' },
    { id: 's3', order: 2, code: '2A', setup: 'B' }, { id: 's4', order: 3, code: '2B', setup: 'B' },
    { id: 's5', order: 4, code: '3A', setup: 'P' }, { id: 's6', order: 5, code: '3B', setup: 'Z' },
  ],
};

test('shooting order: set-ups in the planned order, story order inside, unknown set-ups last', async () => {
  const L = await setLogic();
  const g = L.shootingOrder(plan, {});
  assert.deepEqual(g.map(x => x.id), ['B', 'A', 'P', L.OTHER]);
  assert.deepEqual(g[0].shots.map(s => s.code), ['2A', '2B']);
  assert.deepEqual(g[1].shots.map(s => s.code), ['1A', '1B']);
  assert.equal(g[3].shots[0].id, 's6');
  // no set-ups at all → one group with every shot
  const flat = L.shootingOrder({ shots: plan.shots }, {});
  assert.equal(flat.length, 1);
  assert.equal(flat[0].total, 6);
  assert.deepEqual(L.shootingOrder({}, {}), []);
});

test('progress and the next shot follow the ticks and the unsaved queue', async () => {
  const L = await setLogic();
  const ticks = { s3: { done: true, at: '2026-12-01T10:00:00Z' }, s4: { done: true, at: '2026-12-01T10:05:00Z' } };
  let g = L.shootingOrder(plan, ticks);
  let p = L.progressOf(g);
  assert.deepEqual({ done: p.done, total: p.total, pct: p.pct }, { done: 2, total: 6, pct: 33 });
  assert.equal(p.minutesLeft, 40 + 20);           // Kitchen is finished
  assert.equal(L.nextShot(g, ticks).shot.id, 's1');
  // a queued (offline) tick counts straight away
  const queue = L.enqueueTick([], { shot_id: 's1', done: true, at: '2026-12-01T10:10:00Z' });
  g = L.shootingOrder(plan, ticks, queue);
  assert.equal(L.progressOf(g).done, 3);
  assert.equal(L.nextShot(g, ticks, queue).shot.id, 's2');
  assert.equal(L.effectiveTicks(ticks, queue).s1.pending, true);
  // a queued untick that's older than the saved tick loses
  const stale = L.enqueueTick([], { shot_id: 's4', done: false, at: '2026-12-01T09:00:00Z' });
  assert.equal(L.isDone('s4', ticks, stale), true);
  // all done
  const all = Object.fromEntries(plan.shots.map(s => [s.id, { done: true, at: 'z' }]));
  const ga = L.shootingOrder(plan, all);
  assert.equal(L.progressOf(ga).finished, true);
  assert.equal(L.nextShot(ga, all), null);
});

test('offline queue: one entry per shot, acks keep a re-tick made while saving, backoff, storage', async () => {
  const L = await setLogic();
  let q = L.enqueueTick([], { shot_id: 's1', done: true, at: 't1' });
  q = L.enqueueTick(q, { shot_id: 's2', done: true, at: 't2' });
  q = L.enqueueTick(q, { shot_id: 's1', done: false, at: 't3' });   // the same shot again → replaced
  assert.deepEqual(q, [{ shot_id: 's2', done: true, at: 't2' }, { shot_id: 's1', done: false, at: 't3' }]);
  const sent = [...q];
  q = L.enqueueTick(q, { shot_id: 's2', done: false, at: 't4' });   // ticked again while the save was in flight
  q = L.ackTicks(q, sent);
  assert.deepEqual(q, [{ shot_id: 's2', done: false, at: 't4' }]);
  assert.deepEqual(L.enqueueTick(q, null), q);
  assert.deepEqual([1, 2, 3, 6, 10].map(L.retryDelay), [2000, 4000, 8000, 60000, 60000]);
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  const key = L.queueKey('abc');
  L.saveQueue(storage, key, q);
  assert.deepEqual(L.loadQueue(storage, key), q);
  L.saveQueue(storage, key, []);
  assert.equal(mem.has(key), false);
  mem.set(key, '{not json');
  assert.deepEqual(L.loadQueue(storage, key), []);
  const broken = { getItem: () => { throw new Error('private window'); }, setItem: () => { throw new Error('full'); }, removeItem: () => {} };
  assert.deepEqual(L.loadQueue(broken, key), []);
  assert.doesNotThrow(() => L.saveQueue(broken, key, q));
});

// ── the home's filters (src/components/scripts/home/homeFilters.js) ──
const homeFilters = () => import(pathToFileURL(path.join(__dirname, '../../src/components/scripts/home/homeFilters.js')).href);
const cardsFx = [
  { id: '1', title: 'Mirror Test', status: 'approved', product: 'Face Cream', production_id: 'P1', project_name: 'Mirror 2026', owner: 'Dana', mine: true, created_at: '2026-11-01', updated_at: '2026-11-30' },
  { id: '2', title: 'Barber Chair', status: 'draft', product: 'Anti-Gray', production_id: null, owner: 'Omer', mine: false, created_at: '2026-11-20', updated_at: '2026-11-21' },
  { id: '3', title: 'Gravité Lineup', status: 'production', product: 'Gravité', production_id: 'P2', project_name: 'Lineup', owner: 'Dana', mine: true, created_at: '2026-10-01', updated_at: '2026-12-01' },
  { id: '4', title: 'Old one', status: 'archived', product: 'Face Cream', production_id: 'P1', project_name: 'Mirror 2026', owner: 'Omer', mine: false, created_at: '2025-01-01', updated_at: '2025-01-02' },
];

test('home filters: status tabs (All leaves archived out), product, production, owner, mine, search', async () => {
  const F = await homeFilters();
  const ids = (f) => F.filterCards(cardsFx, { ...F.DEFAULT_FILTERS, ...f }).map(c => c.id);
  assert.deepEqual(ids({}), ['1', '2', '3']);
  assert.deepEqual(ids({ status: 'archived' }), ['4']);
  assert.deepEqual(ids({ status: 'production' }), ['3']);
  assert.deepEqual(ids({ product: 'Face Cream' }), ['1']);
  assert.deepEqual(ids({ production: 'none' }), ['2']);
  assert.deepEqual(ids({ production: 'P2' }), ['3']);
  assert.deepEqual(ids({ owner: 'Omer' }), ['2']);
  assert.deepEqual(ids({ mine: true }), ['1', '3']);
  assert.deepEqual(ids({ q: 'gravite' }), ['3']);            // accents don't matter
  assert.deepEqual(ids({ q: 'mirror dana' }), ['1']);        // every word, anywhere
});

test('home filters: sort, group by production, facets', async () => {
  const F = await homeFilters();
  assert.deepEqual(F.sortCards(cardsFx, 'updated').map(c => c.id), ['3', '1', '2', '4']);
  assert.deepEqual(F.sortCards(cardsFx, 'created').map(c => c.id), ['2', '1', '3', '4']);
  assert.deepEqual(F.sortCards(cardsFx, 'title').map(c => c.title), ['Barber Chair', 'Gravité Lineup', 'Mirror Test', 'Old one']);
  const g = F.groupCards(cardsFx);
  assert.deepEqual(g.map(x => x.id), ['P2', 'P1', null]);     // most recent first, no production last
  assert.equal(g[2].name, 'No production');
  const fa = F.facets(cardsFx);
  assert.deepEqual(fa.counts, { all: 3, draft: 1, review: 0, approved: 1, production: 1, archived: 1 });
  assert.deepEqual(fa.products, ['Anti-Gray', 'Face Cream', 'Gravité']);
  assert.deepEqual(fa.owners, ['Dana', 'Omer']);
  assert.deepEqual(fa.productions.map(p => p.id), ['P2', 'P1']);
});

// ── hand-off ──
test('Monday item from a pasted link or a number', () => {
  assert.equal(H.parseMondayItem('https://example.monday.com/boards/123/pulses/9876543210'), '9876543210');
  assert.equal(H.parseMondayItem('https://example.monday.com/boards/123/pulses/9876543210?x=1'), '9876543210');
  assert.equal(H.parseMondayItem('https://example.monday.com/boards/123?itemId=55555555'), '55555555');
  assert.equal(H.parseMondayItem(' 1234567 '), '1234567');
  assert.equal(H.parseMondayItem('#1234567'), '1234567');
  assert.equal(H.parseMondayItem('12'), null);
  assert.equal(H.parseMondayItem('hello'), null);
  assert.equal(H.parseMondayItem(null), null);
});

test('hand-off text: production, product, length, the shoot plan by set-up and the links', () => {
  const card = H.shapeCard(baseRow);
  const t = H.handoffSummary({
    card, origin: 'https://cp.example',
    shoot: { setups: [{ id: 'A', location: 'Bathroom mirror', minutes: 90 }, { id: 'B', location: 'Packshot', minutes: 30 }],
      shots: [{ id: '1', setup: 'A' }, { id: '2', setup: 'A' }, { id: '3', setup: 'B' }], cast: [{ name: 'Dan' }, { name: 'Maya' }] },
    note: 'Call time 7:00',
  });
  assert.match(t, /^Script approved → in production: "Mirror Test"/);
  assert.match(t, /Production: Mirror 2026 \(PRD26-01\)/);
  assert.match(t, /Product: Face Cream/);
  assert.match(t, /Length: ~21s · 3 scenes/);
  assert.match(t, /Shoot plan: 3 shots in 2 set-ups \(~2h\)/);
  assert.match(t, / {2}A · Bathroom mirror — 2 shots, ~1h 30m/);
  assert.match(t, /Cast: Dan, Maya/);
  assert.match(t, /Call time 7:00/);
  assert.match(t, new RegExp(`Script: https://cp.example/scripts\\?script_id=${ID}`));
  assert.match(t, new RegExp(`Shot list on set: https://cp.example/scripts/${ID}/set`));
  const noShoot = H.handoffSummary({ card, origin: '' });
  assert.doesNotMatch(noShoot, /Shoot plan|Shot list/);
  assert.ok(H.handoffSummary({ card: { ...card, title: 'x'.repeat(9000) }, note: 'y'.repeat(9000) }).length <= 4500);
});

test('hand-off log: newest first, at most 30', () => {
  let h = { monday_item_id: '1' };
  for (let i = 0; i < 35; i++) h = H.logEntry(h, `step${i}`, { by: 'Dana', now: `2026-12-01T10:${String(i).padStart(2, '0')}:00Z` });
  assert.equal(h.log.length, 30);
  assert.equal(h.log[0].step, 'step34');
  assert.equal(h.monday_item_id, '1');
});

// ── results ──
test('Meta snapshot and search, TV snapshot', () => {
  const c = { key: 'k1', ad_id: '120211', label: 'Face Cream · Wife reacts', product: 'Face Cream', campaign: 'UGC', live: true,
    lifetime: { spend: 4000, revenue: 9000, roas: 2.25 }, d7: { spend: 700, roas: 2.1 }, d28: { cpa: 41.2, purchases: 90 } };
  const s = H.metaSnapshot(c);
  assert.deepEqual([s.spend, s.revenue, s.roas, s.spend_7, s.cpa, s.live], [4000, 9000, 2.25, 700, 41.2, true]);
  assert.equal(H.metaSnapshot({ d28: { spend: 100, roas: 3 } }).revenue, 300);
  const found = H.searchMeta([c, { key: 'k2', label: 'Gravité lineup', product: 'Gravité', live: false }, { label: 'no key' }], 'wife face');
  assert.deepEqual(found.map(f => f.ref), ['k1']);
  assert.equal(found[0].kind, 'meta');
  assert.equal(H.searchMeta([c], 'gravite').length, 0);
  assert.equal(H.searchMeta([{ key: 'k3', label: 'Gravité serum' }], 'gravite').length, 1);   // accents don't matter
  const tv = H.tvSnapshot({ name: 'Blindfold', spend: '1500', orders: '12', revenue: '1000', spend_7: '1000', first: '2026-11-02', last: '2026-11-30' }, { today: '2026-12-01' });
  assert.deepEqual([tv.spend, tv.orders, tv.roas, tv.cpo, tv.live], [1500, 12, 0.67, 125, true]);
  assert.equal(H.tvSnapshot({ last: '2026-10-01' }, { today: '2026-12-01' }).live, false);
  const links = H.upsertLink([{ kind: 'tv', ref: 'A', label: 'old' }], { kind: 'tv', ref: 'A', label: 'new' });
  assert.deepEqual(links, [{ kind: 'tv', ref: 'A', label: 'new' }]);
});

// ── the router, end to end on a fake database ──
const db = require('../src/db');
const store = {
  script: {
    id: ID, brand_id: 'particle', title: 'Mirror Test', status: 'approved', production_id: null, scenes: [], handoff: null, ad_links: null,
    shoot: { setups: [{ id: 'A', location: 'Bathroom', minutes: 30 }], shots: [{ id: 's1', code: '1A', setup: 'A' }, { id: 's2', code: '1B', setup: 'A' }] },
    set_ticks: null,
  },
  updates: [],
};
const fakeQuery = async (sql, params = []) => {
  const s = String(sql);
  if (/^ALTER TABLE scripts/.test(s.trim())) return { rows: [] };
  if (/^(BEGIN|COMMIT|ROLLBACK)/.test(s.trim())) return { rows: [] };
  if (/FROM script_comments sc WHERE sc\.script_id = s\.id/.test(s)) return { rows: [{ ...baseRow, id: ID, status: store.script.status }] };
  if (/FOR UPDATE/.test(s)) return { rows: params[0] === ID ? [store.script] : [] };
  if (/^UPDATE scripts SET set_ticks/.test(s.trim())) { store.script.set_ticks = JSON.parse(params[1]); store.updates.push('ticks'); return { rows: [], rowCount: 1 }; }
  if (/UPDATE scripts SET status = 'production'/.test(s)) { store.script.status = 'production'; store.script.handoff = JSON.parse(params[1]); return { rows: [], rowCount: 1 }; }
  if (/^UPDATE scripts SET handoff/.test(s.trim())) { store.script.handoff = JSON.parse(params[1]); return { rows: [], rowCount: 1 }; }
  if (/^UPDATE scripts SET ad_links/.test(s.trim())) { store.script.ad_links = JSON.parse(params[1]); return { rows: [], rowCount: 1 }; }
  if (/FROM scripts s LEFT JOIN productions p ON p\.id = s\.production_id WHERE s\.id = \$1/.test(s)) {
    return { rows: params[0] === ID ? [{ ...store.script, _brand: store.script.brand_id, project_name: null }] : [] };
  }
  if (/user_monday/.test(s)) return { rows: [] };
  if (/onair_brain_air|onair_tv_airings/.test(s)) return { rows: [] };
  return { rows: [], rowCount: 0 };
};
db.query = fakeQuery;
db.connect = async () => ({ query: fakeQuery, release: () => {} });
// AfterLife never called: On Air's media is stubbed
require('../src/lib/onair/media').getMedia = async () => ({ connected: true, ready: true, creatives: [
  { key: 'k1', ad_id: '120211', label: 'Face Cream · Wife reacts', product: 'Face Cream', live: true, lifetime: { spend: 4000, revenue: 9000, roas: 2.25 }, d7: { spend: 700 } },
] });
// Monday never called: any write attempt fails the test
require('../src/lib/monday').mondayQuery = async () => { throw new Error('Monday must not be called in this test'); };

let base; let server;
const jwt = require('jsonwebtoken');
const tok = (role = 'Editor', extra = {}) => jwt.sign({ id: 'u1', name: 'Dana', role, brand_id: 'particle', brand_ids: ['particle'], ...extra }, process.env.JWT_SECRET);
const call = async (method, p, body, role = 'Editor') => {
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok(role)}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
};

test.before(async () => {
  const express = require('express');
  const app = express();
  app.use(express.json());
  app.use('/api/scripts-home', require('../src/routes/scriptsHome'));
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server?.close());

test('router: the cards, light', async () => {
  const r = await call('GET', '/api/scripts-home?brand_id=particle');
  assert.equal(r.status, 200);
  assert.equal(r.body.length, 1);
  assert.equal(r.body[0].title, 'Mirror Test');
  assert.equal(r.body[0].scenes, undefined);
  const anon = await fetch(`${base}/api/scripts-home`);
  assert.equal(anon.status, 401);
});

test('router: on set — the view, ticks saved, a bad id is 404, view-only can’t tick', async () => {
  const v = await call('GET', `/api/scripts-home/${ID}/set`);
  assert.equal(v.status, 200);
  assert.equal(v.body.shoot.shots.length, 2);
  const t = await call('POST', `/api/scripts-home/${ID}/ticks`, { ticks: [{ shot_id: 's1', done: true, at: new Date().toISOString() }, { shot_id: 'gone', done: true }] }, 'Studio');
  assert.equal(t.status, 200);
  assert.deepEqual(t.body.applied, ['s1']);
  assert.equal(store.script.set_ticks.s1.done, true);
  assert.equal(store.script.set_ticks.s1.by, 'Dana');
  assert.equal((await call('POST', '/api/scripts-home/not-a-uuid/ticks', { ticks: [] })).status, 404);
  assert.equal((await call('POST', `/api/scripts-home/${ID}/ticks`, { ticks: [] }, 'Viewer')).status, 403);
  assert.equal((await call('POST', `/api/scripts-home/${ID}/ticks`, {})).status, 400);
});

test('router: hand-off — every write needs confirm, Monday needs a linked item, the status moves last', async () => {
  assert.equal((await call('POST', `/api/scripts-home/${ID}/handoff/monday/post`, { text: 'hi' })).status, 400);
  const noItem = await call('POST', `/api/scripts-home/${ID}/handoff/monday/post`, { text: 'hi', confirm: true });
  assert.equal(noItem.status, 400);
  assert.match(noItem.body.error, /Link a Monday item first/);
  assert.equal((await call('POST', `/api/scripts-home/${ID}/handoff/attach`, { confirm: true })).status, 400);   // no production yet
  assert.equal((await call('POST', `/api/scripts-home/${ID}/handoff/complete`, { confirm: true }, 'Studio')).status, 403);
  assert.equal((await call('POST', `/api/scripts-home/${ID}/handoff/complete`, {})).status, 400);
  const done = await call('POST', `/api/scripts-home/${ID}/handoff/complete`, { confirm: true });
  assert.equal(done.status, 200);
  assert.equal(store.script.status, 'production');
  assert.ok(store.script.handoff.handed_off_at);
  assert.equal(store.script.handoff.log[0].step, 'in-production');
  store.script.status = 'draft';
  assert.equal((await call('POST', `/api/scripts-home/${ID}/handoff/complete`, { confirm: true })).status, 409);
});

test('router: results — search On Air, link, see the numbers, unlink', async () => {
  const s = await call('GET', '/api/scripts-home/results/search?kind=meta&q=wife');
  assert.equal(s.status, 200);
  assert.equal(s.body.results[0].ref, 'k1');
  const l = await call('POST', `/api/scripts-home/${ID}/results`, { kind: 'meta', ref: 'k1' });
  assert.equal(l.status, 200);
  assert.equal(l.body.summary.spend, 4000);
  assert.equal(store.script.ad_links[0].label, 'Face Cream · Wife reacts');
  const g = await call('GET', `/api/scripts-home/${ID}/results`);
  assert.equal(g.status, 200);
  assert.equal(g.body.links[0].fresh, true);
  assert.equal(g.body.summary.roas, 2.25);
  assert.equal((await call('POST', `/api/scripts-home/${ID}/results`, { kind: 'meta', ref: 'bad ref!' })).status, 400);
  const d = await call('DELETE', `/api/scripts-home/${ID}/results/meta/k1`);
  assert.equal(d.status, 200);
  assert.deepEqual(store.script.ad_links, []);
});
