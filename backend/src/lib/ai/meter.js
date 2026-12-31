/**
 * The AI meter (Tomer, 31 Dec 2026: "build the page first, then i'll choose the limit"). Every paid AI call in CP goes through here:
 *   gate()    before it: over the month's limit → the call isn't made (no limit set → always lets it through)
 *   claude() / gemini() / voice() / picture()    after it: one line in ai_usage with what it cost
 * Counting never breaks a call: if the line can't be written, the answer still arrives and the log says so.
 */
const { AsyncLocalStorage } = require('async_hooks');
const db = require('../../db');
const P = require('./prices');

const TZ = 'Asia/Jerusalem';
const MONTH_START = `(date_trunc('month', NOW() AT TIME ZONE '${TZ}') AT TIME ZONE '${TZ}')`;
const FRESH = 15 * 1000;      // how old the month's total may be before it's read again
const FREE = new Set(['cp.health']);   // the connection check keeps running, or it would call Claude broken

let ready = null;
function ensure() {
  ready = ready || (async () => {
    await db.query(`CREATE TABLE IF NOT EXISTS ai_usage (
      id BIGSERIAL PRIMARY KEY, at TIMESTAMPTZ NOT NULL DEFAULT NOW(), service TEXT NOT NULL, model TEXT, feature TEXT NOT NULL,
      tokens_in BIGINT NOT NULL DEFAULT 0, tokens_out BIGINT NOT NULL DEFAULT 0, units NUMERIC, usd NUMERIC(12,6) NOT NULL DEFAULT 0,
      ok BOOLEAN NOT NULL DEFAULT TRUE, source TEXT NOT NULL DEFAULT 'live', ref TEXT)`);
    await db.query('CREATE INDEX IF NOT EXISTS ai_usage_at ON ai_usage (at)');
    await db.query('CREATE UNIQUE INDEX IF NOT EXISTS ai_usage_ref ON ai_usage (ref) WHERE ref IS NOT NULL');
    await db.query(`CREATE TABLE IF NOT EXISTS ai_limit (id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1), usd NUMERIC(10,2), set_by TEXT, set_at TIMESTAMPTZ,
      told_month TEXT, told_level INT NOT NULL DEFAULT 0, history_at TIMESTAMPTZ)`);
    await db.query('INSERT INTO ai_limit (id) VALUES (1) ON CONFLICT DO NOTHING');
  })().catch((e) => { ready = null; throw e; });
  return ready;
}

// ── The limit
let seen = { at: 0, usd: 0, limit: null };
let reading = null;
const monthName = (t = Date.now()) => new Date(t).toLocaleDateString('en-US', { month: 'long', timeZone: TZ });
const monthKey = (t = Date.now()) => new Date(t).toLocaleDateString('en-CA', { timeZone: TZ }).slice(0, 7);
const money = (n) => `$${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

async function month({ fresh = false } = {}) {
  if (!fresh && Date.now() - seen.at < FRESH) return seen;
  reading = reading || (async () => {
    await ensure();
    const { rows: [r] } = await db.query(`SELECT l.usd AS lim, COALESCE((SELECT SUM(usd) FROM ai_usage WHERE at >= ${MONTH_START}), 0) AS usd FROM ai_limit l WHERE l.id = 1`);
    seen = { at: Date.now(), usd: Number(r?.usd) || 0, limit: r?.lim == null ? null : Number(r.lim) };
    return seen;
  })().finally(() => { reading = null; });
  return reading;
}
const forget = () => { seen.at = 0; };

const overLimit = (limit) => Object.assign(new Error(`CP reached its AI limit for ${monthName()} (${money(limit)}). An admin can raise it in Settings → AI spend`),
  { status: 402, code: 'AI_LIMIT', expose: true, noRetry: true });

/** A queued job that has started finishes even when the limit is reached meanwhile: one brief or check, under a dollar, instead of half of it paid for nothing. */
const running = new AsyncLocalStorage();
const started = (fn) => running.run(true, fn);

/** Throws when this month's limit is used up. */
async function gate(feature = 'other') {
  if (FREE.has(feature) || running.getStore()) return;
  let m;
  try { m = await month(); } catch (e) { console.warn('[ai]', 'the month’s total can’t be read:', e.message); return; }
  if (m.limit != null && m.usd >= m.limit) throw overLimit(m.limit);
}

/** At 80% and at the limit, the admins hear once a month. */
const levelOf = (usd, limit) => (limit == null ? 0 : usd >= limit ? 100 : usd >= limit * 0.8 ? 80 : 0);
async function tell() {
  const { usd, limit } = seen;
  const level = levelOf(usd, limit);
  if (!level) return;
  const { rowCount } = await db.query('UPDATE ai_limit SET told_month = $1, told_level = $2 WHERE id = 1 AND (told_month IS DISTINCT FROM $1 OR told_level < $2)', [monthKey(), level]);
  if (!rowCount) return;
  const text = level === 100 ? `⛔ CP reached its AI limit for ${monthName()} (${money(limit)}). Paid AI in CP stopped until the 1st, or until you raise the limit.`
    : `🔸 CP used ${Math.floor((usd / limit) * 100)}% of its AI limit for ${monthName()} (${money(usd)} of ${money(limit)}).`;
  await require('../notify/admins').tellAdmins({ text, link: '/settings?tab=ai', subject: level === 100 ? 'CP reached its AI limit' : 'CP is close to its AI limit', good: false });
}

// ── Counting
async function add({ service, model = null, feature = 'other', tokensIn = 0, tokensOut = 0, units = null, usd = 0, ok = true, ref = null }) {
  try {
    await ensure();
    const { rowCount } = await db.query(`INSERT INTO ai_usage (service, model, feature, tokens_in, tokens_out, units, usd, ok, ref) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
      ON CONFLICT (ref) WHERE ref IS NOT NULL DO NOTHING`, [service, model, feature, Math.round(tokensIn), Math.round(tokensOut), units, Number(usd.toFixed(6)), ok, ref]);
    if (!rowCount) return;
    const was = levelOf(seen.usd, seen.limit);
    seen.usd += usd;
    if (levelOf(seen.usd, seen.limit) > was) await tell();
  } catch (e) { console.warn('[ai]', `${feature} wasn’t counted:`, e.message); }
}

const n = (v) => Number(v) || 0;
/** A Claude answer (or the part of one that was cut off). asked: the model CP asked for. */
function claude(msg, { feature, asked, batch = false, ok = true, ref = null } = {}) {
  const u = msg?.usage;
  if (!u) return Promise.resolve();
  const model = msg.model || asked;
  const tries = Array.isArray(u.iterations) && u.iterations.length > 1 ? u.iterations : [u];
  const sum = (f) => tries.reduce((s, t) => s + f(t), 0);
  return add({ service: 'claude', model, feature, ok, ref, usd: P.claudeUsd(u, asked || model, { batch, servedBy: model }),
    tokensIn: sum(t => n(t.input_tokens) + n(t.cache_read_input_tokens) + n(t.cache_creation_input_tokens)), tokensOut: sum(t => n(t.output_tokens)) });
}
function gemini(usage, { feature, model }) {
  if (!usage) return Promise.resolve();
  return add({ service: 'gemini', model, feature, usd: P.geminiUsd(usage, model), tokensIn: n(usage.promptTokenCount), tokensOut: n(usage.candidatesTokenCount) + n(usage.thoughtsTokenCount) });
}
const voice = (characters, { feature, model }) => add({ service: 'elevenlabs', model, feature, units: characters, usd: P.voiceUsd(characters, model) });
const picture = (credits, { feature, model }) => add({ service: 'higgsfield', model, feature, units: credits, usd: P.creditsUsd(credits) });

module.exports = { ensure, gate, started, month, forget, tell, levelOf, claude, gemini, voice, picture, monthKey, TZ, MONTH_START };
