// 31 Dec 2026 — colleagues' clock-in and clock-out times reach managers only, and so do their task hours: "Each person sees
// their own, managers see the team" (Tomer). lib/clockPrivacy.js
//   cd backend && node --test test/clockPrivacy.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { studioFor, taskFor, deckFor, plainSnapshot, seesClocks, meFor } = require('../src/lib/clockPrivacy');

const DATA = () => ({ tasks: [{ id: '1', worked_s: 3600 }], people: { 7: { name: 'Person A', worked_s: 3600, clock_by_day: { '2026-12-30': [['09:01', '17:40']] }, clocked_s: 31140, unassigned_s: 900 } } });
const SNAP = () => ({ metrics: { by_person: { 7: { delivered: 4, hours: { on_tasks: 30, clocked: 41, not_on_task: 11 } }, 8: { delivered: 1 } }, hours: { on_tasks: 30, clocked: 41, not_on_task: 11 } }, workload: { hours: { 7: { sun: { on_tasks: 6, clocked: 9, not_on_task: 3 } } } }, tickets: [1] });

test('who sees them: admins, editors and super admins', () => {
  assert.deepEqual(['Admin', 'Editor', 'Growth', 'Creative', 'Brand', 'Studio', 'Viewer', 'Accounting'].filter((role) => seesClocks({ role })), ['Admin', 'Editor']);
  assert.equal(seesClocks({ role: 'Growth', super_admin: true }), true);
  assert.equal(seesClocks(null), false);
});

test('the Studio dataset: no clock data for anyone else, and the shared copy is not touched', () => {
  const data = DATA();
  const out = studioFor({ role: 'Growth' }, data);
  assert.ok(!/clock|unassigned/.test(JSON.stringify(out)));
  assert.equal(out.people[7].worked_s, 3600, 'hands-on hours stay');
  assert.deepEqual(data, DATA());
  assert.equal(studioFor({ role: 'Admin' }, data), data);
  assert.equal(studioFor({ role: 'Creative' }, null), null);
});

const FULL = () => ({ lite: false, items: [
  { id: 'a', name: 'Shared', people: ['7', '8'], effort_s: 5400, effort_total_s: 9000, effort_by_person: { 7: 1800, 8: 3600 }, effort_days: { 7: { '2026-12-28': 1800, '2026-12-20': 600 }, 8: { '2026-12-28': 6600 } } },
  { id: 'b', name: 'Theirs', people: ['8'], effort_s: 100, effort_total_s: 100, effort_by_person: { 8: 100 }, effort_days: { 8: { '2026-12-28': 100 } } }],
  people: { 7: { name: 'Person A', effort_s: 1800, effort_by_day: { '2026-12-28': 1800 }, clocked_s: 30000 }, 8: { name: 'Person B', effort_s: 3700, effort_by_day: { '2026-12-28': 3700 }, clocked_s: 30000 } } });

test('task hours in the Studio data: a person gets their own share, nobody else’s, and no total that gives it away', () => {
  const data = FULL();
  const mine = studioFor({ role: 'Creative' }, data, '7');
  assert.deepEqual(mine.items[0], { id: 'a', name: 'Shared', people: ['7', '8'], effort_days: { 7: { '2026-12-28': 1800, '2026-12-20': 600 } }, effort_by_person: { 7: 1800 }, effort_s: 1800, effort_total_s: 2400 });
  assert.deepEqual(mine.items[1], { id: 'b', name: 'Theirs', people: ['8'] });
  assert.deepEqual(mine.people, { 7: { name: 'Person A', effort_s: 1800, effort_by_day: { '2026-12-28': 1800 } }, 8: { name: 'Person B' } });
  for (const role of ['Growth', 'Creative', 'Brand']) assert.ok(!/effort|clocked/.test(JSON.stringify(studioFor({ role }, data))), `${role}, not known on Monday`);
  for (const role of ['Admin', 'Editor']) assert.equal(studioFor({ role }, data), data);
  assert.deepEqual(data, FULL());
});

test('“Time on this task”: own hours only; statuses and rounds stay', () => {
  const answer = { task: { id: 'a', segments: [1], metrics: { worked_ms: 9000, worked_by_person: { 7: 3000, 8: 6000 }, fixes_worked_ms: 500, lead_ms: 99, review_rounds: 2, by_category: { in_progress: 50 } } }, people: { 7: {}, 8: {} } };
  const copy = JSON.parse(JSON.stringify(answer));
  const mine = taskFor({ role: 'Creative' }, answer, '7').task.metrics;
  assert.deepEqual(mine, { worked_ms: 3000, worked_by_person: { 7: 3000 }, lead_ms: 99, review_rounds: 2, by_category: { in_progress: 50 }, own_hours: true });
  const growth = taskFor({ role: 'Growth' }, answer, '99').task.metrics;
  assert.deepEqual([growth.worked_ms, growth.worked_by_person, growth.review_rounds], [0, {}, 2]);
  assert.equal(taskFor({ role: 'Editor' }, answer), answer);
  assert.deepEqual(answer, copy);
});

test('weekly decks: hours per person only for managers and that person; the week’s total stays; no clock for anyone else', () => {
  const report = { id: 3, snapshot: { ...SNAP(), items: { t1: { id: 't1', name: 'Task', effort_s: 60, effort_total_s: 90, tracked_s_week: 70, life: { fix_rounds: 1 } } } } };
  report.snapshot.metrics.by_person[7].tracked_hours = 30;
  const copy = JSON.parse(JSON.stringify(report));
  const out = deckFor({ role: 'Creative' }, report);
  assert.ok(!/clocked|not_on_task|effort|tracked/.test(JSON.stringify(out)));
  assert.deepEqual(out.snapshot.metrics.by_person, { 7: { delivered: 4 }, 8: { delivered: 1 } });
  assert.deepEqual(out.snapshot.metrics.hours, { on_tasks: 30 });
  assert.deepEqual(out.snapshot.workload.hours, {});
  assert.deepEqual(out.snapshot.items.t1, { id: 't1', name: 'Task', life: { fix_rounds: 1 } });
  const own = deckFor({ role: 'Creative' }, report, '7').snapshot;
  assert.deepEqual(own.metrics.by_person[7].hours, { on_tasks: 30 });
  assert.deepEqual(own.workload.hours, { 7: { sun: { on_tasks: 6 } } });
  assert.deepEqual(report, copy);
  assert.equal(deckFor({ role: 'Admin' }, report), report);
  assert.equal(plainSnapshot(null), null);
});

test('managers aren’t looked up; nobody can save a deck they got without the hours', async () => {
  assert.equal(await meFor({ role: 'Admin' }), null);
  const { creativeMay, growthMay, brandMay } = require('../src/middleware/auth');
  for (const m of ['POST', 'PATCH', 'PUT', 'DELETE']) for (const may of [creativeMay, growthMay, brandMay]) {
    assert.equal(may(m, '/api/creative-reports/3f2b8c1e-9d4a-4b7e-a1c2-123456789abc'), false);
    assert.equal(may(m, '/api/creative-reports/3f2b8c1e-9d4a-4b7e-a1c2-123456789abc/versions'), false);
  }
});

test('every place that sends them goes through it', () => {
  const src = (f) => fs.readFileSync(path.join(__dirname, '../src', f), 'utf8');
  assert.match(src('routes/studio.js'), /studioFor\(req\.user, /);
  assert.match(src('routes/timetrack.js'), /taskFor\(u, await TT\.loadTask/);
  assert.match(src('routes/creativeReports.js'), /deckFor\(req\.user, /);
  assert.match(src('lib/creative/deck.js'), /plainSnapshot\(/);   // the public share link of a deck
});
