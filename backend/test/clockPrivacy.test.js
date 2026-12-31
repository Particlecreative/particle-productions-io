// 31 Dec 2026 — colleagues' clock-in and clock-out times reach managers only (lib/clockPrivacy.js).
//   cd backend && node --test test/clockPrivacy.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { studioFor, deckFor, plainSnapshot, seesClocks } = require('../src/lib/clockPrivacy');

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

test('weekly decks: older snapshots lose the clocked hours, on-task hours stay', () => {
  const report = { id: 3, snapshot: SNAP() };
  const out = deckFor({ role: 'Creative' }, report);
  assert.ok(!/clocked|not_on_task/.test(JSON.stringify(out)));
  assert.equal(out.snapshot.metrics.by_person[7].hours.on_tasks, 30);
  assert.equal(out.snapshot.workload.hours[7].sun.on_tasks, 6);
  assert.deepEqual(out.snapshot.metrics.by_person[8], { delivered: 1 });
  assert.deepEqual(report.snapshot, SNAP());
  assert.equal(deckFor({ role: 'Admin' }, report), report);
  assert.equal(plainSnapshot(null), null);
});

test('every place that sends them goes through it', () => {
  const src = (f) => fs.readFileSync(path.join(__dirname, '../src', f), 'utf8');
  assert.match(src('routes/studio.js'), /studioFor\(req\.user, /);
  assert.match(src('routes/creativeReports.js'), /deckFor\(req\.user, /);
  assert.match(src('lib/creative/deck.js'), /plainSnapshot\(/);   // the public share link of a deck
});
