/**
 * MEDIUM — the weekly run (spec §12) and the worker's clock.
 *   Autopilot (off until switched on): Sunday 07:00 Asia/Jerusalem — a few videos + statics for Particle direct, shared
 *   between the products by last-30-day spend (productPlan.js), 8 automatic briefs a week at most with the story films
 *   (week.js; Tomer, 31 Dec 2026); the older mode plans Upspring's winners per lane (lane mix
 *   §5.7), skipping winners briefed in the last 30 days (cap 3 open briefs per winner) → ITERATE for video winners,
 *   REFRESH for static winners, plus transfers along the affinity map's strongest edges (§6.6). Caps: per_week.
 *   Outcomes (always on, free): once a day, AfterLife results → corpus winners + Medium's tests (outcomes.js).
 */
const db = require('../../db');
const { enqueue } = require('../captain/queue');
const ranks = require('./ranks');   // Upspring ranks
const { getConfig } = require('./config');
const week = require('./week');

const MONDAY_URL = (board, item) => `https://particle-for-men.monday.com/boards/${board}/pulses/${item}`;

/** Israel weekday / hour / date right now. */
function jerusalemNow(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', weekday: 'short', hour: '2-digit', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d).map(x => [x.type, x.value]));
  return { weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday), hour: Number(p.hour), date: `${p.year}-${p.month}-${p.day}` };
}

/**
 * Which briefs to write this week (pure — tested).
 * winners: Upspring-ranked rows (with lane, format, key, product, winner, percentile); recent: { key → open count };
 * mix: { Particle: { video, static }, … }; perWeek: cap. Returns [{ lane, format, move, product, winner }].
 */
function planWeek(winners, { mix = {}, recent = {}, perWeek = 12, perWinner = 3, edges = [], hooks = 0, hooked = {} } = {}) {
  const out = [];
  const take = (w, move, extra = {}) => { out.push({ lane: w.lane, format: w.format === 'static' ? 'design' : 'video', move, product: w.product, winner: w, ...extra }); recent[w.key] = (recent[w.key] || 0) + 1; };
  for (const [lane, m] of Object.entries(mix)) {
    if (lane === 'transfers') continue;
    for (const fmt of ['video', 'static']) {
      let need = Number(m?.[fmt]) || 0;
      for (const w of winners.filter(x => x.winner && x.lane === lane && x.format === fmt && x.product && (recent[x.key] || 0) < perWinner)) {
        if (need <= 0 || out.length >= perWeek) break;
        take(w, fmt === 'video' ? 'ITERATE' : 'REFRESH');
        need--;
      }
    }
  }
  // headline hooks: a winning static's headline opens a new video (only statics whose headline is known)
  let hNeed = Number(hooks) || 0;
  for (const w of winners.filter(x => x.winner && x.format === 'static' && x.product && x.headline && !hooked[x.key])) {
    if (hNeed <= 0 || out.length >= perWeek) break;
    out.push({ lane: w.lane, format: 'video', move: 'HEADLINE_HOOK', product: w.product, winner: w, headline: w.headline, headline_from: w.headline_from });
    hooked[w.key] = 1;
    hNeed--;
  }
  // transfers: the strongest untested edge out of each winning product
  let tNeed = (Number(mix.transfers?.video) || 0) + (Number(mix.transfers?.static) || 0);
  for (const w of winners.filter(x => x.winner && x.product)) {
    if (tNeed <= 0 || out.length >= perWeek) break;
    const e = edges.filter(x => x.source.toLowerCase() === w.product.toLowerCase() && Number(x.score) >= 0.6).sort((a, b) => Number(b.score) - Number(a.score))[0];
    if (!e || out.some(o => o.move === 'TRANSFER_PRODUCT' && o.product === e.target)) continue;
    out.push({ lane: w.lane, format: w.format === 'static' ? 'design' : 'video', move: 'TRANSFER_PRODUCT', product: e.target, source_product: w.product, winner: w });
    tNeed--;
  }
  return out.slice(0, perWeek);
}

async function runAutopilot({ actor = 'Medium autopilot', force = false } = {}) {
  const cfg = await getConfig();
  if (!cfg.autopilot?.enabled && !force) return { skipped: 'Autopilot is off' };
  const r = await ranks.winners({ limit: 500 });
  if (!r.available) return { skipped: `Upspring winners unavailable: ${r.reason}` };
  const { rows: rec } = await db.query(`SELECT request->>'source_key' AS k, COUNT(*)::int AS n FROM medium_briefs WHERE request->>'source_key' IS NOT NULL AND created_at > NOW() - INTERVAL '30 days' AND status NOT IN ('REJECTED', 'ERROR') GROUP BY 1`);
  const { rows: edges } = await db.query('SELECT source, target, score FROM medium_affinity');
  const { rows: hk } = await db.query(`SELECT DISTINCT request->>'source_key' AS k FROM medium_briefs WHERE move = 'HEADLINE_HOOK' AND status NOT IN ('REJECTED', 'ERROR') AND created_at > NOW() - INTERVAL '60 days'`);
  const statics = (r.winners || []).filter(w => w.format === 'static' && w.product);
  const H = require('./headlines');
  const withHl = statics.map(w => { const c = H.upspringCandidates(w); return { ...w, headline: c[0]?.text || null, headline_from: c[0]?.from || null }; });
  const hl = new Map(withHl.map(w => [w.key, w]));
  const winners = (r.winners || []).map(w => hl.get(w.key) || w);
  const ap = cfg.autopilot || {};
  let plan;
  // what's left of the week: the films keep their own places, and nothing goes over the limit (week.js)
  const q = week.quota(cfg), done = await week.written();
  const room = Math.max(0, Math.min(q.video + q.design - done.briefs, week.WEEK_MAX - done.total));
  if (!room) return { skipped: `Medium already wrote this week’s briefs (${done.total} since Sunday, ${week.WEEK_MAX} at most)` };
  if ((ap.mode || 'products') === 'products') {
    const products = await ranks.monthProducts();
    if (!products.length) return { skipped: 'No product spend from Upspring for the last 30 days yet' };
    const v = Math.min(q.video, Math.ceil(room * q.video / (q.video + q.design))), d = Math.min(q.design, room - v);
    const { rows: mine } = await db.query(`SELECT product, format, COUNT(*)::int AS n FROM medium_briefs WHERE source = 'autopilot' AND request->>'week_plan' = 'true' AND move <> 'HIGGSFIELD_DRAMA' AND status <> 'ERROR' AND created_at > NOW() - INTERVAL '28 days' GROUP BY 1, 2`);
    const had = {};
    for (const x of mine) (had[x.product] ||= { video: 0, design: 0 })[x.format === 'video' ? 'video' : 'design'] += x.n;
    plan = require('./productPlan').planProducts({ products, winners, recent: Object.fromEntries(rec.map(x => [x.k, x.n])), video: v, design: d, cap: Number(ap.max_per_product) || 2, had, lanes: ap.lanes?.length ? ap.lanes : ['Particle'], perWinner: Number(cfg.caps?.per_winner) || 3 });
    plan.forEach(p => { p.rank = products.findIndex(x => x.product === p.product) + 1; });
  } else {
  plan = planWeek(winners, { mix: cfg.lane_mix, recent: Object.fromEntries(rec.map(x => [x.k, x.n])), perWeek: room, perWinner: Number(cfg.caps?.per_winner) || 3, edges, hooks: Number(cfg.autopilot?.headline_hooks ?? 3), hooked: Object.fromEntries(hk.map(x => [x.k, 1])) });
  }
  const batch = require('crypto').randomUUID();
  const ids = [];
  for (const p of plan) {
    const w = p.winner;
    const why = p.spend30 != null ? `Autopilot — ${p.product} is #${p.rank} by spend over the last 30 days ($${Math.round(p.spend30).toLocaleString()}, Upspring)` : null;
    const built = !w ? null : p.move === 'HEADLINE_HOOK' ? require('./headlines').sourceLine(w) : `${w.label} — Upspring: ROAS ${w.roas != null ? Number(w.roas).toFixed(2) : '?'} on $${Math.round(w.spend || 0).toLocaleString()} spend, ${w.percentile ?? '?'}th pct in its ${w.peer?.level || 'peer set'} (last 90 days)`;
    const source = [why, built ? `Built on: ${built}` : (why ? 'No strong ad for this product yet — a new angle' : null)].filter(Boolean).join(' · ');
    const request = { lane: p.lane, format: p.format, move: p.move, product: p.product, source, source_key: w?.key || null, source_format: p.source_format || null, source_product: p.source_product || null, note: null, author: actor, batch_id: batch, autopilot: true,
      ...(p.move === 'HEADLINE_HOOK' ? { headline: p.headline, headline_from: p.headline_from, thumb: null } : {}) };
    const id = await week.addAutomatic({ author: actor, lane: p.lane, product: p.product, format: p.format, move: p.move, request });
    if (!id) break;   // the week is full
    ids.push(id);
    await enqueue('medium_generate', { brief_id: id }, { dedupeKey: `medium_generate:${id}`, priority: 6, maxAttempts: 1 });
  }
  return { queued: ids.length, ids, room };
}

/** Remember when a scheduled thing last ran (settings.medium_config.state — not editable from the UI). */
async function stamp(key) {
  await db.query(`UPDATE settings SET medium_config = jsonb_set(COALESCE(medium_config, '{}'::jsonb), $1::text[], to_jsonb($2::text), true) WHERE brand_id = 'particle'`, [['state', key], new Date().toISOString()]);
}

/** The worker calls this every 10 minutes. */
async function tick() {
  const cfg = await getConfig();
  const now = jerusalemNow();
  const state = cfg.state || {};
  const out = {};
  // outcomes once a day, after 05:00 Israel time
  if (now.hour >= 5 && String(state.outcomes_at || '').slice(0, 10) !== now.date) {
    await stamp('outcomes_at');
    out.outcomes = await require('./outcomes').runOutcomes().catch(e => ({ error: e.message }));
  }
  // Market Watch: Sundays 06:00 (before the 07:00 run), and once right away when there is no snapshot yet
  if (require('./upspring').configured() && ((now.weekday === 0 && now.hour >= 6 && String(state.market_at || '').slice(0, 10) !== now.date) || !state.market_at)) {
    await stamp('market_at');
    out.market = await enqueue('medium_market', { reason: 'weekly' }, { dedupeKey: 'medium_market', priority: 5, maxAttempts: 1 }).catch(e => ({ error: e.message }));
  }
  // Customer surveys (PFM Surveys): once a day from 04:00, and right away the first time
  if ((now.hour >= 4 && String(state.surveys_at || '').slice(0, 10) !== now.date) || !state.surveys_at) {
    const st = await require('./surveys').status().catch(() => ({ connected: false }));
    if (st.connected) {
      await stamp('surveys_at');
      out.surveys = await enqueue('medium_surveys_sync', { reason: 'daily' }, { dedupeKey: 'medium_surveys_sync', priority: 6, maxAttempts: 2 }).catch(e => ({ error: e.message }));
    }
  }
  // Upspring ranks: refresh twice a day (the cache is good for 12 h)
  if (now.hour >= 5 && Date.now() - new Date(state.ranks_at || 0).getTime() > 12 * 3600000 && (await require('./upspringAccount').status()).connected) {
    await stamp('ranks_at');
    out.ranks = await ranks.refresh().catch(e => ({ error: e.message }));
  }
  // Upspring account read + language bank: Sundays from 06:00, and right after the account is connected
  if ((now.weekday === 0 && now.hour >= 6 && String(state.account_read_at || '').slice(0, 10) !== now.date) || (!state.account_read_at && state.ranks_at)) {
    if ((await require('./upspringAccount').status()).connected) {
      await stamp('account_read_at');
      out.account_read = await enqueue('medium_account_read', {}, { dedupeKey: 'medium_account_read', priority: 4, maxAttempts: 1 }).catch(e => ({ error: e.message }));
    }
  }
  // the corpus (the team's own Monday briefs Medium writes like): re-read every Sunday from 05:00, before the 07:00
  // autopilot. It was only ever read by hand and sat a month stale (last read 11 Nov, seen 13 Dec 2026). Monday reads, no AI.
  if (now.weekday === 0 && now.hour >= 5 && String(state.corpus_at || '').slice(0, 10) !== now.date) {
    await stamp('corpus_at');
    out.corpus = await enqueue('medium_ingest', { actor: 'Medium (weekly)' }, { dedupeKey: 'medium_ingest', priority: 4, maxAttempts: 2 }).catch(e => ({ error: e.message }));
  }
  // brand websites → the Brain: read new ones now, re-read each weekly (one brand per tick, at night after the first read)
  try {
    const site = require('../captain/site');
    const ago = (t) => (t ? Date.now() - new Date(t).getTime() : Infinity);
    // a reading that's been going 30+ minutes was cut off (a restart) — pick it up again
    const stalled = (x) => x.status === 'reading' && ago(x.tried_at) > 30 * 60000;
    const due = (await site.status()).find(x => stalled(x) || (x.status !== 'reading' && (!x.tried_at || (now.hour >= 2 && now.hour < 6 && ago(x.read_at) > 7 * 86400000 && ago(x.tried_at) > 20 * 3600000))));
    if (due) out.site = await enqueue('brand_site_read', { brand: due.brand }, { dedupeKey: `brand_site_read:${due.brand}`, priority: 3, maxAttempts: 1 });
  } catch (e) { out.site = { error: e.message }; }
  // Higgsfield story films: every day from the set hour — read what changed in Ads Studio (free), then the day's briefs
  const hf = cfg.higgsfield || {};
  if (now.hour >= Number(hf.hour ?? 7) && String(state.higgsfield_at || '').slice(0, 10) !== now.date) {
    await stamp('higgsfield_at');
    out.higgsfield = await require('./higgsfield').daily().catch(e => ({ error: e.message }));
  }
  // autopilot once a week, on the set weekday/hour
  const ap = cfg.autopilot || {};
  if (ap.enabled && now.weekday === Number(ap.weekday ?? 0) && now.hour >= Number(ap.hour ?? 7) && String(state.autopilot_at || '').slice(0, 10) !== now.date) {
    await stamp('autopilot_at');
    // the lane mix learns from decided tests first (only in the older lane-mix mode; the product plan is Particle-only)
    if ((ap.mode || 'products') !== 'products') out.mix = await require('./mix').runReweight().catch(e => ({ error: e.message }));
    out.autopilot = await runAutopilot().catch(e => ({ error: e.message }));
  }
  // the weekly Growth digest to Slack, when switched on
  const dg = cfg.digest || {};
  if (dg.enabled && now.weekday === Number(dg.weekday ?? 1) && now.hour >= Number(dg.hour ?? 9) && String(state.digest_at || '').slice(0, 10) !== now.date) {
    await stamp('digest_at');
    out.digest = await require('./digest').sendDigest().catch(e => ({ error: e.message }));
  }
  return out;
}

module.exports = { runAutopilot, planWeek, tick, jerusalemNow };
