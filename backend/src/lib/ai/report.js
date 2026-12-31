/** The numbers on the AI spend page (31 Dec 2026): CP's own AI by month, day, feature and service, and what the whole team uses in Higgsfield. */
const db = require('../../db');
const meter = require('./meter');
const { AREAS, NAMES } = require('./features');
const { CREDIT_USD } = require('./prices');

const { TZ, monthKey } = meter;
const LOCAL = `(at AT TIME ZONE '${TZ}')`;
const daysIn = (m) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();
const round = (v) => Math.round(Number(v || 0) * 10000) / 10000;

/** Rows per feature and service → the areas of CP, dearest first. (pure) */
function shape(rows) {
  const areas = new Map();
  for (const r of rows) {
    const known = NAMES.get(r.feature);
    const id = known?.area || 'other';
    const a = areas.get(id) || { id, label: AREAS.find(x => x.id === id)?.label || 'Other', usd: 0, calls: 0, features: new Map() };
    const f = a.features.get(r.feature) || { id: r.feature, label: known?.label || r.feature, usd: 0, calls: 0 };
    for (const x of [a, f]) { x.usd += Number(r.usd); x.calls += Number(r.calls); }
    a.features.set(r.feature, f); areas.set(id, a);
  }
  const top = (list) => list.map(x => ({ ...x, usd: round(x.usd) })).sort((x, y) => y.usd - x.usd);
  return top([...areas.values()].map(a => ({ ...a, features: top([...a.features.values()]) })));
}

/** What the month comes to at this pace: only for the running month, and from its fourth day. (pure) */
function pace(usd, month, now = Date.now()) {
  if (month !== monthKey(now)) return null;
  const local = new Date(new Date(now).toLocaleString('en-US', { timeZone: TZ }));
  const passed = local.getDate() - 1 + (local.getHours() + local.getMinutes() / 60) / 24;
  const all = daysIn(month);
  return passed < 3 || all - passed < 1 ? null : round((usd / passed) * all);
}

async function spend(asked) {
  await meter.ensure();
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked || '') ? asked : monthKey();
  const inMonth = `to_char(${LOCAL}, 'YYYY-MM') = $1`;
  const [months, days, features, services, one, first] = await Promise.all([
    db.query(`SELECT to_char(${LOCAL}, 'YYYY-MM') AS month, SUM(usd) AS usd FROM ai_usage GROUP BY 1 ORDER BY 1 DESC LIMIT 12`),
    db.query(`SELECT to_char(${LOCAL}, 'YYYY-MM-DD') AS day, SUM(usd) AS usd FROM ai_usage WHERE ${inMonth} GROUP BY 1`, [month]),
    db.query(`SELECT feature, COUNT(*) AS calls, SUM(usd) AS usd FROM ai_usage WHERE ${inMonth} GROUP BY 1`, [month]),
    db.query(`SELECT service, COUNT(*) AS calls, SUM(usd) AS usd, SUM(units) AS units FROM ai_usage WHERE ${inMonth} GROUP BY 1 ORDER BY 3 DESC`, [month]),
    db.query('SELECT usd, set_by, set_at FROM ai_limit WHERE id = 1'),
    db.query("SELECT MIN(at) AS at FROM ai_usage WHERE source = 'live'"),
  ]);
  const by = new Map(days.rows.map(d => [d.day, Number(d.usd)]));
  const usd = round(services.rows.reduce((s, r) => s + Number(r.usd), 0));
  const l = one.rows[0];
  const list = months.rows.map(m => ({ month: m.month, usd: round(m.usd) }));
  if (!list.some(m => m.month === monthKey())) list.unshift({ month: monthKey(), usd: 0 });
  return {
    month, now: monthKey(), usd, pace: pace(usd, month), months: list,
    days: Array.from({ length: daysIn(month) }, (_, i) => { const day = `${month}-${String(i + 1).padStart(2, '0')}`; return { day, usd: round(by.get(day)) }; }),
    areas: shape(features.rows),
    services: services.rows.map(r => ({ service: r.service, calls: Number(r.calls), usd: round(r.usd), units: r.units == null ? null : Number(r.units) })),
    limit: { usd: l?.usd == null ? null : Number(l.usd), set_by: l?.set_by || null, set_at: l?.set_at || null },
    since: first.rows[0]?.at || null, credit_usd: CREDIT_USD,
  };
}

/** Set the monthly limit in dollars; null takes it away. */
async function setLimit(usd, by) {
  await meter.ensure();
  await db.query('UPDATE ai_limit SET usd = $1, set_by = $2, set_at = NOW(), told_month = NULL, told_level = 0 WHERE id = 1', [usd, by || null]);
  meter.forget();
  await meter.month({ fresh: true });
  // work that waited for the limit starts again now
  await db.query("UPDATE captain_jobs SET run_after = NOW() WHERE status = 'queued' AND last_error LIKE 'CP reached its AI limit%'").catch(() => null);
  await meter.tell().catch(e => console.warn('[ai] limit message:', e.message));   // already past 80% of the new one: say so now
}

// ── The whole team's Higgsfield (their own accounts too), read from Higgsfield's team report
const num = (v) => Number(String(v ?? '').replace(/[^\d.-]/g, '')) || 0;
/** Higgsfield's report card → plain numbers. (pure) */
function readTeam(card, month) {
  const blocks = card?.workspace_card?.blocks || card?.blocks || [];
  const block = (t) => blocks.find(b => b.type === t);
  const kpi = (re) => num((block('kpis')?.kpis || []).find(k => re.test(k.label || ''))?.value);
  const meterBlock = block('meter');
  const credits = kpi(/credits spent/i);
  if (!block('kpis')) return null;
  return {
    month, credits, generations: kpi(/generations/i),
    left: meterBlock ? num(meterBlock.value) : null, plan: meterBlock ? num(meterBlock.limit) : null,
    days: (block('bars')?.bars || []).map(b => ({ day: `${month}-${String(b.label).match(/(\d{1,2})\s*$/)?.[1]?.padStart(2, '0')}`, credits: num(b.value) })),
    people: (block('people')?.people || []).map(p => ({ email: String(p.email || '').toLowerCase(), credits: num(p.trailing), generations: num(p.meta) })),
    models: (block('models')?.models || []).map(m => ({ name: m.name, credits: num(m.credits) })),
  };
}

let teamReady = null;
const ensureTeam = () => { teamReady = teamReady || db.query('CREATE TABLE IF NOT EXISTS ai_team_months (month TEXT PRIMARY KEY, data JSONB NOT NULL, at TIMESTAMPTZ NOT NULL DEFAULT NOW())').catch((e) => { teamReady = null; throw e; }); return teamReady; };
const reads = new Map();
/** A month of the team's credits. The running month is read again after half an hour, a finished one once more after it ended.
 *  Higgsfield can take 20 seconds: the last known numbers go out at once, and the new ones are there next time. */
async function team(asked) {
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked || '') ? asked : monthKey();
  await ensureTeam();
  const { rows: [kept] } = await db.query('SELECT data, at FROM ai_team_months WHERE month = $1', [month]);
  const end = Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1);   // Higgsfield counts UTC days
  const at = kept ? new Date(kept.at).getTime() : 0;
  if (kept && (at > end + 3600 * 1000 || Date.now() - at < 30 * 60 * 1000)) return { ...kept.data, at: kept.at };
  if (!reads.has(month)) reads.set(month, (async () => {
    const hf = require('../higgsfield');
    const today = new Date().toISOString().slice(0, 10);
    const last = `${month}-${daysIn(month)}`;
    const card = await hf.callTool(await hf.openSession(), 'workspace_usage', { scope: 'team', detailed: true, from: `${month}-01`, to: last < today ? last : today });
    const data = readTeam(card, month);
    if (!data) throw new Error('Higgsfield sent no numbers');
    if (Date.now() > end) { data.left = null; data.plan = null; }   // what's left is always today's, not that month's
    const { rows: [r] } = await db.query('INSERT INTO ai_team_months (month, data) VALUES ($1, $2) ON CONFLICT (month) DO UPDATE SET data = EXCLUDED.data, at = NOW() RETURNING at', [month, JSON.stringify(data)]);
    return { ...data, at: r.at };
  })().finally(() => reads.delete(month)));
  if (kept) { reads.get(month).catch(e => console.warn('[ai] team:', e.message)); return { ...kept.data, at: kept.at, reading: true }; }
  return reads.get(month);
}

module.exports = { spend, setLimit, team, shape, pace, readTeam };
