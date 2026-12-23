const test = require('node:test');
const assert = require('node:assert');
const W = require('../../src/lib/creative/week');
const { workSlices, statusSpans, activeWork, splitEffort } = require('../../src/lib/studio/effort');

const at = (date, h, m = 0) => W.zonedMidnightUtc(date) + (h * 60 + m) * 60000;
const H = (s) => Math.round((s / 3600) * 100) / 100;
const ev = (ms, prev, value) => ({ at_ms: ms, prev: prev ? { text: prev } : null, value: { text: value } });
const isActive = (l) => ['Working', 'Fixes Round'].includes(l);

test('work slices skip nights and Fri/Sat', () => {
  // Thu 2026-10-22 08:00 → Sun 2026-10-25 12:00 (Fri/Sat skipped)
  const s = workSlices(at('2026-10-22', 8), at('2026-10-25', 12));
  const total = s.reduce((x, [a, b]) => x + (b - a), 0) / 3600000;
  assert.strictEqual(total, 10 + 3); // Thu 09–19, Sun 09–12
});

test('status spans: paused and review do not count', () => {
  const from = at('2026-10-18', 0);
  const to = at('2026-10-19', 0);
  const spans = statusSpans([
    ev(at('2026-10-18', 10), 'Pending', 'Working'),
    ev(at('2026-10-18', 12), 'Working', 'Paused'),
    ev(at('2026-10-18', 14), 'Paused', 'Working'),
    ev(at('2026-10-18', 16), 'Working', 'Review'),
  ], { fromMs: from, toMs: to, initialLabel: 'Pending' });
  const iv = activeWork(spans, isActive);
  assert.strictEqual(iv.reduce((x, [a, b]) => x + (b - a), 0) / 3600000, 4); // 10–12 + 14–16
});

test('no events in window: current status applies to the whole window', () => {
  const spans = statusSpans([], { fromMs: at('2026-10-18', 0), toMs: at('2026-10-19', 0), initialLabel: 'Working' });
  assert.strictEqual(activeWork(spans, isActive).reduce((x, [a, b]) => x + (b - a), 0) / 3600000, 10);
});

test('parallel tasks share the person’s time; totals never double count', () => {
  const day = '2026-10-18';
  const r = splitEffort([
    { id: 'A', people: ['u1'], iv: [[at(day, 9), at(day, 19)]] },   // all day
    { id: 'B', people: ['u1'], iv: [[at(day, 9), at(day, 14)]] },   // morning only
  ]);
  assert.strictEqual(H(r.person.u1), 10);
  assert.strictEqual(H(r.task.A), 7.5); // 2.5 (shared morning) + 5 (alone)
  assert.strictEqual(H(r.task.B), 2.5);
  assert.strictEqual(H(r.personDay.u1[day]), 10);
});

test('a task with two people gets both shares', () => {
  const day = '2026-10-19';
  const r = splitEffort([{ id: 'A', people: ['u1', 'u2'], iv: [[at(day, 10), at(day, 12)]] }]);
  assert.strictEqual(H(r.task.A), 4);
  assert.strictEqual(H(r.taskPerson.A.u2), 2);
});

test('clock-ins limit effort: active but not clocked in does not count', () => {
  const { activeSpans } = require('../../src/lib/studio/effort');
  const day = '2026-10-20';
  const spans = statusSpans([], { fromMs: at(day, 0), toMs: at(day, 24), initialLabel: 'Working' });
  const r = splitEffort([{ id: 'A', people: ['u1'], iv: activeSpans(spans, isActive) }], {
    presence: { u1: [[at(day, 10), at(day, 13)], [at(day, 14), at(day, 18, 30)]] },
    fallback: workSlices(at(day, 0), at(day, 24)),
  });
  assert.strictEqual(H(r.task.A), 7.5);
  // someone without clock data falls back to 09–19
  const r2 = splitEffort([{ id: 'B', people: ['u2'], iv: activeSpans(spans, isActive) }], { presence: {}, fallback: workSlices(at(day, 0), at(day, 24)) });
  assert.strictEqual(H(r2.task.B), 10);
});

test('per-task per-day effort adds up to the task total', () => {
  const r = splitEffort([
    { id: 'A', people: ['u1'], iv: [[at('2026-10-18', 9), at('2026-10-18', 12)], [at('2026-10-19', 10), at('2026-10-19', 11)]] },
    { id: 'B', people: ['u1'], iv: [[at('2026-10-18', 9), at('2026-10-18', 10)]] },
  ]);
  assert.strictEqual(H(r.taskPersonDay.A.u1['2026-10-18']), 2.5);
  assert.strictEqual(H(r.taskPersonDay.A.u1['2026-10-19']), 1);
  assert.strictEqual(H(r.task.A), 3.5);
});

test('task life: waiting → working → review → fixes → review → done', () => {
  const { taskLife } = require('../../src/lib/studio/effort');
  const cat = { '': 'queued', Pending: 'queued', Working: 'in_progress', Review: 'review', 'Fixes Round': 'fixes', Completed: 'delivered' };
  const ev = (d, h, from, to) => ({ at_ms: at(d, h), prev: { text: from }, value: { text: to } });
  const created = at('2026-10-11', 9);
  const spans = statusSpans([
    ev('2026-10-12', 9, 'Pending', 'Working'),
    ev('2026-10-13', 9, 'Working', 'Review'),
    ev('2026-10-14', 9, 'Review', 'Fixes Round'),
    ev('2026-10-14', 15, 'Fixes Round', 'Review'),
    ev('2026-10-15', 9, 'Review', 'Completed'),
  ], { fromMs: created, toMs: at('2026-10-20', 9), initialLabel: '' });
  const life = taskLife(spans, (l) => cat[l] || 'other');
  assert.strictEqual(life.started_ms, at('2026-10-12', 9));
  assert.strictEqual(life.completed_ms, at('2026-10-15', 9));
  assert.strictEqual(life.fix_rounds, 1);
  assert.strictEqual(H(life.phases.queued * 1 / 1000), 24);
  assert.strictEqual(H(life.phases.review / 1000), 24 + 18);
  assert.strictEqual(life.phases.delivered, undefined);
});

test('status since: the last unbroken stretch of the current status', () => {
  const { statusSince } = require('../../src/lib/studio/effort');
  const e = (d, h, from, to) => ({ at_ms: at(d, h), prev: { text: from }, value: { text: to } });
  const created = at('2026-10-11', 9);
  const spans = statusSpans([e('2026-10-12', 9, '', 'Working'), e('2026-10-13', 9, 'Working', 'Paused'), e('2026-10-14', 9, 'Paused', 'Working')],
    { fromMs: created, toMs: at('2026-10-20', 9), initialLabel: '' });
  assert.strictEqual(statusSince(spans, 'Working'), at('2026-10-14', 9));
  assert.strictEqual(statusSince(spans, 'Paused'), null);
  // never changed: in it since the window started
  assert.strictEqual(statusSince(statusSpans([], { fromMs: created, toMs: at('2026-10-20', 9), initialLabel: 'Paused' }), 'Paused'), created);
});

// Time in review (Tomer, 23 Dec 2026)
const { workMs, reviewTime, statusSince } = require('../../src/lib/studio/effort');
const designCat = (l) => ({ Working: 'in_progress', 'Fixes Round': 'fixes', 'Quality Check': 'review', 'For Approval': 'review', Approved: 'delivered', Pending: 'queued' }[l] || 'other');

test('work time skips nights and the weekend', () => {
  // Thu 17:00 → Sun 10:00 = Thu 2h + Sun 1h
  assert.strictEqual(workMs(at('2026-10-22', 17), at('2026-10-25', 10)) / 3600000, 3);
});

test('review time: rounds restart after fixes, QC → For Approval is one round, time in the current status starts at zero', () => {
  const from = at('2026-10-18', 9);
  const now = at('2026-10-19', 15);
  const spans = statusSpans([
    ev(at('2026-10-18', 10), 'Pending', 'Working'),
    ev(at('2026-10-18', 12), 'Working', 'Quality Check'),   // review 12–14
    ev(at('2026-10-18', 14), 'Quality Check', 'For Approval'), // review 14–16 (same round)
    ev(at('2026-10-18', 16), 'For Approval', 'Fixes Round'),
    ev(at('2026-10-18', 17), 'Fixes Round', 'For Approval'),   // round 2: 17–19 + next day 09–15
  ], { fromMs: from, toMs: now, initialLabel: 'Pending' });
  const rv = reviewTime(spans, designCat);
  assert.strictEqual(rv.rounds, 2);
  assert.strictEqual(rv.total_ms / 3600000, 2 + 2 + 2 + 6);
  assert.strictEqual(rv.by['Quality Check'] / 3600000, 2);
  assert.strictEqual(rv.by['For Approval'] / 3600000, 10);
  const since = statusSince(spans, 'For Approval');
  assert.strictEqual(since, at('2026-10-18', 17));
  assert.strictEqual(workMs(since, now) / 3600000, 8);   // not 10 — the first For Approval stretch doesn't count
});

test('review time: no review yet', () => {
  const spans = statusSpans([ev(at('2026-10-18', 10), 'Pending', 'Working')], { fromMs: at('2026-10-18', 9), toMs: at('2026-10-18', 18), initialLabel: 'Pending' });
  assert.deepStrictEqual(reviewTime(spans, designCat), { total_ms: 0, rounds: 0, by: {} });
});
