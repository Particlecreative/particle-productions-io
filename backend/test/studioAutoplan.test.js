// Studio planner — it suggests, a click changes Monday (31 Dec 2026).   cd backend && node --test test/studioAutoplan.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../src/lib/studio/autoplan');
const C = require('../src/lib/studio/capacity');

// Mon 16 Nov 2026 is a working day (Sun–Thu week); Fri 20 / Sat 21 are the weekend
const TODAY = '2026-11-16';
const task = (id, o = {}) => ({ id, board: o.board || 'design', name: o.name || `Task ${id}`, open: true, people: o.people || ['natalie'], status: { category: o.cat || 'queued', label: o.status || 'Pending' },
  timeline: o.tl === null ? null : (o.tl || { from: '2026-11-18', to: '2026-11-18' }), deadline: o.deadline || null, priority: o.priority ? { label: o.priority } : null, division: o.division || o.board || 'design' });

test('started early: Natalie works today on a design set for Wednesday → today, one day', () => {
  const p = A.planStart({ it: task('a', { tl: { from: '2026-11-18', to: '2026-11-20' } }), day: TODAY });
  assert.deepEqual({ from: p.from, to: p.to, len: p.len }, { from: TODAY, to: TODAY, len: 1 });
  assert.match(p.why, /started 2 working days early/);
});

test('video gets 2 working days now; a shorter plan stays short; started inside its planned days → nothing to suggest', () => {
  const v = A.planStart({ it: task('v', { board: 'video', tl: { from: '2026-11-16', to: '2026-11-22' } }), day: TODAY });
  assert.deepEqual([v.from, v.to], [TODAY, '2026-11-17']);
  assert.match(v.why, /planned for 5 working days, and a video takes 2 now/);
  assert.equal(A.planStart({ it: task('s', { board: 'video', tl: { from: TODAY, to: TODAY } }), day: TODAY }), null);
  assert.equal(A.planStart({ it: task('in', { board: 'video', tl: { from: '2026-11-15', to: '2026-11-16' } }), day: TODAY }), null);   // second of its two days
  const none = A.planStart({ it: task('n', { tl: null }), day: TODAY });
  assert.deepEqual([none.from, none.to, none.why], [TODAY, TODAY, 'started without dates']);
  // a Thursday start for a 2-day video runs into Sunday (the weekend is skipped)
  const thu = A.planStart({ it: task('t', { board: 'video', tl: null }), day: '2026-11-19' });
  assert.deepEqual([thu.from, thu.to], ['2026-11-19', '2026-11-22']);
  assert.equal(A.planStart({ it: task('late', { tl: { from: '2026-11-12', to: '2026-11-12' } }), day: TODAY }).why, 'started after its planned dates');
});

test('the suggested days go around their time off and never past the deadline', () => {
  const v = (o) => A.planStart({ it: task('v', { board: 'video', tl: null, ...o }), day: TODAY, out: [{ start: '2026-11-17', end: '2026-11-18' }] });
  assert.deepEqual([v().from, v().to], [TODAY, '2026-11-19']);                              // Tue + Wed off → today and Thursday
  assert.deepEqual([v({ deadline: '2026-11-18' }).to, v({ deadline: '2026-11-17' }).to], [TODAY, TODAY]);
  assert.equal(v({ deadline: '2026-11-10' }).to, '2026-11-19');                               // already late: the deadline can't help
});

test('a TV production keeps its length; it is the only thing on its days', () => {
  const tv = task('tv', { board: 'video', division: 'tv', name: 'Gravité TV Black Friday 30s Commercial', tl: { from: '2026-11-18', to: '2026-11-24' } });
  const p = A.planStart({ it: tv, day: TODAY });
  assert.equal(p.len, 5);
  assert.equal(C.isTvProduction(tv), true);
  assert.equal(C.isTvProduction({ ...tv, name: 'Heart Rate TV Commercial 30s Cut Down x2 Versions' }), false);
  assert.equal(C.isTvProduction({ ...tv, name: 'The Hunt Digital Versions' }), false);
  const load = C.loadByDay([{ ...tv, timeline: { from: TODAY, to: '2026-11-17' } }], 'natalie', 2);
  assert.equal(load[TODAY], 2);   // the whole day
});

test('over capacity → the low-priority task with the most slack moves to the first day with room; critical and due-soon stay', () => {
  // designer: 4 a day. Today: the started one + 4 waiting = 5
  const items = [
    task('started', { cat: 'in_progress', status: 'Working', tl: { from: TODAY, to: TODAY } }),
    task('crit', { tl: { from: TODAY, to: TODAY }, priority: 'Critical' }),
    task('soon', { tl: { from: TODAY, to: TODAY }, deadline: '2026-11-17' }),
    task('low', { tl: { from: TODAY, to: TODAY }, priority: 'Low', deadline: '2026-11-30' }),
    task('med', { tl: { from: TODAY, to: TODAY }, priority: 'Medium' }),
  ];
  const r = A.makeRoom({ person: 'natalie', items, cap: 4, today: TODAY, days: [TODAY], protect: new Set(['started']) });
  assert.equal(r.moves.length, 1);
  assert.equal(r.moves[0].it.id, 'low');
  assert.deepEqual(r.moves[0].after, { from: '2026-11-17', to: '2026-11-17' });
  assert.equal(C.loadByDay(items, 'natalie', 4)[TODAY], 4);
  assert.deepEqual(r.notes, []);
});

test('never past a deadline: when nothing can move in time, it stays and it is noted', () => {
  const full = (id, d) => task(id, { tl: { from: d, to: d } });
  const items = [
    task('started', { cat: 'in_progress', tl: { from: TODAY, to: TODAY } }),
    task('x', { tl: { from: TODAY, to: TODAY }, deadline: TODAY, priority: 'Low' }),   // due today → can't move
    full('a', TODAY), full('b', TODAY), full('c', TODAY),
    ...['2026-11-17', '2026-11-18', '2026-11-19'].flatMap(d => [full(`${d}1`, d), full(`${d}2`, d), full(`${d}3`, d), full(`${d}4`, d)]),
  ].map(t => (['a', 'b', 'c'].includes(t.id) ? { ...t, deadline: '2026-11-19' } : t));
  const r = A.makeRoom({ person: 'natalie', items, cap: 4, today: TODAY, days: [TODAY], protect: new Set(['started']) });
  assert.equal(r.moves.length, 0);
  assert.equal(r.notes.length, 1);
  assert.match(r.notes[0].why, /no room before its deadline/);
});

test('time off is skipped when finding room; started work never moves', () => {
  const items = [
    task('started', { cat: 'in_progress', tl: { from: TODAY, to: TODAY } }),
    task('w', { cat: 'in_progress', status: 'Working', tl: { from: TODAY, to: TODAY } }),
    task('q1', { tl: { from: TODAY, to: TODAY } }), task('q2', { tl: { from: TODAY, to: TODAY } }), task('q3', { tl: { from: TODAY, to: TODAY } }),
  ];
  const r = A.makeRoom({ person: 'natalie', items, cap: 4, today: TODAY, days: [TODAY], protect: new Set(['started']), out: [{ start: '2026-11-17', end: '2026-11-17' }] });
  assert.equal(r.moves.length, 1);
  assert.notEqual(r.moves[0].it.id, 'w');
  assert.deepEqual(r.moves[0].after, { from: '2026-11-18', to: '2026-11-18' });   // Tuesday is off
});

test('carry-overs from an earlier week don\'t count toward this week', () => {
  const load = C.loadByDay([task('old', { tl: { from: '2026-11-12', to: '2026-11-17' } })], 'natalie', 4);
  assert.equal(load['2026-11-12'] > 0, true);
  assert.equal(load[TODAY], undefined);
});

test('a task without a deadline waits at most 10 working days from the day it was first planned for', () => {
  const full = (id, d) => task(id, { tl: { from: d, to: d }, priority: 'Critical' });
  const next = Array.from({ length: 12 }, (_, i) => C.addWorkdays('2026-11-17', i));
  const items = (n) => [task('started', { cat: 'in_progress', tl: { from: TODAY, to: TODAY } }), task('free', { tl: { from: TODAY, to: TODAY } }), ...['a', 'b', 'c'].map(x => full(x, TODAY)),
    ...next.slice(0, n).flatMap(d => [1, 2, 3, 4].map(k => full(`${d}-${k}`, d)))];
  const go = (n, firstPlanned) => A.makeRoom({ person: 'natalie', items: items(n), cap: 4, today: TODAY, days: [TODAY], protect: new Set(['started']), firstPlanned });
  assert.equal(go(9).moves[0].after.from, next[9]);                                   // the 10th working day: still fine
  assert.equal(go(10).moves.length, 0);                                               // the 11th: too long
  assert.equal(go(5, { free: '2026-11-05' }).moves.length, 0);                        // it had already been pushed from 5 Nov
});

test('email tasks count in the load but are never moved', () => {
  const mail = (id) => ({ ...task(id, { tl: { from: TODAY, to: TODAY } }), board: 'retention', division: 'email' });
  const r = A.makeRoom({ person: 'natalie', cap: 4, today: TODAY, days: [TODAY], protect: new Set(['started']),
    items: [task('started', { cat: 'in_progress', tl: { from: TODAY, to: TODAY } }), mail('m1'), mail('m2'), mail('m3'), task('q', { tl: { from: TODAY, to: TODAY } })] });
  assert.deepEqual(r.moves.map(m => m.it.id), ['q']);
});

const AT = Date.parse(`${TODAY}T08:00:00Z`);
const ev = (id, a, z, at) => ({ pulse_id: id, at_ms: at, prev_raw: a && JSON.stringify(a), value_raw: JSON.stringify(z) });
test('whose change was it: a first date isn’t a change, and the old planner isn’t a person', () => {
  const d1 = { from: '2026-11-16', to: '2026-11-16' }, d2 = { from: '2026-11-18', to: '2026-11-18' };
  const m = A.humanMoves([ev('1', d1, d2, AT), ev('2', null, d2, AT), ev('3', d1, d2, AT), ev('4', d1, d1, AT), ev('5', d1, {}, AT)], [{ item_id: '3', after: d2, at: new Date(AT + 2000).toISOString() }]);
  assert.deepEqual(m, { 1: AT });
});

const busy = () => [task('go', { tl: { from: '2026-11-18', to: '2026-11-18' }, cat: 'in_progress' }), task('q1', { tl: { from: TODAY, to: TODAY }, priority: 'Low' }), ...['q2', 'q3', 'q4'].map(i => task(i, { tl: { from: TODAY, to: TODAY }, priority: 'High' }))];
const planOf = (o = {}) => { const items = o.items || busy(); return A.plan({ it: items[0], at_ms: AT, items, people: { natalie: { role: 'design', out: [] } }, today: TODAY, ...o }); };
test('one start → its own dates and the room it needs, as suggestions; a person’s change, a “no” and what’s already suggested stay', () => {
  const r = planOf();
  assert.deepEqual(r.map(x => [x.kind, x.it.id, x.after.from]), [['start', 'go', TODAY], ['room', 'q1', '2026-11-17']]);
  assert.deepEqual(r[0].before, { from: '2026-11-18', to: '2026-11-18' });
  assert.equal(r[1].why, 'too much on Mon 16 Nov');
  assert.equal(planOf({ moved: { q1: AT - 864e5 } })[1].it.id, 'q2');                  // someone moved q1 yesterday
  assert.equal(planOf({ moved: { q1: AT - 20 * 864e5 } })[1].it.id, 'q1');             // three weeks ago: fine
  assert.equal(planOf({ no: new Set(['q1']) })[1].it.id, 'q2');
  assert.deepEqual(planOf({ open: [{ item_id: 'q1', after: { from: '2026-11-18', to: '2026-11-18' } }] }).map(x => x.it.id), ['go']);   // that one is on its way out already
  assert.deepEqual(planOf({ moved: { go: AT + 60000 } }).map(x => x.kind), []);        // its dates were changed after it started
});
test('too much and nothing can move: said on the suggestion, never a message of its own', () => {
  const crit = (tl) => [task('go', { tl, cat: 'in_progress' }), ...['a', 'b', 'c', 'd'].map(i => task(i, { tl: { from: TODAY, to: TODAY }, priority: 'Critical' }))];
  const r = planOf({ items: crit({ from: '2026-11-18', to: '2026-11-18' }) });
  assert.equal(r.length, 1); assert.match(r[0].warn, /Still more than a full day on Mon 16 Nov/);
  assert.deepEqual(planOf({ items: crit({ from: TODAY, to: TODAY }) }), []);
});

test('a suggestion goes away when the task moved on, its dates changed, or the day is over', () => {
  const start = { kind: 'start', item_id: '1', before: { from: '2026-11-18', to: '2026-11-18' }, after: { from: TODAY, to: TODAY } };
  const room = { kind: 'room', item_id: '2', trigger_item: '1', day: TODAY, before: { from: TODAY, to: TODAY }, after: { from: '2026-11-17', to: '2026-11-17' } };
  const live = (o = {}) => ({ 1: { timeline: start.before, category: 'in_progress', label: 'Working', ...o[1] }, 2: { timeline: room.before, category: 'queued', label: 'Pending', ...o[2] } });
  assert.equal(A.stale(start, live(), TODAY), null); assert.equal(A.stale(room, live(), TODAY), null);
  assert.equal(A.stale(start, live({ 1: { category: 'review', label: 'Quality Check' } }), TODAY), 'it moved on to Quality Check');
  assert.equal(A.stale(start, live({ 1: { timeline: null } }), TODAY), 'its dates were changed since');
  assert.equal(A.stale(room, live({ 2: { timeline: { from: TODAY, to: '2026-11-17' } } }), TODAY), 'its dates were changed since');
  assert.equal(A.stale(room, live({ 1: { category: 'paused' } }), TODAY), 'the task that started isn’t being worked on now');
  assert.equal(A.stale(room, live({ 1: { category: 'review' } }), TODAY), null);       // done that day: the day was still used
  assert.equal(A.stale(room, live(), '2026-11-17'), 'those days are over');
  assert.equal(A.stale(room, { 1: live()[1] }, TODAY), 'it isn’t on the board any more');
});

// ── the click, with a stand-in database and Monday ──────────────────────────
const db = require('../src/db');
const monday = require('../src/lib/monday');
const W = require('../src/lib/creative/week');
const write = require('../src/lib/studio/write');
const people = require('../src/lib/notify/people');
const store = require('../src/lib/notify/store');
function world(t) {
  const today = C.nextWorkday(W.localDate(Date.now())), next = C.addWorkdays(today, 1), later = C.addWorkdays(today, 2);
  const one = (d) => ({ from: d, to: d });
  const st = { writes: [], logs: [], notes: [], refuse: false, rows: [
    { id: 1, group_key: 'g', kind: 'start', board: 'design', item_id: '11', item_name: 'Hero', person_id: '7', person_name: 'Natalie Demo', before: one(later), after: one(today), why: 'started early', trigger_item: '11', trigger_name: 'Hero', state: 'open', at: new Date() },
    { id: 2, group_key: 'g', kind: 'room', board: 'design', item_id: '12', item_name: 'Static', person_id: '7', person_name: 'Natalie Demo', before: one(today), after: one(next), day: today, why: 'too much', trigger_item: '11', trigger_name: 'Hero', state: 'open', at: new Date() },
  ], live: { 11: [later, 'Working'], 12: [today, 'Pending'] } };
  const keep = { q: db.query, items: monday.itemsByIds, up: write.updateTask, cp: people.cpUsersFor, n: store.notify };
  db.query = async (sql, p = []) => {
    const s = String(sql).replace(/\s+/g, ' ');
    const set = (r, state) => { r.state = state; };
    if (/SET state = 'applying'.*RETURNING/.test(s)) { const rows = st.rows.filter(r => p[0].includes(r.id) && r.state === 'open'); rows.forEach(r => set(r, 'applying')); return { rows: rows.map(r => ({ ...r })) }; }
    if (/SET state = 'open', decided_at = NULL/.test(s)) { st.rows.filter(r => [].concat(p[0]).includes(r.id)).forEach(r => set(r, 'open')); return { rows: [] }; }
    if (/SET state = \$2/.test(s)) { const r = st.rows.find(x => x.id === p[0]); r.state = p[1]; r.reason = p[3]; return { rows: [] }; }
    if (/SET state = 'dismissed'/.test(s)) { const rows = st.rows.filter(r => p[0].includes(r.id) && r.state === 'open'); rows.forEach(r => set(r, 'dismissed')); return { rows: [], rowCount: rows.length }; }
    if (/SELECT \* FROM studio_plan_suggestions/.test(s)) return { rows: st.rows.filter(r => r.state === 'open').map(r => ({ ...r })) };
    if (/INSERT INTO studio_autoplan_log/.test(s)) st.logs.push(p);
    return { rows: [] };
  };
  const { getCreativeConfig } = require('../src/lib/creative/config');
  monday.itemsByIds = async (ids) => { const cfg = await getCreativeConfig('particle'); const b = cfg.boards.design; return ids.filter(i => st.live[i]).map(i => ({ id: i, state: 'active', board: { id: b.board_id }, column_values: [{ id: b.columns.timeline, from: st.live[i][0], to: st.live[i][0] }, { id: b.columns.status, label: st.live[i][1] }] })); };
  write.updateTask = async (cfg, change, opt) => { if (st.refuse) throw new Error('Monday said no'); st.writes.push([change.itemId, change.timeline.from, opt.token]); return { ok: true }; };
  people.cpUsersFor = async () => new Map([['7', ['cp-natalie']]]);
  store.notify = async (n) => { st.notes.push(n); return 1; };
  monday.clearCache('studio:');
  t.after(() => { db.query = keep.q; monday.itemsByIds = keep.items; write.updateTask = keep.up; people.cpUsersFor = keep.cp; store.notify = keep.n; monday.clearCache('studio:'); });
  return { ...st, st, today, next };
}
const BOSS = { id: 'cp-boss', name: 'Boss Demo' };

test('looking at the suggestions writes nothing to Monday; the click does, as the person who clicked, and the assignee hears', async (t) => {
  const { st, today, next } = world(t);
  const g = await A.suggestions();
  assert.equal(g.length, 1); assert.deepEqual(g[0].rows.map(r => r.kind), ['start', 'room']); assert.equal(g[0].person_name, 'Natalie Demo');
  assert.deepEqual(st.writes, []);
  const r = await A.apply([2, 1], { user: BOSS, token: 'boss-token' });
  assert.deepEqual(r, { done: [1, 2], failed: [] });
  assert.deepEqual(st.writes, [['11', today, 'boss-token'], ['12', next, 'boss-token']]);
  assert.equal(st.logs.length, 2); assert.equal(st.logs[1][10], 'Boss Demo');
  assert.deepEqual(st.notes.map(n => [n.type, n.userIds, n.dedupe]), [['dates', ['cp-natalie'], 'plan:2']]);
  assert.match(st.notes[0].message, /^Boss moved your task “Static” to /);
  const again = await A.apply([1], { user: BOSS });
  assert.equal(again.done.length, 0); assert.equal(st.writes.length, 2);          // a second click changes nothing
});

test('someone changed the dates first: that one stays, the reason is said, the suggestion is gone', async (t) => {
  const { st, next } = world(t);
  st.live[12] = [next, 'Pending'];
  const r = await A.apply([1, 2], { user: BOSS });
  assert.deepEqual(r.done, [1]); assert.match(r.failed[0].error, /“Static” stayed: its dates were changed since/);
  assert.equal(st.rows[1].state, 'expired'); assert.equal(st.writes.length, 1);
  assert.deepEqual(await A.suggestions(), []);
});

test('Monday refuses: the suggestion stays open to try again; Dismiss closes it without touching Monday', async (t) => {
  const { st } = world(t);
  st.refuse = true;
  const r = await A.apply([1], { user: BOSS });
  assert.match(r.failed[0].error, /Monday said no/); assert.equal(st.rows[0].state, 'open'); assert.equal(st.logs.length, 0);
  assert.deepEqual(await A.dismiss([1, 2], { user: BOSS }), { dismissed: 2 });
  assert.deepEqual(st.writes, []); await assert.rejects(() => A.apply([], { user: BOSS }), /Pick a suggestion/);
});

test('nothing in the planner writes to Monday outside a click', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../src/lib/studio/autoplan.js'), 'utf8');
  const body = (name) => { const i = src.indexOf(`async function ${name}(`); return src.slice(i, src.indexOf('\n}\n', i)); };
  for (const f of ['watch', 'run', 'suggestions', 'dismiss']) assert.ok(body(f).length > 50 && !/updateTask|mutation/.test(body(f)), f);
  assert.equal(src.match(/updateTask\(/g).length, 2);   // apply and undo
});
