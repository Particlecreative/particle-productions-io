/**
 * MEDIUM 🔮 API — /api/medium/*  (signed-in Editor and up; settings and imports are Admin)
 *
 *   GET  /overview                     Strategy Room: queue, beliefs, tests, sources, next holidays
 *   GET  /corpus · /corpus/exemplars   what it learns from: corpus mix, templates, donors · the briefs themselves
 *   POST /corpus/ingest                (admin) re-read the corpus from Monday — read-only, on the worker
 *   POST /generate                     Brief Generator: { lane, product, format, move, kind?, count, note?, template?, campaign?, offer?, article_url? }
 *   POST /freeform                     Freeform Brief: { idea, references[], lane?, product?, format?, campaign? }
 *   GET  /briefs · /briefs/:id         the queue
 *   PUT  /briefs/:id                   edit (stored as a diff) → style check + Captain pre-flight again
 *   POST /briefs/:id/approve|reject|regenerate
 *   GET|PUT /config · GET /affinity · GET /beliefs · PUT /beliefs/:id
 *
 * The medium-brief plugin may call POST /generate · /freeform · /static-hooks/generate and GET /briefs · /briefs/:id ·
 * /overview with the service token (X-Medium-Token, or Authorization: Bearer) — nothing else.
 *
 * Nothing reaches Monday without an approve click, and nothing reaches Monday at all while monday_submit is off
 * (shadow mode, the default).
 */
const express = require('express');
const db = require('../db');
const { verifyJWT } = require('../middleware/auth');
const { getConfig, saveConfig, seed, LANES, MOVES, PRODUCTS, LANE_RULES } = require('../lib/medium/config');
const { enqueue } = require('../lib/captain/queue');
const { KINDS, KIND_LABEL } = require('../lib/medium/classify');
const calendar = require('../lib/medium/calendar');
const { cleanPreflight } = require('../lib/captain/brief');
/** A brief as stored, minus the Captain notes we no longer report (its versions too). */
const cleanBrief = (b) => (b ? { ...b, preflight: cleanPreflight(b.preflight), versions: b.versions ? Object.fromEntries(Object.entries(b.versions).map(([k, v]) => [k, v && v.preflight ? { ...v, preflight: cleanPreflight(v.preflight) } : v])) : b.versions } : b);

const router = express.Router();
const RANK = { Viewer: 0, Accounting: 1, Studio: 1, Editor: 2, Admin: 3 };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LANE_NAMES = LANES.map(l => l.name);
const actorOf = (req) => req.user?.name || req.user?.email || String(req.user?.id || 'unknown');
const isAdmin = (req) => (RANK[req.user?.role] ?? -1) >= RANK.Admin || req.user?.super_admin;
function errorJson(res, err) {
  const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
  if (status >= 500) console.error('[medium]', err.message);
  res.status(status).json({ error: err.message || 'Server error' });
}
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });

// ── Upspring account sign-in callback (public: Upspring redirects the browser here; the state check protects it) ──
const appBase = (req) => (process.env.APP_URL || `https://${req.get('host')}`).replace(/\/$/, '');
router.get('/upspring/callback', async (req, res) => {
  const back = `${appBase(req)}/medium?tab=behind&mode=sources`;
  try {
    if (req.query.error) throw new Error(String(req.query.error_description || req.query.error).slice(0, 200));
    await require('../lib/medium/upspringAccount').finishConnect({ code: String(req.query.code || ''), state: String(req.query.state || '') });
    enqueue('medium_ranks', { reason: 'connected' }, { dedupeKey: 'medium_ranks', priority: 4, maxAttempts: 1 }).catch(() => null);
    res.redirect(`${back}&upspring=connected`);
  } catch (e) {
    res.redirect(`${back}&upspring_error=${encodeURIComponent(e.message)}`);
  }
});

// ── a template's example file on Monday (public, HMAC-signed short-lived URL from the brief endpoints) ──
// Monday's own link expires after an hour, so the brief carries a signed link to here and this asks Monday for a fresh one.
router.get('/asset/:id', async (req, res) => {
  const T = require('../lib/medium/templateRef');
  if (!T.checkAsset(req.params.id, req.query.exp, req.query.sig)) return res.status(404).end();
  try {
    const a = await T.assetLink(req.params.id);
    if (!a) return res.status(404).end();
    res.set('Cache-Control', 'private, max-age=600').redirect(302, a.url);
  } catch (e) {
    console.warn('[medium] asset', e.message);
    res.status(502).end();
  }
});

// ── the medium-brief plugin (Claude desktop / Cowork) calls a few routes with a service token instead of a session ──
// Header X-Medium-Token: <token> (or Authorization: Bearer <token>) = MEDIUM_SERVICE_TOKEN, else CAPTAIN_SERVICE_TOKEN.
// A Bearer value that isn't the service token is treated as a normal user JWT. The token is never logged.
const SERVICE_ROUTES = [['POST', /^\/generate$/], ['POST', /^\/freeform$/], ['POST', /^\/static-hooks\/generate$/], ['GET', /^\/briefs$/],
  ['GET', /^\/briefs\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i], ['GET', /^\/overview$/]];
function serviceTokenOk(got) {
  const want = process.env.MEDIUM_SERVICE_TOKEN || process.env.CAPTAIN_SERVICE_TOKEN || '';
  if (want.length < 32 || !got) return false;
  const a = Buffer.from(String(got)), b = Buffer.from(want);
  return a.length === b.length && require('crypto').timingSafeEqual(a, b);
}
router.use((req, res, next) => {
  const header = req.get('x-medium-token');
  const bearer = (String(req.get('authorization') || '').match(/^Bearer\s+(.+)$/i) || [])[1]?.trim() || null;
  const ok = serviceTokenOk(header || bearer);
  if (!ok) return header ? res.status(401).json({ error: 'Invalid Medium token' }) : next();
  if (!SERVICE_ROUTES.some(([m, re]) => m === req.method && re.test(req.path))) return res.status(403).json({ error: 'The Medium token can only create and read briefs' });
  const author = req.body?.author ? String(req.body.author).trim().slice(0, 80) : '';
  req.service = 'medium-plugin';
  req.user = { id: 'medium-plugin', name: author || 'Medium plugin', role: 'Editor' };
  return next();
});

router.use((req, res, next) => (req.service ? next() : verifyJWT(req, res, next)));
// Growth: only the routes middleware/auth.js lists (their own briefs — no settings, sources, keys, corpus, autopilot)
router.use((req, res, next) => ((RANK[req.user?.role] ?? -1) >= RANK.Editor || req.user?.super_admin || req.user?.role === 'Growth' || req.user?.role === 'Creative' ? next() : res.status(403).json({ error: 'Editor access required' })));
const requireAdmin = (req, res, next) => (isAdmin(req) ? next() : res.status(403).json({ error: 'Admin access required' }));
// Growth sees and acts on its own briefs only (Tomer, 17 Nov 2026: "their medium shouldn't create automatically")
router.use('/briefs/:id', async (req, res, next) => {
  if ((req.user?.role !== 'Growth' && req.user?.role !== 'Creative') || !UUID_RE.test(req.params.id)) return next();   // the Creative team too (25 Nov 2026)
  try {
    const { rows } = await db.query('SELECT author FROM medium_briefs WHERE id = $1', [req.params.id]);
    if (rows[0] && rows[0].author !== actorOf(req)) return res.status(404).json({ error: 'Not found' });
    next();
  } catch (e) { next(e); }
});

// ── Strategy Room ────────────────────────────────────────────────────────────
router.get('/overview', async (req, res) => {
  try {
    await seed().catch(() => null);
    const cfg = await getConfig();
    const [counts, beliefs, tests, donors, corpusRow, afterlife, worker, recent] = await Promise.all([
      db.query(`SELECT status, lane, COUNT(*)::int AS n FROM medium_briefs GROUP BY status, lane`),
      db.query(`SELECT * FROM medium_beliefs WHERE status <> 'retired' ORDER BY CASE status WHEN 'proven' THEN 0 WHEN 'testing' THEN 1 ELSE 2 END, id`),
      db.query(`SELECT * FROM medium_tests WHERE status IN ('idea', 'waiting', 'running', 'won', 'failed', 'inconclusive') ORDER BY created_at DESC LIMIT 30`),
      db.query(`SELECT brand, takes, usage_count FROM medium_donors ORDER BY usage_count DESC, brand LIMIT 8`),
      db.query(`SELECT COUNT(*) FILTER (WHERE NOT excluded)::int AS used, COUNT(*)::int AS total, MAX(ingested_at) AS at FROM medium_exemplars`),
      require('../lib/medium/afterlife').status(),
      db.query("SELECT captain_worker FROM settings WHERE brand_id = 'particle'").then(r => r.rows[0]?.captain_worker || null).catch(() => null),
      db.query(`SELECT id, status, source, lane, product, format, move, ticket_name, score->>'total' AS score, preflight->>'verdict' AS preflight, created_at FROM medium_briefs ORDER BY created_at DESC LIMIT 8`),
    ]);
    const articles = (await db.query(`SELECT id, lane, url, title, products, last_seen, opportunity FROM medium_articles ORDER BY opportunity, last_seen DESC NULLS LAST LIMIT 120`).catch(() => ({ rows: [] }))).rows;
    const ups = await require('../lib/medium/upspring').status();
    const upsAccount = await require('../lib/medium/upspringAccount').status();
    const upsRanks = await require('../lib/medium/ranks').status().catch(() => null);
    // honest health (13 Dec 2026): Higgsfield's connection and last catalog read, story-film briefs this week, and the
    // last Monday send — none of these call out, they read what's stored
    const [hfConn, hfState, sends] = await Promise.all([
      require('../lib/higgsfield').isConnected().catch(() => false),
      db.query(`SELECT medium_config->'higgsfield_state'->>'read_at' AS read_at, medium_config->'higgsfield_state'->>'error' AS error FROM settings WHERE brand_id = 'particle'`).then(r => r.rows[0] || {}).catch(() => ({})),
      db.query(`SELECT COUNT(*) FILTER (WHERE status = 'SUBMITTED' AND updated_at > NOW() - INTERVAL '7 days')::int AS sent_7d,
          COUNT(*) FILTER (WHERE status = 'APPROVED' AND error IS NOT NULL AND updated_at > NOW() - INTERVAL '7 days')::int AS failed_7d,
          COUNT(*) FILTER (WHERE move = 'HIGGSFIELD_DRAMA' AND created_at > NOW() - INTERVAL '7 days')::int AS films_7d,
          MAX(updated_at) FILTER (WHERE status = 'SUBMITTED') AS last_sent FROM medium_briefs`).then(r => r.rows[0] || {}).catch(() => ({})),
    ]);
    const market = (await db.query(`SELECT run_at, data->'summary' AS summary, (SELECT COUNT(*)::int FROM jsonb_array_elements(data->'ads') e WHERE (e->>'new')::boolean) AS new_ads,
        jsonb_array_length(COALESCE(data->'brands', '[]'::jsonb)) AS brands FROM medium_market_runs ORDER BY run_at DESC LIMIT 1`).catch(() => ({ rows: [] }))).rows[0] || null;
    res.json({
      counts: counts.rows, beliefs: beliefs.rows, tests: tests.rows, donors: donors.rows, recent: recent.rows,
      sources: {
        afterlife, upspring: { connected: !!ups.connected, reason: ups.reason || null, snapshot: !!cfg.upspring_snapshot }, upspring_account: { ...upsAccount, ranks: upsRanks, account_read_at: cfg.state?.account_read_at || null }, corpus: corpusRow.rows[0],
        monday: { submit: !!cfg.monday_submit, sent_7d: sends.sent_7d || 0, failed_7d: sends.failed_7d || 0, last_sent: sends.last_sent || null },
        worker: { alive: !!(worker?.at && Date.now() - new Date(worker.at).getTime() < 120000), at: worker?.at || null },
        higgsfield: { connected: !!hfConn, read_at: hfState.read_at || null, error: hfState.error || null, daily: !!cfg.higgsfield?.enabled, films_7d: sends.films_7d || 0 },
        corpus_auto_at: cfg.state?.corpus_at || null,
      },
      language_bank: cfg.language_bank || [], language: cfg.state?.language || null, holidays: calendar.upcoming(new Date(), 3),
      autopilot: { ...(cfg.autopilot || {}), last_run: cfg.state?.autopilot_at || null }, outcomes_at: cfg.state?.outcomes_at || null, monday_submit: !!cfg.monday_submit,
      digest: { ...(cfg.digest || {}), last_run: cfg.state?.digest_at || null, webhook: !!process.env.SLACK_CREATIVE_WEBHOOK_URL }, articles,
      mix: { current: cfg.lane_mix, history: cfg.state?.mix_history || [] }, market,
      options: { lanes: LANE_NAMES, moves: MOVES, products: PRODUCTS, kinds: KINDS.map(k => ({ id: k, label: KIND_LABEL[k] })), lane_rules: LANE_RULES },
    });
  } catch (err) { errorJson(res, err); }
});

// ── what it learns from ──────────────────────────────────────────────────────
router.get('/corpus', async (req, res) => {
  try {
    await seed().catch(() => null);
    const [stats, templates, donors, job, cfg] = await Promise.all([
      require('../lib/medium/corpus').corpusStats(),
      db.query(`SELECT * FROM medium_templates ORDER BY usage_count DESC, name`),
      db.query(`SELECT * FROM medium_donors ORDER BY usage_count DESC, brand`),
      db.query(`SELECT status, last_error, created_at, finished_at, result FROM captain_jobs WHERE kind = 'medium_ingest' ORDER BY id DESC LIMIT 1`),
      getConfig(),
    ]);
    res.json({ stats, templates: templates.rows, donors: donors.rows, ingest: job.rows[0] || null, style_guide_chars: String(cfg.style_guide || '').length, requesters: cfg.corpus.requesters, since: cfg.corpus.since });
  } catch (err) { errorJson(res, err); }
});

router.get('/corpus/exemplars', async (req, res) => {
  try {
    const where = [], params = [];
    const add = (sql, v) => { params.push(v); where.push(sql.replace('?', `$${params.length}`)); };
    if (req.query.q) { params.push(String(req.query.q)); const i = params.length; where.push(`(search @@ plainto_tsquery('simple', $${i}) OR name ILIKE '%' || $${i} || '%')`); }
    if (req.query.kind) add('kind = ?', String(req.query.kind));
    if (req.query.lane) add('lane = ?', String(req.query.lane));
    if (req.query.format) add('format = ?', String(req.query.format));
    if (req.query.excluded !== '1') where.push('NOT excluded');
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const { rows } = await db.query(
      `SELECT id, board_id, item_id, format, name, product, kind, lane, template, persona, tool_tokens, excluded, exclude_reason, monday_created, winner,
              left(coalesce(brief, first_update, ''), 600) AS brief, left(coalesce(script, copy, ''), 600) AS body
         FROM medium_exemplars ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY monday_created DESC NULLS LAST LIMIT ${limit}`, params);
    res.json({ exemplars: rows });
  } catch (err) { errorJson(res, err); }
});

router.post('/corpus/ingest', requireAdmin, async (req, res) => {
  try {
    const jobId = await enqueue('medium_ingest', { actor: actorOf(req) }, { dedupeKey: 'medium_ingest', priority: 4, maxAttempts: 2 });
    res.json({ queued: !!jobId, job_id: jobId, already_queued: !jobId });
  } catch (err) { errorJson(res, err); }
});

// ── writing briefs ───────────────────────────────────────────────────────────
function cleanRequest(b, actor) {
  const lane = LANE_NAMES.includes(b.lane) ? b.lane : 'Particle';
  const format = b.format === 'design' ? 'design' : 'video';
  const move = Object.keys(MOVES).includes(b.move) ? b.move : 'NEW_ANGLE';
  const str = (v, n = 300) => (v ? String(v).trim().slice(0, n) : null);
  const offer = b.offer && (b.offer.code || b.offer.tier || b.offer.ends) ? { code: str(b.offer.code, 30), tier: Number(b.offer.tier) || null, ends: str(b.offer.ends, 10) } : null;
  return {
    lane, format, move, kind: KINDS.includes(b.kind) ? b.kind : null, product: str(b.product, 120), note: str(b.note, 2000), template: str(b.template, 120),
    campaign: str(b.campaign, 120), offer, article_url: str(b.article_url, 500), source: str(b.source, 1000), author: actor,
    // transfers: where the concept comes from (one axis per test)
    source_product: str(b.source_product, 120), source_lane: LANE_NAMES.includes(b.source_lane) ? b.source_lane : null, source_format: ['video', 'design'].includes(b.source_format) ? b.source_format : null,
    // headline hooks: a winning static's headline, typed or picked
    headline: move === 'HEADLINE_HOOK' ? str(b.headline, 200) : null, headline_from: move === 'HEADLINE_HOOK' && b.headline ? `typed by ${actor}` : null, headline_edited: move === 'HEADLINE_HOOK' && !!b.headline,
  };
}

router.post('/generate', async (req, res) => {
  try {
    const actor = actorOf(req);
    const r = cleanRequest(req.body || {}, actor);
    if (!r.product) throw bad('Pick a product');
    if (r.move === 'HEADLINE_HOOK') { if (!r.headline) throw bad('Type the winning static’s headline'); r.format = 'video'; }
    const count = Math.min(Math.max(Number(req.body?.count) || 1, 1), 6);
    const batch = count > 1 ? require('crypto').randomUUID() : null;
    const ids = [];
    for (let k = 0; k < count; k++) {
      const { rows } = await db.query(
        `INSERT INTO medium_briefs (status, source, author, lane, product, format, move, request) VALUES ('QUEUED', 'generator', $1, $2, $3, $4, $5, $6) RETURNING id`,
        [actor, r.lane, r.product, r.format, r.move, JSON.stringify({ ...r, batch_id: batch, variant: k + 1, of: count })]);
      ids.push(rows[0].id);
      await enqueue('medium_generate', { brief_id: rows[0].id }, { dedupeKey: `medium_generate:${rows[0].id}`, priority: 8, maxAttempts: 1 });
    }
    res.json({ queued: ids.length, ids });
  } catch (err) { errorJson(res, err); }
});

router.post('/freeform', async (req, res) => {
  try {
    const actor = actorOf(req);
    const idea = String(req.body?.idea || '').trim();
    if (idea.length < 12) throw bad('Write the idea in a sentence or two');
    const refs = (Array.isArray(req.body?.references) ? req.body.references : []).map(x => String(x || '').trim()).filter(Boolean).slice(0, 8);
    const base = cleanRequest(req.body || {}, actor);
    const request = { idea: idea.slice(0, 6000), references: refs, lane: req.body?.lane ? base.lane : null, product: base.product, format: req.body?.format ? base.format : null, campaign: base.campaign, author: actor };
    const { rows } = await db.query(
      `INSERT INTO medium_briefs (status, source, author, lane, product, format, move, request) VALUES ('QUEUED', 'freeform', $1, $2, $3, $4, 'FREEFORM', $5) RETURNING id`,
      [actor, request.lane, request.product, request.format, JSON.stringify(request)]);
    await enqueue('medium_freeform', { brief_id: rows[0].id }, { dedupeKey: `medium_freeform:${rows[0].id}`, priority: 8, maxAttempts: 1 });
    res.json({ queued: 1, id: rows[0].id });
  } catch (err) { errorJson(res, err); }
});

// ── headline hooks: winning statics' headlines → video hooks ──────────────────
router.get('/static-hooks', async (req, res) => {
  try {
    const H = require('../lib/medium/headlines');
    res.json(await H.staticWinners({ lane: LANE_NAMES.includes(req.query.lane) ? req.query.lane : null, product: req.query.product ? String(req.query.product).slice(0, 120) : null, limit: 40 }));
  } catch (err) { errorJson(res, err); }
});

// read the headline off the ad image itself (~0.2¢); cached per creative
router.post('/static-hooks/read', async (req, res) => {
  try {
    const H = require('../lib/medium/headlines');
    const all = await H.staticWinners({ limit: 60 });
    const w = (all.items || []).find(x => x.key === String(req.body?.key || ''));
    if (!w) throw bad('That static is not among the current winners');
    res.json(await H.readFromImage(w));
  } catch (err) { errorJson(res, err); }
});

router.post('/static-hooks/generate', async (req, res) => {
  try {
    const actor = actorOf(req);
    const H = require('../lib/medium/headlines');
    const picks = (Array.isArray(req.body?.items) ? req.body.items : []).slice(0, 8);
    if (!picks.length) throw bad('Pick at least one static');
    const all = await H.staticWinners({ limit: 60 });
    if (!all.available) throw bad(`Upspring winners are unavailable: ${all.reason}`);
    const byKey = new Map(all.items.map(w => [w.key, w]));
    const batch = picks.length > 1 ? require('crypto').randomUUID() : null;
    const ids = [], skipped = [];
    for (const p of picks) {
      const w = byKey.get(String(p.key || ''));
      const headline = H.cleanHeadline(p.headline) || w?.headline;
      if (!w || !headline) { skipped.push(p.key); continue; }
      const edited = !!p.headline && headline.toLowerCase() !== String(w.headline || '').toLowerCase();
      const request = { lane: w.lane, format: 'video', move: 'HEADLINE_HOOK', product: w.product, source: H.sourceLine(w), source_key: w.key, author: actor, batch_id: batch,
        headline, headline_from: edited ? `typed by ${actor}` : w.headline_from || 'brief', headline_edited: edited, thumb: w.thumb || null, note: p.note ? String(p.note).slice(0, 1000) : null };
      const { rows } = await db.query(`INSERT INTO medium_briefs (status, source, author, lane, product, format, move, request) VALUES ('QUEUED', 'generator', $1, $2, $3, 'video', 'HEADLINE_HOOK', $4) RETURNING id`,
        [actor, w.lane, w.product, JSON.stringify(request)]);
      ids.push(rows[0].id);
      await enqueue('medium_generate', { brief_id: rows[0].id }, { dedupeKey: `medium_generate:${rows[0].id}`, priority: 8, maxAttempts: 1 });
    }
    res.json({ queued: ids.length, ids, skipped });
  } catch (err) { errorJson(res, err); }
});

// ── Upspring account: Particle's own ads → "what won" (Upspring ranks) ─────────
router.get('/upspring', async (req, res) => {
  try { res.json({ account: await require('../lib/medium/upspringAccount').status(), ranks: await require('../lib/medium/ranks').status() }); } catch (err) { errorJson(res, err); }
});
router.post('/upspring/connect', requireAdmin, async (req, res) => {
  try { res.json({ url: await require('../lib/medium/upspringAccount').startConnect({ redirectUri: `${appBase(req)}/api/medium/upspring/callback`, actor: actorOf(req) }) }); } catch (err) { errorJson(res, err); }
});
router.delete('/upspring', requireAdmin, async (req, res) => {
  try { res.json(await require('../lib/medium/upspringAccount').disconnect()); } catch (err) { errorJson(res, err); }
});
router.post('/upspring/sync-read', requireAdmin, async (req, res) => {
  try {
    const jobId = await enqueue('medium_account_read', { actor: actorOf(req) }, { dedupeKey: 'medium_account_read', priority: 4, maxAttempts: 1 });
    res.json({ queued: !!jobId, already_queued: !jobId });
  } catch (err) { errorJson(res, err); }
});
router.post('/upspring/refresh', requireAdmin, async (req, res) => {
  try {
    const jobId = await enqueue('medium_ranks', { actor: actorOf(req) }, { dedupeKey: 'medium_ranks', priority: 4, maxAttempts: 1 });
    res.json({ queued: !!jobId, already_queued: !jobId });
  } catch (err) { errorJson(res, err); }
});

// ── Brand websites → the Brain (shared with Captain Caption) ─────────────────
// ── Customer surveys (PFM Surveys) — the key is pasted once (sealed), synced daily ──
router.get('/surveys', async (req, res) => {
  try { res.json(await require('../lib/medium/surveys').status()); } catch (err) { errorJson(res, err); }
});
router.put('/surveys/key', requireAdmin, async (req, res) => {
  try {
    const r = await require('../lib/medium/surveys').connect(req.body?.api_key, { user: req.user });
    await enqueue('medium_surveys_sync', { reason: 'connected' }, { dedupeKey: 'medium_surveys_sync', priority: 4, maxAttempts: 1 }).catch(() => null);
    res.json({ ok: true, ...r });
  } catch (err) { errorJson(res, err); }
});
router.delete('/surveys/key', requireAdmin, async (req, res) => {
  try { await require('../lib/medium/surveys').disconnect(); res.json({ ok: true }); } catch (err) { errorJson(res, err); }
});
router.post('/surveys/sync', async (req, res) => {
  try { res.json({ ok: true, job: await enqueue('medium_surveys_sync', { reason: 'manual', by: actorOf(req) }, { dedupeKey: 'medium_surveys_sync', priority: 4, maxAttempts: 1 }) }); } catch (err) { errorJson(res, err); }
});

// ── Who's buying (OuterSignal's weekly email, pasted) ──
router.get('/buyer-signal', async (req, res) => {
  try { res.json({ weeks: await require('../lib/medium/buyerSignal').latest(8) }); } catch (err) { errorJson(res, err); }
});
router.post('/buyer-signal', require('../lib/archived').closedPart('medium-learning'), async (req, res) => {
  try { res.json({ ok: true, week: await require('../lib/medium/buyerSignal').add(req.body?.text, { user: req.user }) }); } catch (err) { errorJson(res, err); }
});

router.get('/brand-sites', async (req, res) => {
  try { res.json({ sites: await require('../lib/captain/site').status() }); } catch (err) { errorJson(res, err); }
});
router.post('/brand-sites/:brand/read', requireAdmin, async (req, res) => {
  try {
    const brand = String(req.params.brand).slice(0, 60);
    const jobId = await enqueue('brand_site_read', { brand }, { dedupeKey: `brand_site_read:${brand}`, priority: 4, maxAttempts: 1 });
    res.json({ queued: !!jobId, already_queued: !jobId });
  } catch (err) { errorJson(res, err); }
});
// A store that isn't open yet: its password (admin only; stored, never sent back — the list shows only that one is set)
router.put('/brand-sites/:brand/password', requireAdmin, async (req, res) => {
  try { res.json(await require('../lib/captain/site').setPassword(String(req.params.brand).slice(0, 60), String(req.body?.password || ''))); } catch (err) { errorJson(res, err); }
});
router.put('/brand-sites/:brand', requireAdmin, async (req, res) => {
  try { res.json(await require('../lib/captain/site').setUrl(String(req.params.brand).slice(0, 60), String(req.body?.url || ''))); } catch (err) { errorJson(res, bad('Type the website, e.g. www.brand.com')); }
});

// ── Mass production: plain words → a plan → many briefs ──────────────────────
router.post('/mass/plan', async (req, res) => {
  try {
    const text = String(req.body?.request || '').trim();
    if (text.length < 10) throw bad('Write what you need in a sentence or two');
    res.json(await require('../lib/medium/mass').planMass(text));
  } catch (err) { errorJson(res, err); }
});
router.post('/mass/produce', async (req, res) => {
  try { res.json(await require('../lib/medium/mass').produce(req.body?.plan, { actor: actorOf(req), request: req.body?.request })); } catch (err) { errorJson(res, err); }
});

// ── Higgsfield story films ───────────────────────────────────────────────────
router.get('/higgsfield', async (req, res) => {
  try { res.json(await require('../lib/medium/higgsfield').overview()); } catch (err) { errorJson(res, err); }
});
router.post('/higgsfield/refresh', async (req, res) => {
  try { res.json(await require('../lib/medium/higgsfield').refresh()); } catch (err) { errorJson(res, err); }
});
// { brand?, product_key?, card_id?, look: realistic | stylized | any, length: 40|60|90|120, count: 1–10, note? } — empty = Medium picks
// brand: any studio brand (Particle by default); product_key from GET /higgsfield brands[].products[].key (product_id = old name)
router.post('/higgsfield/briefs', async (req, res) => {
  try {
    const H = require('../lib/medium/higgsfield');
    const b = req.body || {};
    const ov = await H.overview();
    if (!ov.catalog?.cards?.length) return res.status(409).json({ error: 'Medium hasn’t read the Ads Studio catalog yet — press “Read Ads Studio now”' });
    const count = Math.min(10, Math.max(1, Number(b.count) || 1));
    const look = ['realistic', 'stylized'].includes(b.look) ? b.look : 'realistic';
    const brand = (ov.brands || []).find(x => x.name === (b.brand || 'Particle'));
    if (!brand) return res.status(400).json({ error: `Unknown brand “${String(b.brand).slice(0, 40)}”` });
    const key = b.product_key || (b.product_id ? `hf:${b.product_id}` : '');
    // a product you pick is used as it is (even one whose Ads Studio copy is still being written); Medium's own picks take
    // ready products — for Particle, the ones set up in Ads Studio
    let products = key ? brand.products.filter(p => p.key === key).map(p => ({ ...p, ready: true }))
      : brand.products.filter(p => p.ready && (brand.name !== 'Particle' || p.ads_studio));
    if (!products.length) return res.status(400).json({ error: key ? `That product isn’t one of ${brand.name}’s` : `No ${brand.name} products to pick from` });
    const catalog = { ...ov.catalog, products: products.map(p => ({ ...p, brand: brand.name })) };
    const card = b.card_id ? ov.catalog.cards.find(c => c.id === b.card_id) : null;
    if (b.card_id && !card) return res.status(400).json({ error: 'That story card is no longer in Ads Studio' });
    const picked = H.pickDaily({ catalog: card ? { ...catalog, cards: [card] } : { ...catalog, cards: catalog.cards.filter(c => look === 'any' || c.realistic === (look === 'realistic')) },
      n: count, realisticShare: card ? (card.realistic ? 1 : 0) : (look === 'stylized' ? 0 : 1), length: H.lengthOf(b.length || 60), dayIndex: 0 });
    if (!picked.length) return res.status(400).json({ error: 'No story card fits — pick another look' });
    res.json(await H.queue(picked.map(x => ({ ...x, brand_in_ads_studio: brand.ads_studio })), { author: actorOf(req), source: 'manual', note: b.note ? String(b.note).slice(0, 1500) : null }));
  } catch (err) { errorJson(res, err); }
});

// ── Market Watch (Upspring Public API) ───────────────────────────────────────
router.get('/market', async (req, res) => {
  try {
    const M = require('../lib/medium/market');
    const U = require('../lib/medium/upspring');
    const [run, cfg, st] = [await M.latest(), await getConfig(), await U.status()];
    res.json({ connected: st.connected, reason: st.reason || null, run: run ? { ...run.data, id: run.id, run_at: run.run_at, calls: run.calls } : null, watch: cfg.market_watch || {}, refreshing: !!cfg.state?.market_at && !run });
  } catch (err) { errorJson(res, err); }
});
router.post('/market/refresh', requireAdmin, async (req, res) => {
  try {
    const jobId = await enqueue('medium_market', { actor: actorOf(req) }, { dedupeKey: 'medium_market', priority: 4, maxAttempts: 1 });
    res.json({ queued: !!jobId, already_queued: !jobId });
  } catch (err) { errorJson(res, err); }
});
router.post('/market/brands', requireAdmin, async (req, res) => {
  try { res.json(await require('../lib/medium/market').watchBrand(req.body?.domain)); } catch (err) { errorJson(res, err); }
});
router.delete('/market/brands/:id', requireAdmin, async (req, res) => {
  try { res.json(await require('../lib/medium/market').unwatchBrand(req.params.id)); } catch (err) { errorJson(res, err); }
});

// ── the queue ────────────────────────────────────────────────────────────────
router.get('/briefs', async (req, res) => {
  try {
    await require('../lib/medium/writer').ensureProgress();
    const where = [], params = [];
    const add = (sql, v) => { params.push(v); where.push(sql.replace('?', `$${params.length}`)); };
    if (req.query.status) add('status = ANY(?)', String(req.query.status).split(','));
    if (req.query.lane) add('lane = ?', String(req.query.lane));
    if (req.query.source) add('source = ?', String(req.query.source));
    if (req.query.ids) add('id = ANY(?::uuid[])', String(req.query.ids).split(',').filter(x => UUID_RE.test(x)));
    if (req.user?.role === 'Growth' || req.user?.role === 'Creative' || req.query.mine === '1') add('author = ?', actorOf(req));   // Growth / Creative: their own briefs only
    const { rows } = await db.query(
      `SELECT id, status, source, author, lane, product, format, move, kind, ticket_name, fields->>'hook' AS hook, fields->>'why' AS why,
              (score->>'total')::int AS score, score->>'band' AS band, preflight->>'verdict' AS preflight, (preflight->>'must_fix')::int AS must_fix, preflight->'issues' AS pf_issues,
              style->'passed' AS style_passed, error, cost_usd, reviewer, review_reason, created_at, updated_at, progress, request->>'note' AS note, request->>'headline' AS req_headline
         FROM medium_briefs ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC LIMIT 1000`, params);   // was 200: older briefs never reached the Briefs filters (13 Dec 2026)
    res.json({ briefs: rows.map(({ pf_issues, ...r }) => { const pf = cleanPreflight({ verdict: r.preflight, must_fix: r.must_fix, issues: pf_issues }); return pf && Array.isArray(pf_issues) ? { ...r, preflight: pf.verdict, must_fix: pf.must_fix } : r; }) });
  } catch (err) { errorJson(res, err); }
});

router.get('/briefs/:id', async (req, res) => {
  try {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Not found' });
    const { rows } = await db.query('SELECT * FROM medium_briefs WHERE id = $1', [req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: 'Not found' });
    const b = cleanBrief(rows[0]);
    const examples = b.exemplar_ids?.length ? (await db.query('SELECT id, board_id, item_id, name, kind, lane, product FROM medium_exemplars WHERE id = ANY($1::int[])', [b.exemplar_ids])).rows : [];
    // the reference it was written from — shown full size in the brief, uploaded to Monday on approval
    const references = await require('../lib/medium/templateRef').withTemplate(b, { upspringLink: (await getConfig().catch(() => ({}))).upspring_link });
    // the campaign it goes into on Monday (and the board's campaigns to pick another) — never fails the brief
    const campaign = await campaignInfo(b).catch(() => null);
    // a story film, read into beats (13 Dec 2026: "super unclear and tangled") — the current version and each other version
    const SF = require('../lib/medium/storyFilm');
    const film = SF.isStoryFilm(b) ? SF.storyFilm(b.fields || {}) : null;
    const films = film ? Object.fromEntries(Object.entries(b.versions || {}).filter(([, v]) => v?.fields).map(([k, v]) => [k, SF.storyFilm(v.fields)])) : {};
    // where this score sits among the last 30 days of briefs ("why are my briefs 67?" — the scorer rarely goes past 77)
    const total = Number(b.score?.total);
    const rank = Number.isFinite(total) ? (await db.query(`SELECT COUNT(*)::int AS n, COUNT(*) FILTER (WHERE (score->>'total')::int < $1)::int AS below, MAX((score->>'total')::int) AS top
        FROM medium_briefs WHERE score ? 'total' AND (score->>'total') IS NOT NULL AND created_at > NOW() - INTERVAL '30 days'`, [total]).catch(() => ({ rows: [] }))).rows[0] || null : null;
    res.json({ brief: { ...b, brief_text: require('../lib/medium/style').composeBrief(b.fields || {}), film, films, score_rank: rank?.n ? { n: rank.n, below: rank.below, top: rank.top } : null }, examples, references, campaign });
  } catch (err) { errorJson(res, err); }
});

/** { name, why, exists, group, options: the board's campaigns } for a brief. */
async function campaignInfo(b) {
  const { BOARDS } = require('../lib/medium/config');
  const C = require('../lib/medium/campaign');
  const G = require('../lib/studio/campaignGroups');
  const format = b.format === 'design' ? 'design' : 'video';
  const labels = (await require('../lib/medium/monday').boardLabels(BOARDS[format].board_id))[BOARDS[format].columns.campaign] || [];
  const c = C.campaignFor(b, { labels });
  const gcfg = await G.getConfig().catch(() => ({}));
  const groups = G.groupsOf(gcfg);
  const groupOf = (n) => groups.find(g => g.key === G.groupOf(n, gcfg)) || null;
  return { ...c, exists: labels.some(l => C.same(l, c.name)), group: groupOf(c.name), options: labels.map(l => ({ name: l, group: G.groupOf(l, gcfg) })), groups,
    ticket: require('../lib/medium/monday').ticketName(b, c.name), set_by_person: !!String(b.request?.campaign || '').trim() };
}

function diffFields(before = {}, after = {}) {
  const out = {};
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null)) out[k] = { from: before[k] ?? null, to: after[k] ?? null };
  }
  return out;
}

router.put('/briefs/:id', async (req, res) => {
  try {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Not found' });
    const b = (await db.query('SELECT * FROM medium_briefs WHERE id = $1', [req.params.id])).rows[0];
    if (!b) return res.status(404).json({ error: 'Not found' });
    // The campaign (which Campaign Tracker group it lands in) can change until it's on Monday — no re-check needed
    if (req.body?.campaign !== undefined && !req.body.fields && !req.body.version && !req.body.recheck && !req.body.ticket_name) {
      if (!['PENDING_REVIEW', 'DROPPED', 'APPROVED'].includes(b.status)) throw bad('It’s on Monday already — change the campaign there', 409);
      const name = String(req.body.campaign || '').replace(/\s+/g, ' ').trim().slice(0, 120);
      await db.query(`UPDATE medium_briefs SET request = (COALESCE(request, '{}'::jsonb) - 'campaign' - 'campaign_by') || CASE WHEN $2::text = '' THEN '{}'::jsonb ELSE jsonb_build_object('campaign', $2::text, 'campaign_by', $3::text) END,
        edits = COALESCE(edits, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('at', NOW(), 'by', $3::text, 'diff', jsonb_build_object('campaign', jsonb_build_object('from', request->>'campaign', 'to', NULLIF($2::text, ''))))), updated_at = NOW() WHERE id = $1`,
      [b.id, name, actorOf(req)]);
      const fresh = (await db.query('SELECT * FROM medium_briefs WHERE id = $1', [b.id])).rows[0];
      return res.json({ ok: true, campaign: await campaignInfo(fresh).catch(() => null) });
    }
    if (!['PENDING_REVIEW', 'DROPPED'].includes(b.status)) throw bad(`A ${b.status.toLowerCase()} brief can't be edited`, 409);
    const actor = actorOf(req);
    const W = require('../lib/medium/writer');
    const { styleCheck } = require('../lib/medium/style');
    let fields = b.fields || {}, ticket = b.ticket_name, extra = {};
    // freeform: pick which version becomes the brief
    if (req.body?.version && b.versions?.[req.body.version]) {
      const v = b.versions[req.body.version];
      fields = v.fields; ticket = v.ticket_name;
      extra = { lines: v.lines, score: v.score, preflight: v.preflight, style: v.style, kind: v.kind };
    }
    if (req.body?.fields) fields = { ...fields, ...Object.fromEntries(Object.entries(req.body.fields).filter(([k]) => ['why', 'test', 'hook', 'vo_style', 'brief', 'script', 'copy', 'donts', 'sizes', 'duration', 'video_type', 'template', 'persona', 'donor'].includes(k))) };
    if (req.body?.ticket_name) ticket = String(req.body.ticket_name).slice(0, 300);
    const diff = diffFields(b.fields, fields);
    if (ticket !== b.ticket_name) diff.ticket_name = { from: b.ticket_name, to: ticket };
    const textChanged = ['brief', 'script', 'copy', 'hook'].some(k => diff[k]);
    const style = styleCheck({ format: b.format, kind: extra.kind || b.kind, move: b.move, lane: b.lane, fields }, { laneFirst: W.laneFirstFor(b.lane, b.format) });
    let lines = extra.lines || b.lines, preflight = extra.preflight || b.preflight, score = extra.score || b.score, cost = Number(b.cost_usd) || 0;
    // Words changed (or "Check again") → new line list, Captain pre-flight AND the score + guardrails gate again,
    // so fixing a blocked line by hand actually unblocks the brief
    if (textChanged || req.body?.recheck) {
      const cfg = await getConfig();
      const r = await W.relines(fields, b.format);
      lines = r.lines; cost += r.cost;
      const out = { ticket_name: ticket, fields, lines, evidence: b.evidence?.items || [] };
      const [pf, ctx] = await Promise.all([W.preflight(b, out), W.buildContext({ ...(b.request || {}), lane: b.lane, format: b.format, product: b.product, move: b.move === 'FREEFORM' ? 'NEW_ANGLE' : b.move, kind: extra.kind || b.kind }, cfg)]);
      preflight = pf; cost += pf.cost || 0;
      const s = await W.score(out, ctx, cfg, { selfId: b.id });
      score = s.score; cost += s.cost;
    }
    const edits = [...(b.edits || []), ...(Object.keys(diff).length ? [{ at: new Date().toISOString(), by: actor, diff, version: req.body?.version || null }] : [])];
    await W.setRow(b.id, { ...extra, fields, ticket_name: ticket, lines, preflight, score, style: { ...style, rewrites: b.style?.rewrites || 0, edited: Object.keys(diff).length > 0 || !!b.style?.edited }, edits, cost_usd: cost,
      status: b.status === 'DROPPED' && style.passed ? 'PENDING_REVIEW' : b.status });
    res.json({ ok: true, style, preflight, score });
  } catch (err) { errorJson(res, err); }
});

router.post('/briefs/:id/approve', async (req, res) => {
  try {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Not found' });
    const b = cleanBrief((await db.query('SELECT * FROM medium_briefs WHERE id = $1', [req.params.id])).rows[0]);
    if (!b) return res.status(404).json({ error: 'Not found' });
    if (b.status !== 'PENDING_REVIEW') throw bad(`This brief is ${b.status.toLowerCase().replace('_', ' ')}`, 409);
    const reason = String(req.body?.override_reason || '').trim();
    const mustFix = Number(b.preflight?.must_fix) || 0;
    const needsReason = [];
    if (b.preflight?.verdict === 'error' || b.preflight?.verdict == null) needsReason.push("Captain Caption couldn't check it");
    if (mustFix) needsReason.push(`${mustFix} must-fix from Captain Caption`);
    if (b.score?.band === 'blocked') needsReason.push(`guardrails: ${(b.score.guardrails?.blocks || (b.score.guardrails?.violations || []).map(v => (typeof v === 'string' ? v : v.text))).join('; ')}`);
    else if (b.score?.band === 'below_bar') needsReason.push(`score ${b.score.total} is below the bar (65)`);
    if (needsReason.length && (!reason || !isAdmin(req))) throw bad(`Approval locked — ${needsReason.join(' · ')}. ${isAdmin(req) ? 'Approve with an override reason (logged).' : 'An admin can approve with an override reason.'}`, 409);
    const cfg = await getConfig();
    const reviewReason = needsReason.length ? `Override: ${reason} (${needsReason.join(' · ')})` : null;
    await db.query(
      `UPDATE medium_briefs SET status = 'APPROVED', reviewer = $2, reviewed_at = NOW(), review_reason = $3, updated_at = NOW() WHERE id = $1`,
      [b.id, actorOf(req), reviewReason]);
    await require('../lib/medium/transfer').createTest(b).catch(e => console.warn('[medium] test row:', e.message));   // its Test: line, scored by AfterLife once it ships
    if (!cfg.monday_submit) return res.json({ ok: true, status: 'APPROVED', monday: 'Shadow mode — nothing was created on Monday' });
    const r = await submitToMonday({ ...b, review_reason: reviewReason }, req, cfg);
    res.json({ ok: true, status: r.ok ? 'SUBMITTED' : 'APPROVED', monday: r.message, item_id: r.item_id || null });
  } catch (err) { errorJson(res, err); }
});

/**
 * Approved brief → Monday ticket (CP's token, "Form Requests" group, lane in the name) + evidence update, then
 * Captain Caption locks the approved on-screen text to the new item. Never throws: a Monday failure leaves the brief
 * APPROVED with the reason, and "Create on Monday" can try again.
 */
async function submitToMonday(b, req, cfg) {
  try {
    // their own Monday when they've connected it (the ticket and the brief show as theirs), else CP's account
    const user = await require('../lib/mondayUser').tokenFor(req.user?.id).catch(() => null);
    const r = await require('../lib/medium/monday').submitBrief(b, { approver: actorOf(req), approverEmail: req.user?.email, cfg, user });
    let captain = '';
    if (b.preflight?.check_id) {
      const override = Number(b.preflight.must_fix) > 0 ? { by: actorOf(req), reason: b.review_reason || 'Approved in Medium' } : null;
      captain = await require('../lib/captain/brief').attachApproved(b.preflight.check_id, { item_id: r.item_id, board_id: r.board_id, actor: `Medium · ${actorOf(req)}`, override })
        .then(x => ` · approved text locked (Captain update ${x.monday_update})`).catch(e => ` · approved text not locked: ${e.message}`);
    }
    await db.query(`UPDATE medium_briefs SET status = 'SUBMITTED', monday_item_id = $2, error = NULL, updated_at = NOW(),
      evidence = COALESCE(evidence, '{}'::jsonb) || jsonb_build_object('monday_refs', $3::jsonb),
      request = COALESCE(request, '{}'::jsonb) || CASE WHEN $4::text IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('campaign', $4::text) END WHERE id = $1`,
    [b.id, r.item_id, JSON.stringify({ attached: r.references?.attached || [], failed: r.references?.failed || [], at: new Date().toISOString() }), r.campaign || null]);
    const n = r.references?.attached?.length || 0;
    const refNote = n ? ` · reference attached (${n} file${n === 1 ? '' : 's'} in Relevant Files)` : '';
    const campNote = r.campaign ? ` · campaign “${r.campaign}”` : '';
    const made = [r.folders?.dropbox && 'Dropbox', r.folders?.frame && 'Frame.io'].filter(Boolean);
    const folderNote = made.length ? ` · ${made.join(' + ')} folder${made.length > 1 ? 's' : ''} made` : '';
    return { ok: true, item_id: r.item_id, message: `Created on Monday${r.as_user ? ' as you' : ''} (item ${r.item_id})${campNote}${folderNote}${refNote}${captain}${r.skipped.length ? ` · not set: ${r.skipped.join('; ')}` : ''}` };
  } catch (e) {
    await db.query(`UPDATE medium_briefs SET error = $2, updated_at = NOW() WHERE id = $1`, [b.id, `Monday: ${String(e.message).slice(0, 500)}`]).catch(() => null);
    return { ok: false, message: `Approved, but Monday creation failed: ${e.message} — use "Create on Monday" to try again` };
  }
}

router.post('/briefs/:id/submit', async (req, res) => {
  try {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Not found' });
    const cfg = await getConfig();
    if (!cfg.monday_submit) throw bad('Monday submission is off (shadow mode) — an admin can turn it on in “What it learns from”', 409);
    const b = (await db.query('SELECT * FROM medium_briefs WHERE id = $1', [req.params.id])).rows[0];
    if (!b) return res.status(404).json({ error: 'Not found' });
    if (b.status !== 'APPROVED') throw bad(b.status === 'SUBMITTED' ? 'Already on Monday' : 'Approve it first', 409);
    const r = await submitToMonday(b, req, cfg);
    if (!r.ok) return res.status(502).json({ error: r.message });
    res.json({ ok: true, status: 'SUBMITTED', monday: r.message, item_id: r.item_id });
  } catch (err) { errorJson(res, err); }
});

/** (admin) Put the tickets Medium created before campaigns existed into their campaign. { dry: true } only shows what it would do. */
router.post('/campaigns/backfill', requireAdmin, async (req, res) => {
  try { res.json({ results: await require('../lib/medium/campaign').backfill({ dry: !!req.body?.dry }) }); } catch (err) { errorJson(res, err); }
});

router.post('/briefs/:id/reject', async (req, res) => {
  try {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Not found' });
    const reason = String(req.body?.reason || '').trim();
    if (!reason) throw bad('Say why — Medium learns from rejections');
    const { rowCount } = await db.query(
      `UPDATE medium_briefs SET status = 'REJECTED', reviewer = $2, reviewed_at = NOW(), review_reason = $3, updated_at = NOW() WHERE id = $1 AND status IN ('PENDING_REVIEW', 'DROPPED', 'ERROR')`,
      [req.params.id, actorOf(req), reason.slice(0, 1000)]);
    if (!rowCount) throw bad('Only briefs waiting for review can be rejected', 409);
    res.json({ ok: true });
  } catch (err) { errorJson(res, err); }
});

router.post('/briefs/:id/regenerate', async (req, res) => {
  try {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Not found' });
    const b = (await db.query('SELECT * FROM medium_briefs WHERE id = $1', [req.params.id])).rows[0];
    if (!b) return res.status(404).json({ error: 'Not found' });
    const request = { ...(b.request || {}), batch_id: null, regenerated_from: b.id, note: req.body?.note ? String(req.body.note).slice(0, 2000) : b.request?.note || null };
    const { rows } = await db.query(
      `INSERT INTO medium_briefs (status, source, author, lane, product, format, move, request) VALUES ('QUEUED', $1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [b.source, actorOf(req), b.lane, b.product, b.format, b.move, JSON.stringify(request)]);
    await enqueue(b.source === 'freeform' ? 'medium_freeform' : 'medium_generate', { brief_id: rows[0].id }, { dedupeKey: `medium_generate:${rows[0].id}`, priority: 8, maxAttempts: 1 });
    res.json({ queued: 1, id: rows[0].id });
  } catch (err) { errorJson(res, err); }
});

// ── settings, affinity, beliefs ──────────────────────────────────────────────
router.get('/config', async (req, res) => {
  try { res.json({ config: await getConfig() }); } catch (err) { errorJson(res, err); }
});
router.put('/config', requireAdmin, async (req, res) => {
  try { res.json({ config: await saveConfig(req.body || {}) }); } catch (err) { errorJson(res, err); }
});
router.get('/affinity', async (req, res) => {
  try { await seed().catch(() => null); res.json({ affinity: (await db.query('SELECT * FROM medium_affinity ORDER BY cluster, source, target')).rows }); } catch (err) { errorJson(res, err); }
});
router.get('/beliefs', async (req, res) => {
  try { res.json({ beliefs: (await db.query('SELECT * FROM medium_beliefs ORDER BY id')).rows }); } catch (err) { errorJson(res, err); }
});
router.put('/beliefs/:id', requireAdmin, async (req, res) => {
  try {
    const status = req.body?.status;
    if (!['proven', 'testing', 'assumption', 'retired'].includes(status)) throw bad('Status must be proven, testing, assumption or retired');
    const { rows } = await db.query(
      `UPDATE medium_beliefs SET status = $2, override = jsonb_build_object('by', $3::text, 'at', NOW(), 'from', status, 'reason', $4::text), last_reviewed = NOW() WHERE id = $1 RETURNING *`,
      [Number(req.params.id), status, actorOf(req), String(req.body?.reason || '').slice(0, 500)]);
    if (!rows[0]) return res.status(404).json({ error: 'Not found' });
    res.json({ belief: rows[0] });
  } catch (err) { errorJson(res, err); }
});

// ── improve loop ─────────────────────────────────────────────────────────────
router.post('/briefs/:id/improve', async (req, res) => {
  try {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Not found' });
    const b = (await db.query('SELECT * FROM medium_briefs WHERE id = $1', [req.params.id])).rows[0];
    if (!b) return res.status(404).json({ error: 'Not found' });
    if (!require('../lib/medium/writer').canImprove(b)) throw bad(b.versions?.improved ? 'No more rounds — the last one gained less than 3 points, or 3 rounds are done' : 'Nothing to improve — the panel suggested no fixes', 409);
    const jobId = await enqueue('medium_improve', { brief_id: b.id }, { dedupeKey: `medium_improve:${b.id}`, priority: 8, maxAttempts: 1 });
    res.json({ queued: !!jobId });
  } catch (err) { errorJson(res, err); }
});

// ── Holiday Builder ──────────────────────────────────────────────────────────
const holiday = () => require('../lib/medium/holiday');
async function holidayPlan(body) {
  const facts = await require('../lib/captain/brain').loadFacts({ brand: 'Particle' });
  return holiday().planHoliday(body || {}, { prices: facts.prices });
}
router.post('/holiday/plan', async (req, res) => {
  try { res.json({ plan: await holidayPlan(req.body), templates: { static: holiday().STATIC_TEMPLATES, video: holiday().VIDEO_TEMPLATES } }); } catch (err) { errorJson(res, err); }
});
router.post('/holiday/generate', async (req, res) => {
  try {
    const plan = await holidayPlan(req.body);
    if (!plan.parents.length) throw bad('Pick at least one product and one template');
    if (plan.parents.length > 120) throw bad(`${plan.parents.length} parent briefs is too many in one go (120 at most) — split the campaign`);
    if (req.body?.confirm !== plan.parents.length) throw bad(`Confirm the number of parent briefs (${plan.parents.length}, about $${plan.est_cost})`, 409);
    res.json({ ...(await holiday().generateParents(plan, { actor: actorOf(req) })), plan: { holiday: plan.holiday, counts: plan.counts, est_cost: plan.est_cost } });
  } catch (err) { errorJson(res, err); }
});
router.get('/holiday/campaigns', async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT request->>'holiday_batch' AS batch_id, MIN(request->'holiday'->>'name') AS holiday, COUNT(*)::int AS briefs,
              COUNT(*) FILTER (WHERE status IN ('QUEUED', 'WRITING'))::int AS writing, COUNT(*) FILTER (WHERE status = 'PENDING_REVIEW')::int AS waiting,
              COUNT(*) FILTER (WHERE status IN ('APPROVED', 'SUBMITTED'))::int AS approved, MIN(created_at) AS created_at
         FROM medium_briefs WHERE request->>'holiday_batch' IS NOT NULL GROUP BY 1 ORDER BY MIN(created_at) DESC LIMIT 20`);
    res.json({ campaigns: rows });
  } catch (err) { errorJson(res, err); }
});
router.get('/holiday/:batch', async (req, res) => {
  try {
    if (!UUID_RE.test(req.params.batch)) return res.status(404).json({ error: 'Not found' });
    const { rows } = await db.query(
      `SELECT id, status, source, lane, product, format, kind, ticket_name, (score->>'total')::int AS score, score->>'band' AS band, preflight->>'verdict' AS preflight,
              (preflight->>'must_fix')::int AS must_fix, request->'holiday' AS holiday, request->>'derivative' AS derivative, error, cost_usd, created_at
         FROM medium_briefs WHERE request->>'holiday_batch' = $1 ORDER BY source, product, created_at`, [req.params.batch]);
    res.json({ briefs: rows });
  } catch (err) { errorJson(res, err); }
});
// Captain Caption's campaign-wide pre-flight over every parent: one code, one end date, one price per product × tier
router.post('/holiday/:batch/preflight', async (req, res) => {
  try {
    if (!UUID_RE.test(req.params.batch)) return res.status(404).json({ error: 'Not found' });
    const { rows } = await db.query(`SELECT * FROM medium_briefs WHERE request->>'holiday_batch' = $1 AND source = 'holiday' AND status IN ('PENDING_REVIEW', 'APPROVED') AND jsonb_array_length(lines) > 0`, [req.params.batch]);
    if (!rows.length) throw bad('No written parent briefs yet');
    const h = rows[0].request?.holiday || {};
    const r = await require('../lib/captain/brief').startBatch({
      campaign: h.name, briefs: rows.map(b => ({ brief_id: `medium:${b.id}`, name: b.ticket_name, lane: b.lane, product: b.product, board: b.format, offer: b.request?.offer || null, layout_ref: b.fields?.template || null, lines: b.lines, author: 'Medium' })),
    }, { actor: `Medium · ${actorOf(req)}` });
    res.json(r);
  } catch (err) { errorJson(res, err); }
});
router.get('/holiday/preflight/:id', async (req, res) => {
  try {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Not found' });
    const b = await require('../lib/captain/brief').batchStatus(req.params.id);
    if (!b) return res.status(404).json({ error: 'Not found' });
    res.json(b);
  } catch (err) { errorJson(res, err); }
});
// Bulk approve exists only here, only for parents, only 80+ with Captain passed (spec §16.2)
router.post('/holiday/:batch/approve', async (req, res) => {
  try {
    if (!UUID_RE.test(req.params.batch)) return res.status(404).json({ error: 'Not found' });
    const { rows } = await db.query(`SELECT * FROM medium_briefs WHERE request->>'holiday_batch' = $1 AND source = 'holiday' AND status = 'PENDING_REVIEW'`, [req.params.batch]);
    const ready = rows.filter(b => (b.score?.total ?? 0) >= 80 && b.score?.band === 'ready' && b.preflight?.verdict === 'passed');
    const cfg = await getConfig();
    const results = [];
    for (const b of ready) {
      await db.query(`UPDATE medium_briefs SET status = 'APPROVED', reviewer = $2, reviewed_at = NOW(), review_reason = 'Bulk approve (Holiday Builder, 80+ and Captain passed)', updated_at = NOW() WHERE id = $1`, [b.id, actorOf(req)]);
      await require('../lib/medium/transfer').createTest(b).catch(() => null);
      results.push(cfg.monday_submit ? await submitToMonday(b, req, cfg) : { ok: true, message: 'approved (shadow mode)' });
    }
    res.json({ approved: ready.length, left: rows.length - ready.length, monday: cfg.monday_submit ? `${results.filter(r => r.ok).length} created on Monday` : 'Shadow mode — nothing created on Monday' });
  } catch (err) { errorJson(res, err); }
});
router.post('/holiday/:batch/derivatives', async (req, res) => {
  try {
    if (!UUID_RE.test(req.params.batch)) return res.status(404).json({ error: 'Not found' });
    res.json(await holiday().proposeDerivatives(req.params.batch, { actor: actorOf(req) }));
  } catch (err) { errorJson(res, err); }
});

// ── autopilot + scorecard ────────────────────────────────────────────────────
router.post('/autopilot/run', requireAdmin, async (req, res) => {
  try { res.json(await require('../lib/medium/autopilot').runAutopilot({ actor: `Medium autopilot (run by ${actorOf(req)})`, force: true })); } catch (err) { errorJson(res, err); }
});
router.get('/digest/preview', async (req, res) => {
  try { const D = require('../lib/medium/digest'); res.json({ text: D.digestText(await D.weekNumbers()), webhook: !!process.env.SLACK_CREATIVE_WEBHOOK_URL }); } catch (err) { errorJson(res, err); }
});
router.post('/digest/send', requireAdmin, async (req, res) => {
  try { res.json(await require('../lib/medium/digest').sendDigest()); } catch (err) { errorJson(res, err); }
});

// "Make a static version too" (spec §21.3): a FORMAT transfer of this brief, one axis only
router.post('/briefs/:id/static-version', async (req, res) => {
  try {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: 'Not found' });
    const b = (await db.query('SELECT * FROM medium_briefs WHERE id = $1', [req.params.id])).rows[0];
    if (!b) return res.status(404).json({ error: 'Not found' });
    if (b.format !== 'video') throw bad('This is already a static');
    const request = { lane: b.lane, format: 'design', move: 'TRANSFER_FORMAT', product: b.product, source_format: 'video', author: actorOf(req),
      source: `${b.ticket_name} — hook “${b.fields?.hook || ''}”. Why: ${b.fields?.why || ''}`.slice(0, 1000), article_url: b.request?.article_url || null, campaign: b.request?.campaign || null, offer: b.request?.offer || null, from_brief: b.id };
    const { rows } = await db.query(`INSERT INTO medium_briefs (status, source, author, lane, product, format, move, request) VALUES ('QUEUED', 'generator', $1, $2, $3, 'design', 'TRANSFER_FORMAT', $4) RETURNING id`,
      [actorOf(req), b.lane, b.product, JSON.stringify(request)]);
    await enqueue('medium_generate', { brief_id: rows[0].id }, { dedupeKey: `medium_generate:${rows[0].id}`, priority: 8, maxAttempts: 1 });
    res.json({ queued: 1, id: rows[0].id });
  } catch (err) { errorJson(res, err); }
});

router.get('/scorecard', async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT lane, source, move, COUNT(*)::int AS briefs,
              COUNT(*) FILTER (WHERE status IN ('APPROVED', 'SUBMITTED'))::int AS approved,
              COUNT(*) FILTER (WHERE status = 'REJECTED')::int AS rejected,
              COUNT(*) FILTER (WHERE status = 'SUBMITTED')::int AS shipped,
              COUNT(*) FILTER (WHERE jsonb_array_length(edits) > 0)::int AS edited,
              ROUND(AVG((score->>'total')::numeric))::int AS avg_score, ROUND(SUM(cost_usd)::numeric, 2)::float AS cost
         FROM medium_briefs WHERE status NOT IN ('QUEUED', 'WRITING') GROUP BY 1, 2, 3 ORDER BY briefs DESC`);
    const tests = await db.query(`SELECT axis, status, COUNT(*)::int AS n FROM medium_tests GROUP BY 1, 2`);
    res.json({ rows, tests: tests.rows });
  } catch (err) { errorJson(res, err); }
});

module.exports = router;
