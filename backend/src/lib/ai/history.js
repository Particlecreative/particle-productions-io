/**
 * What CP already knew about its AI costs before the meter (31 Dec 2026), copied once into ai_usage as source 'history': the Captain's
 * checks, Medium's briefs and market reads, Swipe's runs and his one-off lesson. The other features kept no costs, and the page says so.
 * Nothing after the first live line is copied, so no call counts twice. Safe to run again: every line has its own ref.
 */
const db = require('../../db');
const meter = require('./meter');
const P = require('./prices');

async function put(rows) {
  for (let i = 0; i < rows.length; i += 500) {
    const part = rows.slice(i, i + 500);
    await db.query(`INSERT INTO ai_usage (at, service, model, feature, tokens_in, tokens_out, units, usd, source, ref)
      SELECT x.at::timestamptz, x.service, x.model, x.feature, COALESCE(x.tokens_in, 0), COALESCE(x.tokens_out, 0), x.units, x.usd, 'history', x.ref
        FROM jsonb_to_recordset($1::jsonb) AS x(at text, service text, model text, feature text, tokens_in bigint, tokens_out bigint, units numeric, usd numeric, ref text)
      ON CONFLICT (ref) WHERE ref IS NOT NULL DO NOTHING`, [JSON.stringify(part)]);
  }
}

/** A Captain check → its line, at today's price list (his Gemini costs were an estimate until now). (pure) */
function fromCheck(c) {
  const u = c.usage || {}; const g = c.engine === 'gemini';
  const inTok = g ? u.promptTokenCount : Number(u.input_tokens || 0) + Number(u.cache_read_input_tokens || 0) + Number(u.cache_creation_input_tokens || 0);
  const usd = (g ? P.geminiUsd(u, c.model, c.at) : P.claudeUsd(u, c.model)) || Number(c.cost_usd) || 0;
  const feature = `captain.${{ design: 'design', video: 'video' }[c.discipline] || 'brief'}`;
  return { at: c.at, service: g ? 'gemini' : 'claude', model: c.model, feature, tokens_in: Number(inTok) || 0, tokens_out: Number(g ? Number(u.candidatesTokenCount || 0) + Number(u.thoughtsTokenCount || 0) : u.output_tokens) || 0, usd, ref: `check:${c.id}` };
}

/** Medium's briefs → their lines. A brief's cost includes the Captain's checks of it, which have lines of their own: taken off here. (pure) */
function fromBriefs(briefs, checks) {
  const checked = new Map();
  for (const c of checks) if (c.brief_id) checked.set(c.brief_id, (checked.get(c.brief_id) || 0) + Number(c.cost_usd));
  return briefs.map(b => ({ at: b.at, service: 'claude', model: null, feature: 'medium.brief', usd: Number(b.cost_usd) - (checked.get(`medium:${b.id}`) || 0), ref: `brief:${b.id}` })).filter(r => r.usd > 0);
}

async function copyOnce() {
  await meter.ensure();
  const { rows: [l] } = await db.query('SELECT history_at FROM ai_limit WHERE id = 1');
  if (l?.history_at) return { done: true };
  const { rows: [f] } = await db.query("SELECT COALESCE(MIN(at), NOW()) AS at FROM ai_usage WHERE source = 'live'");
  const until = f.at;
  const read = (sql) => db.query(sql, [until]).then(r => r.rows).catch((e) => { if (e.code === '42P01') return []; throw e; });   // no such table: nothing to copy
  const [checks, briefs, market, swipe, learn] = await Promise.all([
    read("SELECT id, discipline, engine, model, usage, cost_usd, asset->>'brief_id' AS brief_id, finished_at AS at FROM captain_checks WHERE cost_usd > 0 AND finished_at < $1"),
    read('SELECT id, cost_usd, created_at AS at FROM medium_briefs WHERE cost_usd > 0 AND created_at < $1'),
    read('SELECT id, cost_usd, run_at AS at FROM medium_market_runs WHERE cost_usd > 0 AND run_at < $1'),
    read("SELECT id, credits, started_at AS at FROM swipe_runs WHERE jsonb_typeof(credits) = 'object' AND started_at < $1"),
    read("SELECT id, plan->'learn'->'cost' AS cost, started_at AS at FROM captain_import_runs WHERE plan->'learn'->'cost' IS NOT NULL AND started_at < $1"),
  ]);
  const rows = [
    ...checks.map(fromCheck),
    ...fromBriefs(briefs, checks),
    ...market.map(m => ({ at: m.at, service: 'claude', model: null, feature: 'medium.market', usd: Number(m.cost_usd), ref: `market:${m.id}` })),
    ...swipe.flatMap(s => [
      // these were counted at the older Opus price (5 and 25 a million); it costs 4 and 20
      s.credits.claude_usd > 0 && { at: s.at, service: 'claude', model: 'claude-opus-5-5', feature: 'swipe.brief', usd: Number(s.credits.claude_usd) * 0.8, ref: `swipe:${s.id}:claude` },
      s.credits.higgsfield > 0 && { at: s.at, service: 'higgsfield', model: null, feature: 'swipe.picture', units: Number(s.credits.higgsfield), usd: P.creditsUsd(s.credits.higgsfield), ref: `swipe:${s.id}:higgsfield` },
    ]).filter(Boolean),
    ...learn.flatMap(r => Object.entries(r.cost || {}).filter(([k, v]) => k !== 'total' && Number(v) > 0)
      .map(([k, v]) => ({ at: r.at, service: k === 'video' ? 'gemini' : 'claude', model: null, feature: 'captain.learn', usd: Number(v), ref: `learn:${r.id}:${k}` }))),
  ];
  await put(rows);
  await db.query('UPDATE ai_limit SET history_at = NOW() WHERE id = 1');
  meter.forget();
  return { copied: rows.length };
}

module.exports = { copyOnce, fromCheck, fromBriefs };
