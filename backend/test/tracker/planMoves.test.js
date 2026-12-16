const test = require('node:test');
const assert = require('node:assert');
const { movesOf, planOf, daysBetween, ymd } = require('../../src/lib/tracker/planMoves');

test('only date columns that really changed count as moves', () => {
  const old = { planned_start: '2026-12-01', planned_end: '2027-01-10', delivery_date: new Date(2027, 0, 12), air_date: null, stage: 'Post' };
  const moves = movesOf(old, [['planned_start', '2026-12-01'], ['planned_end', '2027-01-17'], ['delivery_date', '2027-01-19'], ['air_date', '2027-01-25'], ['stage', 'Post']]);
  assert.deepStrictEqual(moves, [
    { field: 'end', from: '2027-01-10', to: '2027-01-17', days: 7 },
    { field: 'delivery', from: '2027-01-12', to: '2027-01-19', days: 7 },
    { field: 'air', from: null, to: '2027-01-25', days: null },
  ]);
});

test('an object of values works too, and clearing a date is a move', () => {
  assert.deepStrictEqual(movesOf({ delivery_date: '2027-02-01' }, { delivery_date: null }), [{ field: 'delivery', from: '2027-02-01', to: null, days: null }]);
  assert.deepStrictEqual(movesOf({ delivery_date: '2027-02-01' }, { delivery_date: '2027-02-01T00:00:00.000Z' }), []);
});

test('earlier moves are negative days', () => {
  assert.strictEqual(daysBetween('2027-03-10', '2027-02-24'), -14);
  assert.strictEqual(daysBetween(null, '2027-02-24'), null);
  assert.strictEqual(ymd('nope'), null);
});

test('the Plan mode answer is cleaned', () => {
  assert.strictEqual(planOf({}), null);
  assert.strictEqual(planOf({ _plan: 'x' }), null);
  assert.deepStrictEqual(planOf({ _plan: { batch: 'pabc<script>', note: '  Ayal: Gravité first  ' } }), { batch: 'pabcscript', note: 'Ayal: Gravité first' });
  assert.deepStrictEqual(planOf({ _plan: { note: 'x'.repeat(2000) } }).note.length, 1000);
});
