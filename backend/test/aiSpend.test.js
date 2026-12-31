// AI spend (31 Dec 2026): the price list, the meter, the monthly limit and the page's numbers. No network, no database: db.query is faked.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const db = require('../src/db');
const P = require('../src/lib/ai/prices');
const meter = require('../src/lib/ai/meter');
const report = require('../src/lib/ai/report');
const { fromCheck, fromBriefs } = require('../src/lib/ai/history');
const { NAMES } = require('../src/lib/ai/features');
const { counted } = require('../src/lib/anthropic');

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

/** A fake database that keeps the lines and the limit. */
function fakeDb({ limit = null, spent = 0 } = {}) {
  const st = { lines: [], limit, spent, told: null, sql: [] };
  const keep = db.query;
  db.query = async (sql, args = []) => {
    st.sql.push(sql);
    if (/INSERT INTO ai_usage/.test(sql)) { const [service, model, feature, tokensIn, tokensOut, units, usd, ok, ref] = args; st.lines.push({ service, model, feature, tokensIn, tokensOut, units, usd, ok, ref }); return { rows: [], rowCount: 1 }; }
    if (/SELECT l\.usd AS lim/.test(sql)) return { rows: [{ lim: st.limit, usd: st.spent }] };
    if (/UPDATE ai_limit SET told_month/.test(sql)) { const news = !st.told || st.told[0] !== args[0] || st.told[1] < args[1]; if (news) st.told = args; return { rows: [], rowCount: news ? 1 : 0 }; }
    return { rows: [], rowCount: 0 };
  };
  meter.forget();
  return { st, restore: () => { db.query = keep; meter.forget(); } };
}

test('Claude prices: plain, cached, batch, long Haiku prompts, a new model is never free', () => {
  near(P.claudeUsd({ input_tokens: 1e6, output_tokens: 1e6 }, 'claude-opus-5-5'), 24);
  near(P.claudeUsd({ input_tokens: 1e6, output_tokens: 1e6 }, 'claude-sonnet-5-5'), 12);
  near(P.claudeUsd({ input_tokens: 1e6, output_tokens: 1e6 }, 'claude-sonnet-5-5', { batch: true }), 6);
  near(P.claudeUsd({ cache_read_input_tokens: 1e6 }, 'claude-opus-5-5'), 0.2);
  near(P.claudeUsd({ cache_creation_input_tokens: 1e6 }, 'claude-opus-5-5'), 5);
  near(P.claudeUsd({ cache_creation_input_tokens: 1e6, cache_creation: { ephemeral_1h_input_tokens: 1e6 } }, 'claude-opus-5-5'), 8);
  near(P.claudeUsd({ input_tokens: 1e5 }, 'claude-haiku-5-5'), 0.01);
  near(P.claudeUsd({ input_tokens: 2e5 }, 'claude-haiku-5-5'), 0.1);
  near(P.claudeUsd({ input_tokens: 1e6 }, 'claude-opus-9'), 5);
  near(P.claudeUsd({ input_tokens: 1e6 }, 'claude-sonnet-5-5-20261001'), 2);
  assert.equal(P.claudeUsd(null, 'claude-opus-5-5'), 0);
});

test('An answer a backup model finished: every attempt is paid at its own price', () => {
  const usage = { input_tokens: 1e6, output_tokens: 1e6, iterations: [
    { type: 'message', model: null, input_tokens: 1e6, output_tokens: 0 }, { type: 'fallback_message', model: 'claude-opus-5', input_tokens: 1e6, output_tokens: 1e6 }] };
  near(P.claudeUsd(usage, 'claude-opus-5-5', { servedBy: 'claude-opus-5' }), 4 + 30);
  near(P.claudeUsd({ input_tokens: 1e6, output_tokens: 0, iterations: [{ type: 'message', model: null, input_tokens: 1e6, output_tokens: 0 }] }, 'claude-opus-5-5'), 4);
});

test('Gemini prices: thinking is paid as output, 3.8 Flash doubles on 1 January 2027', () => {
  const u = { promptTokenCount: 1e6, candidatesTokenCount: 5e5, thoughtsTokenCount: 5e5 };
  near(P.geminiUsd(u, 'gemini-3.8-flash', '2026-12-31T12:00:00Z'), 4.5);
  near(P.geminiUsd(u, 'gemini-3.8-flash', '2027-01-01T12:00:00Z'), 9);
  near(P.geminiUsd({ promptTokenCount: 1e6, cachedContentTokenCount: 1e6 }, 'gemini-3.8-flash', '2026-12-31'), 0.075);
  near(P.geminiUsd({ promptTokenCount: 3e5 }, 'gemini-3.1-pro-preview'), 1.2);
  near(P.voiceUsd(1000, 'eleven_turbo_v2_5'), 0.04);
  near(P.creditsUsd(100), 6.5);
});

test('The Claude door: gate first, one line after, a cut-off answer still counts', async () => {
  const { st, restore } = fakeDb();
  try {
    const msg = { model: 'claude-sonnet-5-5', usage: { input_tokens: 1000, output_tokens: 100 } };
    const ok = counted({ stream: () => ({ finalMessage: async () => msg }), create: async () => msg }, 'studio.assistant');
    assert.equal(await ok.stream({ model: 'claude-sonnet-5-5' }).finalMessage(), msg);
    await ok.create({ model: 'claude-sonnet-5-5' });
    assert.equal(st.lines.length, 2);
    assert.deepEqual(st.lines[0], { service: 'claude', model: 'claude-sonnet-5-5', feature: 'studio.assistant', tokensIn: 1000, tokensOut: 100, units: null, usd: 0.003, ok: true, ref: null });
    const cut = counted({ stream: () => ({ currentMessage: { model: 'claude-sonnet-5-5', usage: { input_tokens: 1000, output_tokens: 1 } }, finalMessage: async () => { throw new Error('timeout'); } }) }, 'studio.ticket');
    await assert.rejects(cut.stream({ model: 'claude-sonnet-5-5' }).finalMessage(), /timeout/);
    assert.equal(st.lines[2].ok, false);
    assert.ok(st.lines[2].usd > 0);
    const never = counted({ stream: () => ({ finalMessage: async () => { throw new Error('refused'); } }) }, 'studio.ticket');
    await assert.rejects(never.stream({ model: 'x' }).finalMessage(), /refused/);
    assert.equal(st.lines.length, 3);   // nothing was read, nothing is counted
  } finally { restore(); }
});

test('No limit: nothing stops. At the limit: the call is never made, and says what to do', async () => {
  let made = 0;
  const door = counted({ stream: () => { made++; return { finalMessage: async () => ({ usage: {} }) }; } }, 'medium.brief');
  let f = fakeDb({ limit: null, spent: 9999 });
  try { await door.stream({ model: 'claude-opus-5-5' }).finalMessage(); assert.equal(made, 1); } finally { f.restore(); }
  f = fakeDb({ limit: 100, spent: 100 });
  try {
    await assert.rejects(door.stream({ model: 'claude-opus-5-5' }).finalMessage(), (e) => e.code === 'AI_LIMIT' && e.status === 402 && e.noRetry && /\$100.*Settings → AI spend/.test(e.message));
    assert.equal(made, 1);
    await meter.gate('cp.health');   // the connection check keeps running
  } finally { f.restore(); }
  f = fakeDb({ limit: 100, spent: 99.99 });
  try { await meter.gate('medium.brief'); } finally { f.restore(); }
});

test('The limit is reached while a brief is being written: that one finishes, the next one waits', async () => {
  const { restore } = fakeDb({ limit: 10, spent: 9.9 });
  try {
    const door = counted({ create: async () => ({ model: 'claude-opus-5-5', usage: { output_tokens: 10000 } }) }, 'medium.brief');
    await meter.gate('medium.brief');
    await meter.started(async () => { await door.create({ model: 'claude-opus-5-5' }); await door.create({ model: 'claude-opus-5-5' }); });
    await assert.rejects(meter.gate('medium.brief'), { code: 'AI_LIMIT' });
    await assert.rejects(door.create({ model: 'claude-opus-5-5' }), { code: 'AI_LIMIT' });
  } finally { restore(); }
});

test('Counting never breaks a call, and a database that doesn’t answer doesn’t either', async () => {
  const keep = db.query; db.query = async () => { throw new Error('db is away'); }; meter.forget();
  const warn = console.warn; console.warn = () => {};
  try {
    const msg = { model: 'claude-opus-5-5', usage: { input_tokens: 5, output_tokens: 5 } };
    assert.equal(await counted({ create: async () => msg }, 'finance.note').create({ model: 'claude-opus-5-5' }), msg);
  } finally { db.query = keep; console.warn = warn; meter.forget(); }
});

test('The admins hear at 80% and at the limit, once each', async () => {
  const admins = require('../src/lib/notify/admins'); const keep = admins.tellAdmins; const said = [];
  admins.tellAdmins = async (m) => { said.push(m.text); };
  const { restore } = fakeDb({ limit: 10, spent: 7.9 });
  try {
    await meter.gate('medium.brief');                                        // reads the total
    const spend = (usd) => meter.picture(usd / P.CREDIT_USD, { feature: 'swipe.picture', model: 'x' });
    await spend(0.05); assert.equal(said.length, 0);
    await spend(0.2); assert.equal(said.length, 1); assert.match(said[0], /used 81% of its AI limit.*\$8\.15 of \$10/);
    await spend(0.2); assert.equal(said.length, 1);
    await spend(2); assert.equal(said.length, 2); assert.match(said[1], /reached its AI limit/);
    await spend(2); assert.equal(said.length, 2);
  } finally { admins.tellAdmins = keep; restore(); }
});

test('Out of budget: the Captain’s and Medium’s jobs wait in the queue without using up a try', async () => {
  const keep = db.query; const jobs = [{ id: 7, kind: 'video_check', payload: {}, attempts: 1, max_attempts: 3 }]; const done = [];
  db.query = async (sql, args) => {
    if (/SET status = 'running'/.test(sql)) return { rows: jobs.splice(0, 1) };
    if (/SELECT l\.usd AS lim/.test(sql)) return { rows: [{ lim: 5, usd: 6 }] };
    if (/UPDATE captain_jobs/.test(sql)) done.push([sql, args]);
    return { rows: [], rowCount: 0 };
  };
  meter.forget();
  let ran = 0;
  const w = require('../src/lib/captain/queue').startWorker({ pollMs: 5, paid: new Set(['video_check']), handlers: { video_check: async () => { ran++; } } });
  try {
    for (let i = 0; i < 100 && !done.length; i++) await new Promise(r => setTimeout(r, 5));
    assert.equal(ran, 0);
    assert.match(done[0][0], /status = 'queued', attempts = GREATEST\(attempts - 1, 0\).*30 minutes/s);
    assert.match(done[0][1][1], /reached its AI limit/);
  } finally { w.stop(); await new Promise(r => setTimeout(r, 20)); db.query = keep; meter.forget(); }
});

test('Every AI call in CP goes through the meter, by a name the page knows', () => {
  const root = path.join(__dirname, '../src'); const files = [];
  (function walk(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (f.name.endsWith('.js')) files.push(p); } })(root);
  const names = new Set();
  for (const f of files) {
    const s = fs.readFileSync(f, 'utf8'); const rel = path.relative(root, f);
    if (rel !== 'lib/anthropic.js') {
      assert.ok(!/@anthropic-ai\/sdk|api\.anthropic\.com/.test(s), `${rel} opens its own way to Claude`);
      assert.ok(!/getAnthropic\(\)/.test(s), `${rel}: getAnthropic() without a name`);
    }
    if (/:generateContent/.test(s)) assert.ok(/meter\.gemini\(|ai\/meter'\)\.gemini\(/.test(s), `${rel} asks Gemini uncounted`);
    if (/v1\/text-to-speech/.test(s)) assert.ok(/meter\.voice\(/.test(s), `${rel} makes voices uncounted`);
    for (const m of s.matchAll(/claude\.ask\(\{(.{0,30})/g)) assert.match(m[1], /^ feature: '/, `${rel}: claude.ask without a feature`);
    for (const m of s.matchAll(/(?:getAnthropic\(|feature: )'([a-z]+\.[a-z]+)'/g)) names.add(m[1]);
  }
  const unknown = [...names].filter(n => !NAMES.has(n));
  assert.deepEqual(unknown, []);
  assert.ok(names.size >= 25, `${names.size} names found`);
});

test('The page: areas dearest first, unknown names under Other, the pace of the month', () => {
  const areas = report.shape([{ feature: 'medium.brief', calls: '10', usd: '5' }, { feature: 'medium.score', calls: '10', usd: '1' }, { feature: 'captain.video', calls: '3', usd: '2' }, { feature: 'nobody', calls: '1', usd: '0.1' }]);
  assert.deepEqual(areas.map(a => [a.label, a.usd, a.calls]), [['Medium', 6, 20], ['Captain Caption', 2, 3], ['Other', 0.1, 1]]);
  assert.deepEqual(areas[0].features.map(f => f.label), ['Writing briefs', 'Scoring briefs']);
  near(report.pace(50, '2026-12', Date.parse('2026-12-11T00:00:00+02:00')), 155);   // ten days in
  assert.equal(report.pace(50, '2026-11', Date.parse('2026-12-11T00:00:00+02:00')), null);
  assert.equal(report.pace(5, '2026-12', Date.parse('2026-12-02T00:00:00+02:00')), null);
  assert.equal(report.pace(50, '2026-12', Date.parse('2026-12-31T20:00:00+02:00')), null);
});

test('Higgsfield’s team report → plain numbers', () => {
  const card = { workspace_card: { blocks: [
    { type: 'account', name: 'X' }, { type: 'meter', value: 2784.07, limit: 200000 },
    { type: 'kpis', kpis: [{ value: 35588, label: 'Total generations' }, { value: 297285.67, label: 'Credits spent' }] },
    { type: 'bars', bars: [{ label: 'Dec 01', value: 27267.11 }, { label: 'Dec 02', value: 0 }] },
    { type: 'people', people: [{ email: 'One@Example.com', meta: '1,888 generations', trailing: '91,683.7' }] },
    { type: 'models', models: [{ name: 'Video A', credits: 132806.75, share: 0.4 }] }] } };
  assert.deepEqual(report.readTeam(card, '2026-12'), { month: '2026-12', credits: 297285.67, generations: 35588, left: 2784.07, plan: 200000,
    days: [{ day: '2026-12-01', credits: 27267.11 }, { day: '2026-12-02', credits: 0 }], people: [{ email: 'one@example.com', credits: 91683.7, generations: 1888 }], models: [{ name: 'Video A', credits: 132806.75 }] });
  assert.equal(report.readTeam({ text: 'no' }, '2026-12'), null);
});

test('A brief’s old cost loses the Captain’s checks of it, which are counted on their own', () => {
  const rows = fromBriefs([{ id: 'a', cost_usd: '0.50', at: 'x' }, { id: 'b', cost_usd: '0.30', at: 'x' }, { id: 'c', cost_usd: '0.03', at: 'x' }],
    [{ brief_id: 'medium:a', cost_usd: '0.03' }, { brief_id: 'medium:a', cost_usd: '0.07' }, { brief_id: 'medium:c', cost_usd: '0.03' }, { brief_id: null, cost_usd: '9' }]);
  assert.deepEqual(rows.map(r => [r.ref, Math.round(r.usd * 100)]), [['brief:a', 40], ['brief:b', 30]]);
});

test('Older checks are priced again from their tokens', () => {
  const g = fromCheck({ id: 4, discipline: 'video', engine: 'gemini', model: 'gemini-3.8-flash', usage: { promptTokenCount: 1e6, candidatesTokenCount: 0 }, cost_usd: '0.5', at: '2026-12-10T10:00:00Z' });
  assert.deepEqual([g.usd, g.feature, g.ref, g.tokens_in], [0.75, 'captain.video', 'check:4', 1e6]);
  assert.equal(fromCheck({ id: 5, discipline: 'design', engine: 'claude', model: 'claude-sonnet-5-5', usage: null, cost_usd: '0.04', at: '2026-12-10' }).usd, 0.04);
});
