// Medium writes at most 8 briefs a week by itself (Tomer, 31 Dec 2026: "8 at most, instead of about 45").
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const db = require('../src/db');
const W = require('../src/lib/medium/week');
const { DEFAULTS } = require('../src/lib/medium/config');

test('the week: 3 videos + 3 statics + 2 films, and never more than 8 whatever is saved', () => {
  assert.deepEqual(W.quota(DEFAULTS), { video: 3, design: 3, films: 2, total: 8, max: 8 });
  assert.equal(W.quota({}).total, 8);
  assert.equal(W.quota({ autopilot: { video: 20, design: 20 }, higgsfield: { per_week: 7 } }).total, 8);        // the old numbers
  assert.deepEqual(W.quota({ autopilot: { video: 2, design: 1 }, higgsfield: { enabled: false } }), { video: 2, design: 1, films: 0, total: 3, max: 8 });
  assert.equal(W.quota({ autopilot: { mode: 'lanes', per_week: 12 }, higgsfield: { per_week: 2 } }).total, 8);
  assert.equal(W.quota({ autopilot: { video: 'x', design: -4 }, higgsfield: { per_week: 0 } }).total, 3);
});

test('a setting that asks for more than 8 is refused, with the sum', () => {
  assert.doesNotThrow(() => W.check(DEFAULTS));
  assert.throws(() => W.check({ autopilot: { video: 5, design: 3 }, higgsfield: { per_week: 2 } }), (e) => e.status === 400 && /10 automatic briefs a week, and the limit is 8/.test(e.message));
  assert.doesNotThrow(() => W.check({ autopilot: { video: 5, design: 3 }, higgsfield: { enabled: false, per_week: 2 } }));
});

test('films are spread over the week: 2 → Sunday and Wednesday', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(d => W.filmsDue(2, d)), [1, 1, 1, 2, 2, 2, 2]);
  assert.deepEqual([0, 1, 2, 3, 4].map(d => W.filmsDue(1, d)), [1, 1, 1, 1, 1]);
  assert.equal(W.filmsDue(0, 3), 0);
});

/** A stand-in for the database: counts what gets saved this week. */
async function withWeek({ total = 0, films = 0, cfg = {} }, fn) {
  const real = db.query, ranks = require('../src/lib/medium/ranks'), queue = require('../src/lib/captain/queue');
  const r = { winners: ranks.winners, monthProducts: ranks.monthProducts };
  const saved = [];
  let n = total;
  db.query = async (sql, p) => {
    if (/medium_config FROM settings/.test(sql)) return { rows: [{ medium_config: cfg }] };
    if (/COUNT\(\*\)::int AS total/.test(sql)) return { rows: [{ total: n, films }] };
    if (/INSERT INTO medium_briefs/.test(sql)) {
      assert.match(sql, /< 8\s+RETURNING id/);                                // the count is checked in the same step
      if (n >= 8) return { rows: [] };
      n += 1; saved.push({ product: p[2], format: p[3], request: JSON.parse(p[5]) });
      return { rows: [{ id: `b${n}` }] };
    }
    return { rows: [{ id: 'job' }] };
  };
  ranks.winners = async () => ({ available: true, winners: [] });
  ranks.monthProducts = async () => ['Face Cream', 'Shampoo', 'Gravité', 'Hand Cream', 'Neck Cream', 'Face Mask', 'Face Wash'].map((product, i) => ({ product, spend: 1000 - i * 50 }));
  try { return await fn(saved); } finally { db.query = real; Object.assign(ranks, r); void queue; }
}

test('Sunday: 6 briefs with room for the films, fewer when some are written, none when the week is full', async () => {
  const { runAutopilot } = require('../src/lib/medium/autopilot');
  const cfg = { autopilot: { enabled: true } };
  await withWeek({ cfg }, async (saved) => {
    const r = await runAutopilot();
    assert.equal(r.queued, 6);
    assert.deepEqual([saved.filter(x => x.format === 'video').length, saved.filter(x => x.format === 'design').length], [3, 3]);
    assert.ok(saved.every(x => x.request.week_plan === true));
    const again = await runAutopilot({ force: true });                       // "Run it now" on the same day
    assert.equal(saved.length, 6 + (again.queued || 0));
    assert.ok(saved.length <= 8);
  });
  await withWeek({ cfg, total: 5, films: 1 }, async (saved) => { assert.equal((await runAutopilot()).queued, 2); assert.equal(saved.length, 2); });
  await withWeek({ cfg, total: 47, films: 7 }, async (saved) => { assert.match((await runAutopilot({ force: true })).skipped, /8 at most/); assert.equal(saved.length, 0); });
  await withWeek({ cfg: { autopilot: { enabled: true, video: 20, design: 20 } } }, async (saved) => { await runAutopilot(); assert.ok(saved.length <= 8); });
});

test('every automatic brief is saved through the weekly limit', () => {
  const dir = path.join(__dirname, '../src');
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.js') ? [path.join(d, e.name)] : []));
  const direct = walk(dir).filter(f => /INSERT INTO medium_briefs[^`]*'autopilot'/.test(fs.readFileSync(f, 'utf8'))).map(f => path.basename(f));
  assert.deepEqual(direct, ['week.js']);
});
