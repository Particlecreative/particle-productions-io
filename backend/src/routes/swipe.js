/**
 * SWIPE 🃏 API — /api/swipe/*  (behind swipe.access: Admin only in the pilot; the backpanel is always Admin)
 *
 *   GET  /overview                    mode, connections, last crawl, queue size — the header of every Swipe screen
 *   GET  /tickets · /tickets/:id      the queue (where each lands) · one ticket: brief, references, destination + mini-map
 *   PUT  /tickets/:id/destination     (admin) another page or slot → stored as a correction · DELETE resets it
 *   GET  /library · /thumbs           archetypes learned from 2026 · section thumbnails (Figma renders, cached)
 *   GET  /engines · /engines/quote    Higgsfield's picture engines (refreshed daily) · a live price for one choice
 *   POST /runs/:id/render             draw cards as finished ads on the chosen engine (swipe-worker)
 *   POST /tickets/:id/drafts          the new Swipe (13 Dec 2026): read the brief → a photo per version (swipe-worker)
 *   POST /runs/:id/drafts/:cid        keep (with the measured layers from the browser) · drop · undo
 *   POST /runs/:id/drafts/:cid/photo  a new photo for one draft ({ prompt, choice, particle_life }) · POST /runs/:id/prices  the price check on edited words
 *   POST /products/:key/cutout        (admin) make a product's cut-out on Higgsfield (credits); body.photo = the real front-view photo (best)
 *   GET  /products · PUT /products/:key   how each product looks (sheets + Higgsfield elements) · pick the element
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
const { closedPart, PARTS } = require('../lib/archived');
const OLD_CARDS = 'Swipe’s card builder was put away on 31 December. Press Make drafts on the ticket instead.';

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
    plugin: { key: !!cfg.bridge_key_hash, key_made: cfg.bridge_key_at || null, seen: cfg.bridge_seen || null },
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
// References added in Swipe (Tomer, 30 Nov 2026: the brief named a file that was never attached on Monday)
router.post('/tickets/:id/references', wrap(async (req, res) => {
  if (!/^\d{5,20}$/.test(req.params.id)) return res.status(400).json({ error: 'Bad ticket id' });
  const b = req.body || {};
  const by = req.user.name || req.user.email || null;
  if (b.base64) {
    const mime = String(b.mime || '').toLowerCase();
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(mime)) return res.status(400).json({ error: 'Add an image (JPG, PNG, WebP or GIF)' });
    const bytes = Buffer.from(String(b.base64), 'base64');
    if (bytes.length > 3.6 * 1024 * 1024) return res.status(413).json({ error: 'That image is over 3.6 MB — Swipe shrinks big photos itself; try again' });
    await db.query('INSERT INTO swipe_refs (monday_item_id, kind, name, mime, bytes, created_by) VALUES ($1, $2, $3, $4, $5, $6)', [req.params.id, 'upload', String(b.name || 'reference').slice(0, 120), mime, bytes, by]);
  } else if (b.link) {
    const link = String(b.link).trim();
    const up = require('../lib/medium/upspring').upspringAdId(link);
    if (up) await db.query('INSERT INTO swipe_refs (monday_item_id, kind, name, upspring_id, url, created_by) VALUES ($1, $2, $3, $4, $5, $6)', [req.params.id, 'upspring', `Upspring ${up}`, up, link, by]);
    else if (/^https:\/\/\S+$/i.test(link)) await db.query('INSERT INTO swipe_refs (monday_item_id, kind, name, url, created_by) VALUES ($1, $2, $3, $4, $5)', [req.params.id, 'url', link.split('/').pop().slice(0, 120), link, by]);
    else return res.status(400).json({ error: 'Paste an Upspring ad link or an image link (https://…)' });
  } else return res.status(400).json({ error: 'Add an image or a link' });
  res.json(await tickets.ticket(req.params.id));
}));
router.delete('/tickets/:id/references/:refId', wrap(async (req, res) => {
  await db.query('DELETE FROM swipe_refs WHERE id = $1 AND monday_item_id = $2', [Number(req.params.refId), req.params.id]);
  res.json(await tickets.ticket(req.params.id));
}));
// a linked image from a brief, for the Evidence column (the same guarded fetch the deal uses)
router.get('/link-image', wrap(async (req, res) => {
  const li = await tickets.linkedImage(String(req.query.u || ''));
  if (!li.ok) return res.status(404).json({ error: li.error || 'not an image' });
  res.set('Content-Type', li.mimeType).set('Cache-Control', 'private, max-age=3600').send(Buffer.from(li.base64, 'base64'));
}));
router.get('/references/:refId/image', wrap(async (req, res) => {
  const { rows: [r] } = await db.query('SELECT mime, bytes, url FROM swipe_refs WHERE id = $1', [Number(req.params.refId)]);
  if (!r) return res.status(404).json({ error: 'No such reference' });
  if (r.bytes) return res.set('Content-Type', r.mime || 'image/jpeg').set('Cache-Control', 'private, max-age=86400').send(Buffer.from(r.bytes));
  return res.redirect(r.url);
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

// ── the deal → the build (runs) ──
const runOut = async (id) => {
  const { rows: [run] } = await db.query('SELECT * FROM swipe_runs WHERE id = $1', [Number(id)]);
  if (!run) return null;
  if (run.kind === 'drafts') {
    const plan = run.result?.plan;
    return {
      ...run, result: undefined, ...(await require('../lib/swipe/drafts').draftsOut(run)),
      build: plan ? { file_key: plan.file_key, file_name: plan.file_name, page_name: plan.page_name, section: plan.section,
        frames: plan.frames.map(f => ({ name: f.name, v: f.v, size: f.size, w: f.w, h: f.h })),
        progress: run.result.progress || null, claimed_at: run.result.claimed_at || null, built: run.result.built || null } : null,
    };
  }
  const { rows: raw } = await db.query('SELECT id, position, archetype, headline, card, decision, kill_reason, decided_by, decided_at FROM swipe_concepts WHERE run_id = $1 ORDER BY position', [run.id]);
  // each card carries a low-fi render of its 4:5 frame — the same layout the plugin draws
  const { frameLayers } = require('../lib/swipe/layout');
  const cfgNow = await getConfig();
  const concepts = raw.map(c => ({ ...c, preview: frameLayers(c.card, { w: 1080, h: 1350 }, { safe: cfgNow.safe_zones?.['1080x1350'] || {}, lane: run.ticket?.lane || 'Particle' }) }));
  // "our own" cards: the copied designer frame with the new copy and photo, for the card face (rendered in the browser)
  for (const c of concepts) {
    if (!c.card.house_ready || !c.card.house?.section_id) continue;
    try {
      const { rows: [t] } = await db.query('SELECT data FROM swipe_templates WHERE file_key = $1 AND section_id = $2 ORDER BY built_at DESC LIMIT 1', [c.card.house.file_key, c.card.house.section_id]);
      const tpl = t?.data; if (!tpl) continue;
      const size = tpl.frames['1200x1200'] ? '1200x1200' : Object.keys(tpl.frames)[0];
      const fr = tpl.frames[size]; if (!fr) continue;
      const clone = require('../lib/swipe/clone');
      const imageId = c.card.house_images?.[size] ?? c.card.image_id ?? null;
      const spec = clone.applyCopy(fr.spec, c.card.house_copy || {}, { photoId: fr.photo?.id, imageId });
      c.house_preview = { size, w: fr.w, h: fr.h, spec, image_id: imageId,
        refs: Object.fromEntries(clone.refsOf(spec).map(r => [r, tpl.refs[r] || null])), svgs: Object.fromEntries(clone.svgIdsOf(spec).map(id => [id, tpl.svgs[id] || null]).filter(([, v]) => v)) };
    } catch (e) { /* the card shows its thumbnail instead */ }
  }
  const plan = run.result?.plan;
  return {
    ...run, result: undefined, concepts,
    build: plan ? { file_key: plan.file_key, file_name: plan.file_name, page_name: plan.page_name, section: plan.section,
      frames: plan.frames.map(f => ({ name: f.name, v: f.v, size: f.size, w: f.w, h: f.h, concept: f.concept, issues: f.issues })),
      progress: run.result.progress || null, claimed_at: run.result.claimed_at || null, built: run.result.built || null,
      ops: (run.result.ops || []).map(o => ({ id: o.id, v: o.v, done: !!o.done, ok: o.ok, error: o.error || null, queued_at: o.queued_at })) } : null,
  };
};
// The first card builder and the On Air switch were put away on 31 Dec 2026 (lib/archived.js): its runs open to read
router.post('/tickets/:id/deal', closedPart('swipe-cards', OLD_CARDS), wrap(async (req, res) => {
  if (!/^\d{5,20}$/.test(req.params.id)) return res.status(400).json({ error: 'Bad ticket id' });
  const cfg = req.swipe;
  const t = await tickets.ticket(req.params.id);
  const d = t.destination || {};
  const recent = (d.page?.nodes || []).filter(n => n.type === 'SECTION').slice(-15).map(n => String(n.name).replace(/&amp;/g, '&'));
  const lib = await require('../lib/swipe/library').library(cfg).catch(() => null);
  const evidence = { archetype_match: t.evidence?.match || null, recent_sections_on_this_page: recent, layouts_used_in_2026: (lib?.archetypes || []).filter(a => a.count).map(a => `${a.name} (${a.count})`) };
  const ticket = { ...t, destination: undefined, runs: undefined, evidence: undefined };
  // the picture engine picked next to the Deal button (Tomer, 1 Dec 2026: "where is the engine asker") — the dealt
  // cards are drawn on it straight away, and the run's picker starts on it
  const choice = req.body?.choice ? require('../lib/swipe/config').cleanChoice(req.body.choice) : null;
  const { rows: [run] } = await db.query(
    `INSERT INTO swipe_runs (monday_item_id, mode, started_by, status, ticket, target) VALUES ($1, 'rehearsal', $2, 'QUEUED', $3, $4) RETURNING id`,
    [t.id, req.user.name || req.user.email || null, JSON.stringify(ticket), JSON.stringify({ route: d.route, slot: d.slot, section_name: d.section_name, evidence, choice })]);
  await enqueue('swipe_deal', { run_id: run.id, choice, by: req.user.name || null });
  res.status(202).json(await runOut(run.id));
}));
// ── the new Swipe: drafts (Tomer, 13 Dec 2026) — Claude reads the brief, Higgsfield makes a photo per version (no words
// in it), the ticket screen lays each draft out at every size and checks it, a person keeps the good ones, and the
// measured layers go to Figma 1:1. The page is only needed at "Send to Figma".
router.post('/tickets/:id/drafts', wrap(async (req, res) => {
  if (!/^\d{5,20}$/.test(req.params.id)) return res.status(400).json({ error: 'Bad ticket id' });
  const cfg = req.swipe;
  const t = await tickets.ticket(req.params.id);
  const d = t.destination || {};
  const sizes = (d.sizes || []).length ? d.sizes : Object.keys(cfg.sizes || {}).filter(k => cfg.sizes[k]);
  const zones = Object.fromEntries(sizes.map(s => [s, cfg.safe_zones?.[s] || {}]));
  const ticket = { ...t, destination: undefined, runs: undefined, evidence: undefined };
  const choice = req.body?.choice ? require('../lib/swipe/config').cleanChoice(req.body.choice) : null;
  const by = req.user.name || req.user.email || null;
  const { rows: [run] } = await db.query(
    `INSERT INTO swipe_runs (monday_item_id, mode, started_by, status, ticket, target, kind) VALUES ($1, 'rehearsal', $2, 'QUEUED', $3, $4, 'drafts') RETURNING id`,
    [t.id, by, JSON.stringify(ticket), JSON.stringify({ route: d.route || null, slot: d.slot || null, section_name: d.section_name || null, sizes, zones, choice })]);
  await enqueue('swipe_drafts', { run_id: run.id, choice, by }, { maxAttempts: 1 });
  res.status(202).json(await runOut(run.id));
}));
router.post('/runs/:id/drafts/:cid', wrap(async (req, res) => {
  await require('../lib/swipe/drafts').decide(Number(req.params.id), Number(req.params.cid), req.body || {}, req.user);
  res.json(await runOut(req.params.id));
}));
router.post('/runs/:id/drafts/:cid/photo', wrap(async (req, res) => {
  const runId = Number(req.params.id); const cid = Number(req.params.cid);
  const { rows: [c] } = await db.query(`SELECT id, card FROM swipe_concepts WHERE id = $1 AND run_id = $2`, [cid, runId]);
  if (!c) return res.status(404).json({ error: 'That draft isn’t in this run' });
  if (['queued', 'drawing'].includes(c.card.photo_status)) return res.status(409).json({ error: 'That photo is already being made' });
  const prompt = req.body?.prompt ? String(req.body.prompt).trim().slice(0, 900) : null;
  const choice = req.body?.choice ? require('../lib/swipe/config').cleanChoice(req.body.choice) : null;
  const life = typeof req.body?.particle_life === 'boolean' ? req.body.particle_life : null;   // the draft's Particle Life switch
  await db.query('UPDATE swipe_concepts SET card = card || $2::jsonb WHERE id = $1', [cid, JSON.stringify({ photo_status: 'queued', photo_error: null, ...(life === null ? {} : { particle_life: life }) })]);
  await enqueue('swipe_draft_photo', { run_id: runId, concept_id: cid, prompt, choice, life, by: req.user.name || null }, { dedupeKey: `photo:${cid}`, maxAttempts: 1 });
  res.status(202).json(await runOut(runId));
}));
router.post('/runs/:id/prices', wrap(async (req, res) => {
  const { rows: [run] } = await db.query('SELECT ticket FROM swipe_runs WHERE id = $1', [Number(req.params.id)]);
  if (!run) return res.status(404).json({ error: 'No such run' });
  res.json(await require('../lib/swipe/drafts').priceCheck(run.ticket || {}, req.body?.words || {}));
}));
router.get('/runs/:id', wrap(async (req, res) => {
  const r = await runOut(req.params.id);
  if (!r) return res.status(404).json({ error: 'No such run' });
  res.json(r);
}));
router.post('/runs/:id/decide', closedPart('swipe-cards', OLD_CARDS), wrap(async (req, res) => {
  const { concept_id, decision, kill_reason, hook } = req.body || {};
  await require('../lib/swipe/deal').decide(Number(req.params.id), Number(concept_id), { decision, kill_reason, hook }, req.user);
  res.json(await runOut(req.params.id));
}));
router.post('/runs/:id/build', wrap(async (req, res) => {
  const r = await runOut(req.params.id);
  if (!r) return res.status(404).json({ error: 'No such run' });
  if (r.kind !== 'drafts' && PARTS.has('swipe-cards')) return res.status(410).json({ error: OLD_CARDS, code: 'archived' });
  if (!(r.concepts || r.drafts || []).some(c => c.decision === 'ship')) return res.status(400).json({ error: r.kind === 'drafts' ? 'Keep at least one draft first' : 'Ship at least one card first' });
  if (r.kind === 'drafts' && !r.target?.route) {
    const t = await tickets.ticket(r.monday_item_id);
    if (!t.destination?.route || t.destination.route.inbox) return res.status(400).json({ error: 'Pick the page it goes on first (on the ticket screen)' });
  }
  if (['BUILDING'].includes(r.status) && !r.build?.built) return res.status(409).json({ error: 'It’s already building' });
  await db.query(`UPDATE swipe_runs SET status = 'BUILDING', error = NULL, ended_at = NULL, result = COALESCE(result, '{}'::jsonb) - 'plan' - 'built' - 'claimed_at' - 'ops' WHERE id = $1`, [r.id]);
  // every card gets its Higgsfield picture (Tomer, 1 Dec 2026: "using Higgsfield is a must") — on the engine picked on the run
  const { cleanChoice } = require('../lib/swipe/config');
  const choice = cleanChoice(req.body?.choice || req.swipe.engine || { model: 'nano_banana_pro' });
  await enqueue('swipe_build', { run_id: r.id, images: true, choice, by: req.user.name || null });
  res.status(202).json(await runOut(r.id));
}));
// Draw cards as finished ads (Tomer, 1 Dec 2026) on the engine the person picked. Body: { choice: { model, params },
// concept_ids?: [] (default: every card without a picture), prompt?: a new scene for one card }
router.post('/runs/:id/render', closedPart('swipe-cards', OLD_CARDS), wrap(async (req, res) => {
  const { cleanChoice } = require('../lib/swipe/config');
  const runId = Number(req.params.id);
  const choice = cleanChoice(req.body?.choice || req.swipe.engine || { model: 'nano_banana_pro' });
  const { rows: all } = await db.query('SELECT id, card, decision FROM swipe_concepts WHERE run_id = $1 ORDER BY position', [runId]);
  if (!all.length) return res.status(404).json({ error: 'No cards in this run yet' });
  const asked = Array.isArray(req.body?.concept_ids) && req.body.concept_ids.length ? req.body.concept_ids.map(Number) : null;
  const ids = (asked ? all.filter(c => asked.includes(c.id)) : all.filter(c => !c.card.render_id && c.decision !== 'kill')).filter(c => !['queued', 'drawing'].includes(c.card.render_status)).map(c => c.id);
  if (!ids.length) return res.status(400).json({ error: asked ? 'Those cards are already being drawn' : 'Every card already has a picture — redraw one from its card' });
  const prompt = ids.length === 1 && req.body?.prompt ? String(req.body.prompt).trim().slice(0, 1200) : null;
  for (const id of ids) await db.query('UPDATE swipe_concepts SET card = card || $2::jsonb WHERE id = $1', [id, JSON.stringify({ render_status: 'queued', render_error: null })]);
  await enqueue('swipe_render', { run_id: runId, concept_ids: ids, choice, prompt, by: req.user.name || null }, { maxAttempts: 1 });
  res.status(202).json(await runOut(runId));
}));
// Regenerate a variation's image with a prompt — and, when it's built, swap it in Figma
router.post('/runs/:id/concepts/:cid/image', closedPart('swipe-cards', OLD_CARDS), wrap(async (req, res) => {
  const prompt = String(req.body?.prompt || '').trim();
  if (prompt.length < 4) return res.status(400).json({ error: 'Describe the scene you want' });
  const { rows: [c] } = await db.query(`SELECT id FROM swipe_concepts WHERE id = $1 AND run_id = $2 AND decision = 'ship'`, [Number(req.params.cid), Number(req.params.id)]);
  if (!c) return res.status(404).json({ error: 'That variation isn’t shipped in this run' });
  const choice = req.body?.choice ? require('../lib/swipe/config').cleanChoice(req.body.choice) : null;
  const job = await enqueue('swipe_image', { run_id: Number(req.params.id), concept_id: c.id, prompt: prompt.slice(0, 1200), choice, by: req.user.name || null }, { dedupeKey: `img:${c.id}` });
  res.status(202).json({ queued: !!job, note: job ? 'Generating — about a minute' : 'That variation is already generating' });
}));
router.get('/images/:id', wrap(async (req, res) => {
  const img = await require('../lib/swipe/images').bytes(req.params.id);
  if (!img) return res.status(404).json({ error: 'No such image' });
  res.set('Content-Type', img.mime).set('Cache-Control', 'private, max-age=86400').send(Buffer.from(img.bytes));
}));
const frameThumbs = new Map();
router.get('/runs/:id/thumbs', wrap(async (req, res) => {
  const r = await runOut(req.params.id);
  const ids = r?.build?.built?.frame_ids || [];
  if (!ids.length) return res.json({ thumbs: {} });
  const key = `${r.id}:${ids.join(',')}:${(r.build.ops || []).filter(o => o.done).length}:${req.query.v || ''}`;
  if (!frameThumbs.has(key)) frameThumbs.set(key, await figma.reader().renders(r.build.file_key, ids, { scale: 0.3 }));
  res.json({ thumbs: frameThumbs.get(key) });
}));
router.post('/bridge-key', admin, wrap(async (req, res) => {
  const key = await require('../lib/swipe/build').newKey(req.user);
  res.json({ key, note: 'Paste this into the Swipe builder plugin once. It’s shown only now — make a new one if it’s lost.' });
}));

// ── picture engines (Higgsfield's catalog, read daily) and product looks ──
const jobRunning = async (kind) => (await db.query(`SELECT 1 FROM swipe_jobs WHERE kind = $1 AND status IN ('queued', 'running') LIMIT 1`, [kind])).rows.length > 0;
router.get('/engines', wrap(async (req, res) => {
  const engines = require('../lib/swipe/engines');
  const out = await engines.list(req.swipe);
  // first visit: nothing read yet → read now in the background
  if (!out.engines.length && !(await jobRunning('swipe_engines'))) await enqueue('swipe_engines', { by: req.user.name || 'first visit' }, { dedupeKey: 'engines:first' });
  res.json({ ...out, refreshing: await jobRunning('swipe_engines') });
}));
// A live price for one choice (Higgsfield's estimate — free, cached a few hours)
router.get('/engines/quote', wrap(async (req, res) => {
  const engines = require('../lib/swipe/engines');
  const { cleanChoice } = require('../lib/swipe/config');
  let params = {};
  try { params = JSON.parse(String(req.query.params || '{}')); } catch { /* defaults */ }
  const choice = cleanChoice({ model: req.query.model, params });
  const resolved = await engines.resolveChoice(choice);
  const credits = await engines.quote(resolved.model, resolved.params);
  res.json({ model: resolved.model, params: resolved.params, credits });
}));
router.post('/engines/refresh', admin, wrap(async (req, res) => {
  const id = await enqueue('swipe_engines', { by: req.user.name || 'admin' }, { dedupeKey: 'engines:manual' });
  res.status(202).json({ queued: !!id, note: id ? 'Reading Higgsfield’s engines — about a minute' : 'Already reading' });
}));
router.get('/products', admin, wrap(async (req, res) => {
  const products = require('../lib/swipe/products');
  res.json({ products: await products.list(), sheets_url: req.swipe.product_sheets_url || '', meta: req.swipe.products_meta || null, refreshing: await jobRunning('swipe_products') });
}));
router.put('/products/:key', admin, wrap(async (req, res) => {
  const products = require('../lib/swipe/products');
  res.json({ products: await products.pickElement(String(req.params.key), req.body?.element_id) });
}));
router.post('/products/refresh', admin, wrap(async (req, res) => {
  const id = await enqueue('swipe_products', { by: req.user.name || 'admin' }, { dedupeKey: 'products:manual' });
  res.status(202).json({ queued: !!id, note: id ? 'Reading the product sheets and Higgsfield elements — a minute or two' : 'Already reading' });
}));
router.get('/products/:key/sheet', wrap(async (req, res) => {
  const b = await require('../lib/swipe/products').sheetJpeg(req.params.key);
  if (!b) return res.status(404).json({ error: 'No sheet' });
  res.set('Content-Type', 'image/jpeg').set('Cache-Control', 'private, max-age=3600').send(Buffer.from(b));
}));
router.post('/products/:key/cutout', admin, wrap(async (req, res) => {
  const choice = req.body?.choice ? require('../lib/swipe/config').cleanChoice(req.body.choice) : null;
  // optional: the real product photo to cut out ({ photo: 'data:image/png;base64,…' } or base64 + mime) — best quality
  let photo_id = null;
  if (req.body?.photo) {
    const m = String(req.body.photo).match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,(.+)$/s);
    const mime = (m ? m[1] : String(req.body.mime || 'image/jpeg')).replace('image/jpg', 'image/jpeg');
    const bytes = Buffer.from(m ? m[2] : String(req.body.photo), 'base64');
    if (!/^image\/(png|jpeg|webp)$/.test(mime) || bytes.length < 1000 || bytes.length > 20e6) return res.status(400).json({ error: 'Send a PNG, JPEG or WebP photo of the product' });
    const { rows: [saved] } = await db.query(`INSERT INTO swipe_images (run_id, concept_id, prompt, mime, bytes, source, created_by) VALUES (NULL, NULL, $1, $2, $3, 'cutout_src', $4) RETURNING id`,
      [`${req.params.key} photo for its cut-out`, mime, bytes, req.user.name || null]);
    photo_id = saved.id;
  }
  const job = await enqueue('swipe_cutout', { key: String(req.params.key), choice, photo_id, by: req.user.name || null }, { dedupeKey: `cutout:${req.params.key}`, maxAttempts: 1 });
  res.status(202).json({ queued: !!job, note: job ? 'Making the cut-out — about two minutes' : 'That cut-out is already being made' });
}));
router.get('/elements/:id/thumb', wrap(async (req, res) => {
  const t = await require('../lib/swipe/products').elementThumb(req.params.id);
  if (!t) return res.status(404).json({ error: 'No picture' });
  res.set('Content-Type', t.mime).set('Cache-Control', 'private, max-age=86400').send(Buffer.from(t.bytes));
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
  if (to === 'on_air' && PARTS.has('swipe-on-air')) return res.status(410).json({ error: 'On Air was put away on 31 December. Swipe’s drafts go to the test file.', code: 'archived' });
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
