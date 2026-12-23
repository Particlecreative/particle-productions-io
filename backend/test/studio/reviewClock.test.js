const test = require('node:test');
const assert = require('node:assert');
const W = require('../../src/lib/creative/week');
const monday = require('../../src/lib/monday');
const { addReviewClocks, clockFor } = require('../../src/lib/studio/reviewClock');

const at = (date, h, m = 0) => W.zonedMidnightUtc(date) + (h * 60 + m) * 60000;
const ev = (id, ms, prev, value) => ({ pulse_id: String(id), column_id: 'status', at_ms: ms, prev: prev ? { text: prev } : null, value: { text: value } });
const designCat = (l) => (['Quality Check', 'For Approval', 'Creative Approval'].includes(l) ? 'review' : l === 'Fixes Round' ? 'fixes' : l === 'Working' ? 'in_progress' : l === 'Approved' ? 'delivered' : 'queued');
const board = { board_id: '111', label: 'Design', columns: { status: 'status' } };

test('clock: Fixes Round → For Approval starts the wait at zero; review total keeps every round', () => {
  const now = at('2026-10-19', 15);
  const it = { id: '7', created_at: new Date(at('2026-10-18', 9)).toISOString(), status: { label: 'For Approval' } };
  const c = clockFor(it, [
    ev(7, at('2026-10-18', 10), 'Pending', 'Working'),
    ev(7, at('2026-10-18', 12), 'Working', 'Quality Check'),
    ev(7, at('2026-10-18', 14), 'Quality Check', 'For Approval'),
    ev(7, at('2026-10-18', 16), 'For Approval', 'Fixes Round'),
    ev(7, at('2026-10-18', 17), 'Fixes Round', 'For Approval'),
  ], { now, categoryOf: designCat });
  assert.strictEqual(c.in_status.label, 'For Approval');
  assert.strictEqual(c.in_status.s, 8 * 3600);
  assert.strictEqual(c.in_status.partial, false);
  assert.strictEqual(c.review.s, 12 * 3600);
  assert.strictEqual(c.review.rounds, 2);
  assert.deepStrictEqual(c.review.by, { 'Quality Check': 2 * 3600, 'For Approval': 10 * 3600 });
});

test('addReviewClocks: only open tasks in review get a clock, one history call, then kept while the status stays', async () => {
  const now = at('2026-10-19', 15);
  const items = [
    { id: '1', open: true, created_at: new Date(at('2026-10-18', 9)).toISOString(), status: { label: 'Quality Check' } },
    { id: '2', open: true, created_at: new Date(at('2026-10-18', 9)).toISOString(), status: { label: 'Working' } },
    { id: '3', open: false, created_at: new Date(at('2026-10-18', 9)).toISOString(), status: { label: 'Approved' } },
  ];
  const calls = [];
  const orig = monday.activityLogs;
  monday.activityLogs = async (boardId, opts) => { calls.push({ boardId, ids: opts.itemIds }); return { events: [ev(1, at('2026-10-19', 10), 'Working', 'Quality Check'), { ...ev(1, at('2026-10-19', 9), 'Pending', 'Working') }, { ...ev(1, at('2026-10-19', 11), 'x', 'y'), column_id: 'other' }], truncated: false }; };
  try {
    await addReviewClocks(items, { board, statusCategory: designCat }, { now });
    assert.deepStrictEqual(calls, [{ boardId: '111', ids: ['1'] }]);
    assert.strictEqual(items[0].in_status.s, 5 * 3600);   // Quality Check since 10:00
    assert.strictEqual(items[0].review.rounds, 1);
    assert.strictEqual(items[1].in_status, undefined);
    assert.strictEqual(items[2].in_status, undefined);
    // 30 s later: no new call, the wait has grown
    const again = [{ ...items[0], in_status: undefined }];
    await addReviewClocks(again, { board, statusCategory: designCat }, { now: now + 30000 });
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(again[0].in_status.s, 5 * 3600 + 30);
  } finally { monday.activityLogs = orig; }
});

test('addReviewClocks: a failed history call is a warning, not an error', async () => {
  const orig = monday.activityLogs;
  monday.activityLogs = async () => { throw new Error('Monday is down'); };
  const warnings = [];
  const items = [{ id: '9', open: true, created_at: new Date(at('2026-10-18', 9)).toISOString(), status: { label: 'For Approval' } }];
  try {
    await addReviewClocks(items, { board, statusCategory: designCat }, { now: at('2026-10-19', 15), warnings });
    assert.strictEqual(items[0].in_status, undefined);
    assert.match(warnings[0], /Design: how long tasks wait in review is unavailable/);
  } finally { monday.activityLogs = orig; }
});
