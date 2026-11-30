/**
 * SWIPE 🃏 API — /api/swipe/*  (behind swipe.access: Admin only in the pilot; the backpanel is always Admin)
 *
 *   GET  /overview                    mode, connections, last crawl, queue size — the header of every Swipe screen
 *   GET  /tickets · /tickets/:id      the queue (where each lands) · one ticket: brief, references, destination + mini-map
 *   PUT  /tickets/:id/destination     (admin) another page or slot → stored as a correction · DELETE resets it
 *   GET  /library · /thumbs           archetypes learned from 2026 · section thumbnails (Figma renders, cached)
 *   ── backpanel (admin) ──
 *   GET|PUT /settings                 output rules, statuses, caps, access (never the mode)
 *   POST /mode {to, confirm}          Rehearsal ⇄ On Air (On Air needs confirm "ON AIR") · POST /kill → Rehearsal now
 *   GET  /switch-log · /runs · /jobs
 *   GET  /structure · /structure/page  the learned model, its diff, unparsed names · one page with its nodes
 *   POST /crawl                       queue a read-only crawl now (swipe-worker)
 *   CRUD /files · /aliases · /creators · /rules
 * Nothing here writes to Figma or Monday. Text from tickets is data — it can't change rules or targets.
 */
const express = require('express');
const db = require('../db');
const { verifyJWT, requireAdmin } = require('../middleware/auth');
const { ensure } = require('../lib/swipe/schema');
const { getConfig, saveConfig, setMode, switchLog, mayUse } = require('../lib/swipe/config');
const structure = require('../lib/swipe/structure');
const tickets = require('../lib/swipe/tickets');
const figma = require('../lib/swipe/figma');
const { enqueue, recent } = require('../lib/swipe/queue');

const router = express.Router();
router.use(verifyJWT);

// next is passed through: the access check below is a middleware (30 Nov 2026: without it every request failed with "next is not a function")
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch((e) => {
  const status = e.status && e.status >= 400 && e.status < 600 ? e.status : 500;
  if (status >= 500) console.error('[swipe]', req.method, req.path, e.message);
  res.status(status).json({ error: e.message || 'Something went wrong' });
});

// swipe.access — Admin in the pilot; Editor / everyone once switched in the backpanel
router.use(wrap(async (req, res, next) => {
  await ensure();
  const cfg = await getConfig();
  if (!mayUse(req.user, cfg)) return res.status(403).json({ error: 'Swipe is in its pilot — Admins only for now' });
  req.swipe = cfg;
  next();
}));
const admin = requireAdmin;

const connectionsCache = { at: 0, value: null };
async function connections() {
  if (Date.now() - connectionsCache.at < 5 * 60 * 1000 && connectionsCache.value) return connectionsCache.value;
  const fig = await figma.status();
  const value = {
    figma: { ...fig, write: 'plugin', note: fig.account === 'captain' ? 'Reading with the Captain’s Figma account until Swipe has its own' : null },
    monday: { connected: !!process.env.MONDAY_API_TOKEN, mode: 'read only in Rehearsal' },
    claude: { connected: !!process.env.ANTHROPIC_API_KEY },
    higgsfield: { connected: await db.query(`SELECT higgsfield_tokens IS NOT NULL AS ok FROM settings WHERE brand_id = 'particle'`).then(r => !!r.rows[0]?.ok).catch(() => false) },
    upspring: { connected: !!process.env.UPSPRING_API_KEY },
    afterlife: { connected: !!(process.env.AFTERLIFE_EXPORT_TOKEN || process.env.AFTERLIFE_TOKEN) },
  };
  connectionsCache.at = Date.now(); connectionsCache.value = value;
  return value;
}

router.get('/overview', wrap(async (req, res) => {
  const cfg = req.swipe;
  const model = await structure.latest();
  const { rows: [crawlNow] } = await db.query(`SELECT id, status FROM swipe_jobs WHERE kind = 'swipe_crawl' AND status IN ('queued', 'running') ORDER BY id DESC LIMIT 1`);
  const { rows: [runs] } = await db.query(`SELECT COUNT(*)::int AS n, COUNT(*) FILTER (WHERE status IN ('QUEUED','READING','DEALING','BUILDING','CHECKING'))::int AS active FROM swipe_runs`);
  res.json({
    mode: cfg.mode, access: cfg.access, admin: req.user.role === 'Admin' || !!req.user.super_admin,
    test_file_key: cfg.test_file_key, worker: cfg.worker || null,
    structure: { version: model.version, crawled_at: model.crawl?.finished_at || null, files: model.files.map(f => ({ file_key: f.file_key, name: f.name, role: f.role, pages: f.pages.length, sections: f.pages.reduce((n, p) => n + (p.sections || 0), 0) })), crawling: crawlNow?.status || null },
    runs, connections: await connections(),
  });
}));

// ── tickets ──
router.get('/tickets', wrap(async (req, res) => res.json(await tickets.queue())));
router.get('/resolve', wrap(async (req, res) => {
  const id = tickets.itemIdFrom(req.query.link);
  if (!id) return res.status(400).json({ error: 'Paste a Monday ticket link (…/boards/…/pulses/…) or its id' });
  res.json({ id });
}));
router.get('/tickets/:id', wrap(async (req, res) => {
  if (!/^\d{5,20}$/.test(req.params.id)) return res.status(400).json({ error: 'Bad ticket id' });
  res.json(await tickets.ticket(req.params.id));
}));
router.put('/tickets/:id/destination', admin, wrap(async (req, res) => {
  const { file_key, page_id, slot } = req.body || {};
  const model = await structure.latest();
  const f = model.files.find(x => x.file_key === file_key);
  if (!f || !f.pages.some(p => p.page_id === page_id)) return res.status(400).json({ error: 'Pick a page Swipe knows (from the last crawl)' });
  const s = slot && Number.isFinite(Number(slot.x)) && Number.isFinite(Number(slot.y)) ? { x: Math.round(Number(slot.x)), y: Math.round(Number(slot.y)) } : null;
  if (s) {
    // a dragged spot must be empty: Swipe never lands on anyone's work
    const cur = await tickets.ticket(req.params.id);
    const size = cur.destination?.layout;
    const pg = await structure.page(file_key, page_id);
    const { overlaps } = require('../lib/swipe/place');
    const hit = size && (pg?.nodes || []).find(n => overlaps({ ...s, w: size.width, h: size.height }, n));
    if (hit) return res.status(409).json({ error: `That spot overlaps “${String(hit.name).replace(/&amp;/g, '&')}” — drop it on an empty part of the page` });
  }
  await tickets.setOverride(req.params.id, { file_key, page_id, slot: s }, req.user);
  res.json(await tickets.ticket(req.params.id));
}));
router.delete('/tickets/:id/destination', admin, wrap(async (req, res) => {
  await tickets.clearOverride(req.params.id);
  res.json(await tickets.ticket(req.params.id));
}));

// ── library ──
router.get('/library', wrap(async (req, res) => res.json(await require('../lib/swipe/library').library(req.swipe))));
const thumbCache = new Map();
router.get('/thumbs', wrap(async (req, res) => {
  const fileKey = String(req.query.file || '');
  const ids = String(req.query.ids || '').split(',').filter(id => /^\d+[:-]\d+$/.test(id)).slice(0, 12);
  const known = (await structure.latest()).files.some(f => f.file_key === fileKey);
  if (!known || !ids.length) return res.status(400).json({ error: 'Unknown file or no ids' });
  const want = ids.filter(id => !(thumbCache.get(`${fileKey}:${id}`)?.at > Date.now() - 6 * 3600 * 1000));
  if (want.length) {
    const urls = await figma.reader().renders(fileKey, want, { scale: 0.08 });
    for (const [id, url] of Object.entries(urls)) thumbCache.set(`${fileKey}:${id}`, { at: Date.now(), url });
  }
  res.json({ thumbs: Object.fromEntries(ids.map(id => [id, thumbCache.get(`${fileKey}:${id}`)?.url || null])) });
}));

// ── backpanel ──
router.get('/settings', admin, wrap(async (req, res) => res.json({ settings: req.swipe, switch_log: await switchLog() })));
router.put('/settings', admin, wrap(async (req, res) => res.json({ settings: await saveConfig(req.body || {}, req.user) })));
router.post('/mode', admin, wrap(async (req, res) => {
  const { to, confirm } = req.body || {};
  res.json({ settings: await setMode(to, { user: req.user, confirm }), switch_log: await switchLog() });
}));
router.post('/kill', admin, wrap(async (req, res) => res.json({ settings: await setMode('rehearsal', { user: req.user, kill: true }), switch_log: await switchLog() })));
router.get('/switch-log', admin, wrap(async (req, res) => res.json({ switch_log: await switchLog(100) })));

router.get('/structure', admin, wrap(async (req, res) => {
  const model = await structure.latest();
  const { rows: crawls } = await db.query('SELECT version, status, started_by, started_at, finished_at, error, files, diff FROM swipe_crawls ORDER BY version DESC LIMIT 8');
  res.json({ ...model, crawls, unparsed: model.crawl?.unparsed || [] });
}));
router.get('/structure/page', admin, wrap(async (req, res) => {
  const p = await structure.page(String(req.query.file || ''), String(req.query.page || ''));
  if (!p) return res.status(404).json({ error: 'That page isn’t in the last crawl' });
  res.json(p);
}));
router.post('/crawl', admin, wrap(async (req, res) => {
  const id = await enqueue('swipe_crawl', { by: req.user.name || 'admin' }, { dedupeKey: 'crawl:manual' });
  res.status(202).json({ job_id: id, queued: !!id, note: id ? 'Crawling the MEDIA files (read-only) — a minute or two' : 'A crawl is already running' });
}));
router.get('/jobs', admin, wrap(async (req, res) => res.json({ jobs: await recent(30) })));
router.get('/runs', admin, wrap(async (req, res) => {
  const { rows } = await db.query('SELECT id, monday_item_id, mode, started_by, status, target, credits, error, started_at, ended_at, ticket->>\'name\' AS name FROM swipe_runs ORDER BY started_at DESC LIMIT 100');
  res.json({ runs: rows });
}));

// files
router.get('/files', admin, wrap(async (req, res) => res.json({ files: (await db.query(`SELECT * FROM swipe_files ORDER BY (lane <> 'Particle'), lane, role, year DESC`)).rows })));
router.post('/files', admin, wrap(async (req, res) => {
  const b = req.body || {};
  const key = String(b.file_key || '').match(/figma\.com\/(?:design|file)\/([A-Za-z0-9]+)/)?.[1] || String(b.file_key || '').trim();
  if (!/^[0-9a-zA-Z]{20,64}$/.test(key)) return res.status(400).json({ error: 'Paste a Figma file link or key' });
  if (!['products', 'holidays'].includes(b.role)) return res.status(400).json({ error: 'role is products or holidays' });
  const lane = ['Particle', 'GT', 'SFY', 'WAC'].includes(b.lane) ? b.lane : 'Particle';
  await db.query(`INSERT INTO swipe_files (file_key, name, role, year, active_from, active_to, rehearsal_target, lane) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    ON CONFLICT (file_key) DO UPDATE SET name = EXCLUDED.name, role = EXCLUDED.role, year = EXCLUDED.year, active_from = EXCLUDED.active_from, active_to = EXCLUDED.active_to, rehearsal_target = EXCLUDED.rehearsal_target, lane = EXCLUDED.lane`,
  [key, b.name || null, b.role, Number(b.year) || null, b.active_from || null, b.active_to || null, !!b.rehearsal_target, lane]);
  res.json({ files: (await db.query(`SELECT * FROM swipe_files ORDER BY (lane <> 'Particle'), lane, role, year DESC`)).rows });
}));
router.delete('/files/:key', admin, wrap(async (req, res) => {
  await db.query('DELETE FROM swipe_files WHERE file_key = $1', [req.params.key]);
  res.json({ files: (await db.query(`SELECT * FROM swipe_files ORDER BY (lane <> 'Particle'), lane, role, year DESC`)).rows });
}));

// aliases — admin edits are locked against the learner
router.get('/aliases', admin, wrap(async (req, res) => res.json({ aliases: (await db.query('SELECT * FROM swipe_aliases ORDER BY canonical, alias')).rows })));
router.put('/aliases', admin, wrap(async (req, res) => {
  const { alias, canonical, file_key = null, page_id = null } = req.body || {};
  if (!String(alias || '').trim() || !String(canonical || '').trim()) return res.status(400).json({ error: 'alias and canonical are needed' });
  await db.query(`INSERT INTO swipe_aliases (alias, canonical, file_key, page_id, source, locked) VALUES ($1, $2, $3, $4, 'admin', true)
    ON CONFLICT (alias) DO UPDATE SET canonical = EXCLUDED.canonical, file_key = EXCLUDED.file_key, page_id = EXCLUDED.page_id, source = 'admin', locked = true, updated_at = NOW()`,
  [String(alias).trim().slice(0, 80), String(canonical).trim().slice(0, 80), file_key, page_id]);
  res.json({ aliases: (await db.query('SELECT * FROM swipe_aliases ORDER BY canonical, alias')).rows });
}));
router.delete('/aliases', admin, wrap(async (req, res) => {
  await db.query('DELETE FROM swipe_aliases WHERE alias = $1', [String(req.query.alias || '')]);
  res.json({ aliases: (await db.query('SELECT * FROM swipe_aliases ORDER BY canonical, alias')).rows });
}));

// creators
router.get('/creators', admin, wrap(async (req, res) => res.json({ creators: (await db.query('SELECT * FROM swipe_creators ORDER BY seen DESC')).rows })));
router.put('/creators', admin, wrap(async (req, res) => {
  const { figma_name, monday_person_id = null, person_name = null } = req.body || {};
  if (!/^[A-Za-zÀ-ž][A-Za-zÀ-ž' -]{0,30}$/.test(String(figma_name || ''))) return res.status(400).json({ error: 'A creator tag is a name, like DAN or Kerry' });
  await db.query(`INSERT INTO swipe_creators (figma_name, monday_person_id, person_name, locked) VALUES ($1, $2, $3, true)
    ON CONFLICT (figma_name) DO UPDATE SET monday_person_id = EXCLUDED.monday_person_id, person_name = EXCLUDED.person_name, locked = true, updated_at = NOW()`,
  [String(figma_name).trim(), monday_person_id, person_name]);
  res.json({ creators: (await db.query('SELECT * FROM swipe_creators ORDER BY seen DESC')).rows });
}));
router.delete('/creators', admin, wrap(async (req, res) => {
  await db.query('DELETE FROM swipe_creators WHERE figma_name = $1', [String(req.query.name || '')]);
  res.json({ creators: (await db.query('SELECT * FROM swipe_creators ORDER BY seen DESC')).rows });
}));

// routing rules (pinned ones win; lower priority number first)
router.get('/rules', admin, wrap(async (req, res) => res.json({ rules: (await db.query('SELECT * FROM swipe_rules ORDER BY pinned DESC, priority, id')).rows })));
router.post('/rules', admin, wrap(async (req, res) => {
  const b = req.body || {};
  const m = b.match || {};
  const match = Object.fromEntries(['product', 'campaign', 'text', 'item_id'].filter(k => m[k]).map(k => [k, String(m[k]).trim().slice(0, 120)]));
  if (!Object.keys(match).length) return res.status(400).json({ error: 'A rule needs something to match: a product, a campaign, words in the title or a ticket id' });
  if (!b.target_file || !b.target_page) return res.status(400).json({ error: 'Pick the page it goes to' });
  await db.query('INSERT INTO swipe_rules (priority, match, target_file, target_page, target_label, pinned, note, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
    [Number(b.priority) || 100, JSON.stringify(match), b.target_file, b.target_page, b.target_label || null, b.pinned !== false, b.note || null, req.user.name || null]);
  res.json({ rules: (await db.query('SELECT * FROM swipe_rules ORDER BY pinned DESC, priority, id')).rows });
}));
router.put('/rules/order', admin, wrap(async (req, res) => {
  const ids = (req.body?.ids || []).map(Number).filter(Number.isFinite);
  for (let i = 0; i < ids.length; i++) await db.query('UPDATE swipe_rules SET priority = $2 WHERE id = $1', [ids[i], (i + 1) * 10]);
  res.json({ rules: (await db.query('SELECT * FROM swipe_rules ORDER BY pinned DESC, priority, id')).rows });
}));
router.delete('/rules/:id', admin, wrap(async (req, res) => {
  await db.query('DELETE FROM swipe_rules WHERE id = $1', [Number(req.params.id)]);
  res.json({ rules: (await db.query('SELECT * FROM swipe_rules ORDER BY pinned DESC, priority, id')).rows });
}));

module.exports = router;
