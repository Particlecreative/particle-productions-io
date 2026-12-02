/**
 * /api/scripts-home — Scripts, day to day (Tomer, 1 Dec 2026: "do all"). lib/scriptsHome.js has the rules.
 *   GET    /                          → the cards (light: no scenes, no shot lists) for the chosen brand
 *   GET    /:id/set                   → the on-set shot list (Shoot Mode plan + the crew's ticks)
 *   POST   /:id/ticks                 → { ticks: [{ shot_id, done, at }] } — last write wins by `at` (offline queue)
 *   GET    /:id/handoff               → what the hand-off panel shows (production, its folder links, Monday item, log)
 *   POST   /:id/handoff/production    → { production_id, confirm } link the script to a production
 *   POST   /:id/handoff/attach        → { confirm, note } a note + "Shooting" links on the production (CP only)
 *   POST   /:id/handoff/monday        → { item } remember a Monday item (link or id) — reads Monday, writes nothing
 *   DELETE /:id/handoff/monday        → forget it
 *   POST   /:id/handoff/monday/post   → { confirm, text } post the update on that item — only on a click + confirm
 *   POST   /:id/handoff/complete      → { confirm } status → production ("In production")
 *   GET    /:id/results               → linked Meta creatives / TV codes with the newest numbers On Air has
 *   GET    /results/search?kind&q&script_id → creatives / codes to link
 *   POST   /:id/results               → { kind: meta|tv, ref, label? } link one
 *   DELETE /:id/results/:kind/:ref    → unlink
 * Nothing here writes to Monday, Frame.io or Dropbox except /handoff/monday/post, which needs confirm: true.
 */
const router = require('express').Router();
const db = require('../db');
const { verifyJWT, RANK } = require('../middleware/auth');
const H = require('../lib/scriptsHome');
const Media = require('../lib/onair/media');

router.use(verifyJWT);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REF_RE = { meta: /^[A-Za-z0-9_:.-]{1,96}$/, tv: /^[A-Za-z0-9_-]{2,40}$/ };

const fail = (res, err, label) => {
  if (!err?.status || err.status >= 500) console.error(`[scripts-home] ${label}`, err?.stack || err);
  res.status(err?.status || 500).json({ error: err?.status ? err.message : 'Server error' });
};
const bad = (status, message) => Object.assign(new Error(message), { status });
const rankOf = (req) => (req.user?.super_admin ? RANK.Admin : (RANK[req.user?.role] ?? -1));
const canWrite = (req) => rankOf(req) >= 1;                  // everyone but view-only
const canHandOff = (req) => rankOf(req) >= RANK.Editor;      // producers / admins
const userBrands = (req) => [...new Set([req.user?.brand_id, ...(req.user?.brand_ids || [])].filter(Boolean))];
const mayBrand = (req, brandId) => !!req.user?.super_admin || !brandId || userBrands(req).includes(brandId);
const particle = (req) => { const u = req.user || {}; return !!(u.super_admin || u.role === 'Admin' || u.brand_id === 'particle' || (u.brand_ids || []).includes('particle')); };
const who = (req) => req.user?.name || req.user?.email || 'Someone';
const originOf = (req) => String(process.env.APP_URL || req.headers.origin || '').replace(/\/$/, '');

/** The brand the list shows: the one picked in the UI when the user may see it, else their own (same rule as /api/scripts). */
function listBrand(req) {
  const asked = req.query.brand_id;
  return asked && (req.user?.super_admin || (req.user?.brand_ids || []).includes(asked)) ? asked : req.user?.brand_id;
}

async function scriptRow(req, cols = 's.*') {
  if (!UUID_RE.test(String(req.params.id || ''))) throw bad(404, 'Not found');
  await H.ensure();
  const { rows: [r] } = await db.query(`SELECT ${cols}, s.brand_id AS _brand, p.project_name FROM scripts s LEFT JOIN productions p ON p.id = s.production_id WHERE s.id = $1`, [req.params.id]);
  if (!r || !mayBrand(req, r._brand)) throw bad(404, 'Not found');
  return r;
}
async function cardOf(req, id) {
  const { rows: [r] } = await db.query(H.listSql('WHERE s.id = $1'), [id]);
  return r ? H.shapeCard(r, { userId: req.user?.id }) : null;
}

// ── the cards ──
router.get('/', async (req, res) => {
  try {
    await H.ensure();
    const brand = listBrand(req);
    const vals = []; const where = [];
    if (brand) where.push(`s.brand_id = $${vals.push(brand)}`);
    if (req.query.production_id) where.push(`s.production_id = $${vals.push(String(req.query.production_id))}`);
    const { rows } = await db.query(H.listSql(where.length ? `WHERE ${where.join(' AND ')}` : ''), vals);
    res.set('Cache-Control', 'no-store').json(rows.map(r => H.shapeCard(r, { userId: req.user?.id })));
  } catch (err) { fail(res, err, 'list'); }
});

// ── on set ──
router.get('/:id/set', async (req, res) => {
  try {
    const r = await scriptRow(req, 's.id, s.title, s.status, s.production_id, s.shoot, s.set_ticks');
    res.set('Cache-Control', 'no-store').json(H.setView(r));
  } catch (err) { fail(res, err, 'set'); }
});

router.post('/:id/ticks', async (req, res) => {
  if (!canWrite(req)) return res.status(403).json({ error: 'View-only access' });
  if (!UUID_RE.test(String(req.params.id || ''))) return res.status(404).json({ error: 'Not found' });
  if (!Array.isArray(req.body?.ticks)) return res.status(400).json({ error: 'ticks required' });
  let client;
  try {
    await H.ensure();
    client = await db.connect();
    await client.query('BEGIN');
    const { rows: [r] } = await client.query('SELECT id, brand_id, shoot, set_ticks FROM scripts WHERE id = $1 FOR UPDATE', [req.params.id]);
    if (!r || !mayBrand(req, r.brand_id)) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Not found' }); }
    const shotIds = new Set((Array.isArray(r.shoot?.shots) ? r.shoot.shots : []).map(s => String(s?.id)));
    const { ticks, applied } = H.mergeTicks(r.set_ticks, req.body.ticks, { by: who(req), shotIds });
    if (applied.length) await client.query('UPDATE scripts SET set_ticks = $2::jsonb WHERE id = $1', [req.params.id, JSON.stringify(ticks)]);
    await client.query('COMMIT');
    res.json({ ticks, applied });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    fail(res, err, 'ticks');
  } finally { client?.release(); }
});

// ── hand-off ──
const FOLDER_RE = /(^|\.)(frame\.io|f\.io|dropbox\.com)\//i;

router.get('/:id/handoff', async (req, res) => {
  try {
    const r = await scriptRow(req, 's.id, s.status, s.production_id, s.scenes, s.shoot, s.handoff');
    const card = await cardOf(req, r.id);
    const sceneFrames = (Array.isArray(r.scenes) ? r.scenes : []).flatMap((sc, i) => (Array.isArray(sc?.images) ? sc.images : [])
      .filter(im => im?.url && /^(https?:\/\/|\/[^/])/.test(im.url)).slice(0, 4).map((im, j) => ({ code: `Scene ${i + 1}${j ? ` · ${j + 1}` : ''}`, setup: null, url: im.url, kind: 'scene' })));
    const shoot = r.shoot && typeof r.shoot === 'object' ? r.shoot : null;
    const shots = Array.isArray(shoot?.shots) ? shoot.shots : [];
    let production = null; let links = [];
    if (r.production_id) {
      const [{ rows: [p] }, { rows: l }] = await Promise.all([
        db.query('SELECT id, project_name, stage, brand_id FROM productions WHERE id = $1', [r.production_id]),
        db.query('SELECT id, category, title, url FROM links WHERE production_id = $1 ORDER BY category, "order" ASC', [r.production_id]).catch(() => ({ rows: [] })),
      ]);
      production = p ? { id: p.id, project_name: p.project_name, stage: p.stage } : null;
      links = l;
    }
    const h = r.handoff && typeof r.handoff === 'object' ? r.handoff : {};
    const mondayToken = await require('../lib/mondayUser').tokenFor(req.user?.id).catch(() => null);
    res.set('Cache-Control', 'no-store').json({
      card,
      production,
      folders: links.filter(l => FOLDER_RE.test(String(l.url || '').replace(/^https?:\/\//, ''))).map(l => ({ title: l.title, url: l.url, category: l.category })),
      attached: links.some(l => String(l.url || '').includes(r.id)),
      frames: [
        ...sceneFrames.slice(0, 60),
        ...shots.filter(s => s?.frame?.url && /^(https?:\/\/|\/[^/])/.test(s.frame.url)).map(s => ({ code: s.code, setup: s.setup || null, url: s.frame.url, kind: 'shot' })),
      ],
      shoot: shoot ? { shots: shots.length, setups: Array.isArray(shoot.setups) ? shoot.setups.length : 0, status: shoot.status || null } : null,
      monday: { item_id: h.monday_item_id || null, item_name: h.monday_item_name || null, board_name: h.monday_board_name || null, as_you: !!mondayToken?.token },
      handed_off_at: h.handed_off_at || null, handed_off_by: h.by || null,
      log: Array.isArray(h.log) ? h.log : [],
      summary: card ? H.handoffSummary({ card, shoot, origin: originOf(req) }) : '',
      can_hand_off: canHandOff(req),
    });
  } catch (err) { fail(res, err, 'handoff'); }
});

async function saveHandoff(id, handoff) {
  await db.query('UPDATE scripts SET handoff = $2::jsonb WHERE id = $1', [id, JSON.stringify(handoff)]);
}

router.post('/:id/handoff/production', async (req, res) => {
  try {
    if (!canHandOff(req)) throw bad(403, 'Editor access required');
    if (req.body?.confirm !== true) throw bad(400, 'Confirm first');
    const r = await scriptRow(req, 's.id, s.handoff');
    const pid = String(req.body?.production_id || '').trim();
    if (!pid) throw bad(400, 'Pick a production');
    const { rows: [p] } = await db.query('SELECT id, project_name, brand_id FROM productions WHERE id = $1', [pid]);
    if (!p || !mayBrand(req, p.brand_id)) throw bad(404, 'Production not found');
    await db.query('UPDATE scripts SET production_id = $2, updated_at = NOW() WHERE id = $1', [r.id, p.id]);
    await saveHandoff(r.id, H.logEntry(r.handoff, 'production', { by: who(req), detail: `${p.id} ${p.project_name || ''}`.trim() }));
    res.json({ ok: true, card: await cardOf(req, r.id) });
  } catch (err) { fail(res, err, 'handoff production'); }
});

router.post('/:id/handoff/attach', async (req, res) => {
  try {
    if (!canHandOff(req)) throw bad(403, 'Editor access required');
    if (req.body?.confirm !== true) throw bad(400, 'Confirm first');
    const r = await scriptRow(req, 's.id, s.production_id, s.shoot, s.handoff');
    if (!r.production_id) throw bad(400, 'Link a production first');
    const card = await cardOf(req, r.id);
    const shoot = r.shoot && typeof r.shoot === 'object' ? r.shoot : null;
    const body = H.handoffSummary({ card, shoot, origin: originOf(req), note: req.body?.note || '' });
    const { rows: [comment] } = await db.query(
      'INSERT INTO comments (production_id, user_id, author, body, mentions) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [r.production_id, UUID_RE.test(String(req.user?.id || '')) ? req.user.id : null, who(req), body, []]);
    const want = [
      { title: `Script — ${card.title}`.slice(0, 200), url: `/scripts?script_id=${r.id}` },
      ...(Array.isArray(shoot?.shots) && shoot.shots.length ? [{ title: `Shot list on set — ${card.title}`.slice(0, 200), url: `/scripts/${r.id}/set` }] : []),
    ];
    const { rows: have } = await db.query('SELECT url FROM links WHERE production_id = $1', [r.production_id]);
    const added = [];
    for (const l of want) {
      if (have.some(h => h.url === l.url)) continue;
      const { rows: [o] } = await db.query('SELECT COALESCE(MAX("order"), -1) + 1 AS next FROM links WHERE production_id = $1 AND category = $2', [r.production_id, 'Shooting']);
      await db.query('INSERT INTO links (production_id, category, title, url, "order") VALUES ($1, $2, $3, $4, $5)', [r.production_id, 'Shooting', l.title, l.url, o?.next ?? 0]);
      added.push(l.url);
    }
    require('../lib/auditLog').logAction({ production_id: r.production_id, entity: 'script', action: 'handoff', summary: `Script "${card.title}" handed off — note + ${added.length} link${added.length === 1 ? '' : 's'}`, user_id: req.user?.id, user_name: who(req) });
    await saveHandoff(r.id, H.logEntry(r.handoff, 'attach', { by: who(req), detail: `Note on ${r.production_id}${added.length ? ` + ${added.length} link${added.length === 1 ? '' : 's'}` : ''}` }));
    res.json({ ok: true, comment_id: comment?.id || null, links_added: added.length });
  } catch (err) { fail(res, err, 'handoff attach'); }
});

router.post('/:id/handoff/monday', async (req, res) => {
  try {
    if (!canHandOff(req)) throw bad(403, 'Editor access required');
    const r = await scriptRow(req, 's.id, s.handoff');
    const item = H.parseMondayItem(req.body?.item);
    if (!item) throw bad(400, 'Paste a Monday item link (…/pulses/123…) or its number');
    // read only: the item's name and board, so the person sees what they linked
    let name = null; let board = null;
    try {
      const { mondayQuery } = require('../lib/monday');
      const d = await mondayQuery('query ($ids: [ID!]) { items(ids: $ids) { id name board { id name } } }', { ids: [item] }, { retries: 1 });
      const it = d?.items?.[0];
      if (!it) throw bad(404, 'Monday has no item with that number (or CP can’t see it)');
      name = it.name || null; board = it.board?.name || null;
    } catch (e) { if (e.status) throw e; console.warn('[scripts-home] Monday lookup', e.message); }
    const h = H.logEntry({ ...(r.handoff || {}), monday_item_id: item, monday_item_name: name, monday_board_name: board }, 'monday-link', { by: who(req), detail: name || item });
    await saveHandoff(r.id, h);
    res.json({ ok: true, monday: { item_id: item, item_name: name, board_name: board } });
  } catch (err) { fail(res, err, 'handoff monday link'); }
});

router.delete('/:id/handoff/monday', async (req, res) => {
  try {
    if (!canHandOff(req)) throw bad(403, 'Editor access required');
    const r = await scriptRow(req, 's.id, s.handoff');
    const { monday_item_id: _i, monday_item_name: _n, monday_board_name: _b, ...rest } = r.handoff || {};
    await saveHandoff(r.id, H.logEntry(rest, 'monday-unlink', { by: who(req) }));
    res.json({ ok: true });
  } catch (err) { fail(res, err, 'handoff monday unlink'); }
});

router.post('/:id/handoff/monday/post', async (req, res) => {
  try {
    if (!canHandOff(req)) throw bad(403, 'Editor access required');
    if (req.body?.confirm !== true) throw bad(400, 'Confirm the Monday update first');
    const r = await scriptRow(req, 's.id, s.handoff');
    const item = r.handoff?.monday_item_id;
    if (!item) throw bad(400, 'Link a Monday item first');
    const text = String(req.body?.text || '').trim();
    if (!text) throw bad(400, 'Write the update first');
    // the Studio's own writer: allow-listed boards only, as the person when their Monday is connected
    const { getCreativeConfig } = require('../lib/creative/config');
    const W = require('../lib/studio/write');
    const config = await getCreativeConfig(r._brand || 'particle');
    const token = (await require('../lib/mondayUser').tokenFor(req.user?.id).catch(() => null))?.token || null;
    const out = await W.postUpdate(config, item, text, who(req), [], { token });
    await saveHandoff(r.id, H.logEntry(r.handoff, 'monday-post', { by: who(req), detail: `Update ${out?.id || ''} on ${r.handoff.monday_item_name || item}${out?.as_user ? ' (as you)' : ''}` }));
    res.json({ ok: true, update_id: out?.id || null, as_user: !!out?.as_user });
  } catch (err) {
    if (/Not a Studio task/.test(err?.message || '')) return res.status(400).json({ error: 'That item isn’t on a Studio board (video / design) — CP only posts updates there' });
    fail(res, err, 'handoff monday post');
  }
});

router.post('/:id/handoff/complete', async (req, res) => {
  try {
    if (!canHandOff(req)) throw bad(403, 'Editor access required');
    if (req.body?.confirm !== true) throw bad(400, 'Confirm first');
    const r = await scriptRow(req, 's.id, s.status, s.handoff');
    if (!['approved', 'production'].includes(r.status)) throw bad(409, 'Approve the script first');
    const now = new Date().toISOString();
    const h = H.logEntry({ ...(r.handoff || {}), handed_off_at: now, by: who(req) }, 'in-production', { by: who(req), now });
    await db.query(`UPDATE scripts SET status = 'production', handoff = $2::jsonb, updated_at = NOW() WHERE id = $1`, [r.id, JSON.stringify(h)]);
    res.json({ ok: true, card: await cardOf(req, r.id) });
  } catch (err) { fail(res, err, 'handoff complete'); }
});

// ── results ──
/** TV codes → totals: Particle Brain first (history from 2024), else the agency's airings. */
async function tvTotals(codes) {
  const up = [...new Set((codes || []).map(c => String(c).toUpperCase()).filter(Boolean))];
  if (!up.length) return {};
  const agg = (tbl, code, day, name, product) => `SELECT UPPER(${code}) AS code, MAX(${name}) AS name, ${product} AS product,
      SUM(spend) AS spend, SUM(orders) AS orders, SUM(revenue) AS revenue, SUM(spend) FILTER (WHERE ${day} > CURRENT_DATE - 8) AS spend_7,
      MIN(${day})::text AS first, MAX(${day})::text AS last
    FROM ${tbl} WHERE UPPER(${code}) = ANY($1) GROUP BY 1`;
  const out = {};
  const brain = await db.query(agg('onair_brain_air', 'creative', 'day', 'creative_name', 'COALESCE(MAX(product_name), MAX(product))'), [up]).then(x => x.rows).catch(() => []);
  for (const r of brain) out[r.code] = r;
  const rest = up.filter(c => !out[c]);
  if (rest.length) {
    const air = await db.query(agg('onair_tv_airings', 'code', 'aired_on', 'name', 'MAX(product)'), [rest]).then(x => x.rows).catch(() => []);
    for (const r of air) out[r.code] = r;
  }
  return out;
}

async function metaCreatives() {
  try {
    const m = await Media.getMedia();
    return { connected: !!m?.connected && m?.ready !== false, creatives: Array.isArray(m?.creatives) ? m.creatives : [] };
  } catch (e) {
    console.warn('[scripts-home] On Air media', e.message);
    return { connected: false, creatives: [] };
  }
}

router.get('/results/search', async (req, res) => {
  try {
    if (!particle(req)) return res.status(403).json({ error: 'Results come from On Air (Particle)' });
    const kind = req.query.kind === 'tv' ? 'tv' : 'meta';
    const q = String(req.query.q || '').trim().slice(0, 80);
    if (kind === 'meta') {
      const m = await metaCreatives();
      return res.json({ kind, connected: m.connected, results: q ? H.searchMeta(m.creatives, q) : H.searchMeta(m.creatives, '', { limit: 12 }) });
    }
    // TV: the TV Library's commercials with a code (this script's production first), then codes only On Air knows
    let productionId = null;
    if (UUID_RE.test(String(req.query.script_id || ''))) {
      const { rows: [s] } = await db.query('SELECT production_id, brand_id FROM scripts WHERE id = $1', [req.query.script_id]);
      if (s && mayBrand(req, s.brand_id)) productionId = s.production_id;
    }
    const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    const { rows: lib } = await db.query(
      `SELECT li.code, li.title, li.product, li.production_id, li.market, p.project_name
         FROM library_items li LEFT JOIN productions p ON p.id = li.production_id
        WHERE li.brand_id = 'particle' AND COALESCE(li.code, '') <> ''
          AND ($1 = '' OR li.title ILIKE $2 OR li.code ILIKE $2 OR li.product ILIKE $2 OR p.project_name ILIKE $2 OR ($3::text IS NOT NULL AND li.production_id = $3))
        ORDER BY (li.production_id IS NOT DISTINCT FROM $3) DESC, li.title ASC LIMIT 60`, [q, like, productionId]).catch(() => ({ rows: [] }));
    const byCode = new Map();
    for (const l of lib) {
      const k = String(l.code).toUpperCase();
      if (byCode.has(k) && byCode.get(k).market === 'US') continue;
      byCode.set(k, { code: k, label: l.title, product: l.product, production_id: l.production_id, project_name: l.project_name, market: l.market, same_production: !!productionId && l.production_id === productionId });
    }
    if (q && byCode.size < 20) {
      const { rows: aired } = await db.query(
        `SELECT UPPER(code) AS code, MAX(name) AS name, MAX(product) AS product FROM onair_tv_airings
          WHERE code ILIKE $1 OR name ILIKE $1 GROUP BY 1 ORDER BY MAX(aired_on) DESC LIMIT 20`, [like]).catch(() => ({ rows: [] }));
      for (const a of aired) if (a.code && !byCode.has(a.code)) byCode.set(a.code, { code: a.code, label: a.name || a.code, product: a.product || null });
    }
    const list = [...byCode.values()].slice(0, 25);
    const totals = await tvTotals(list.map(l => l.code));
    res.json({ kind, connected: true, results: list.map(l => ({ kind: 'tv', ref: l.code, label: l.label, product: l.product, production_id: l.production_id || null, project_name: l.project_name || null, same_production: !!l.same_production, snapshot: totals[l.code] ? H.tvSnapshot(totals[l.code]) : null })) });
  } catch (err) { fail(res, err, 'results search'); }
});

router.get('/:id/results', async (req, res) => {
  try {
    const r = await scriptRow(req, 's.id, s.ad_links');
    const links = Array.isArray(r.ad_links) ? r.ad_links : [];
    if (!particle(req)) return res.json({ links: links.map(({ snapshot: _s, ...l }) => l), summary: null, sources: { meta: false, tv: false }, money: false });
    const now = new Date().toISOString();
    const metaLinks = links.filter(l => l.kind === 'meta');
    const m = metaLinks.length ? await metaCreatives() : { connected: false, creatives: [] };
    const byRef = new Map();
    for (const c of m.creatives) { if (c.key) byRef.set(String(c.key), c); if (c.ad_id) byRef.set(String(c.ad_id), c); }
    const totals = await tvTotals(links.filter(l => l.kind === 'tv').map(l => l.ref));
    let changed = false;
    const fresh = links.map((l) => {
      if (l.kind === 'meta') {
        const c = byRef.get(String(l.ref));
        if (!c) return { ...l, fresh: false };
        changed = true;
        return { ...l, label: l.label || c.label, product: l.product || c.product || null, snapshot: H.metaSnapshot(c), snapshot_at: now, fresh: true, thumb: c.thumb || null, ads_manager: c.ads_manager || null };
      }
      const t = totals[String(l.ref).toUpperCase()];
      if (!t) return { ...l, fresh: false };
      changed = true;
      return { ...l, label: l.label || t.name || l.ref, product: l.product || t.product || null, snapshot: H.tvSnapshot(t), snapshot_at: now, fresh: true };
    });
    if (changed) {
      // keep the newest numbers on the script (only when nobody linked / unlinked meanwhile)
      const keep = fresh.map(({ fresh: _f, thumb: _t, ads_manager: _a, ...l }) => l);
      await db.query('UPDATE scripts SET ad_links = $2::jsonb WHERE id = $1 AND ad_links IS NOT DISTINCT FROM $3::jsonb', [r.id, JSON.stringify(keep), JSON.stringify(r.ad_links ?? null)]).catch(() => {});
    }
    res.set('Cache-Control', 'no-store').json({ links: fresh, summary: H.summarizeResults(fresh), sources: { meta: m.connected, tv: true }, money: true });
  } catch (err) { fail(res, err, 'results'); }
});

router.post('/:id/results', async (req, res) => {
  try {
    if (!canWrite(req)) throw bad(403, 'View-only access');
    if (!particle(req)) throw bad(403, 'Results come from On Air (Particle)');
    const kind = req.body?.kind;
    const ref = String(req.body?.ref || '').trim();
    if (!REF_RE[kind] || !REF_RE[kind].test(ref)) throw bad(400, 'Pick a creative or a TV code');
    const r = await scriptRow(req, 's.id, s.ad_links');
    let snapshot = null; let label = String(req.body?.label || '').slice(0, 200) || null; let product = String(req.body?.product || '').slice(0, 80) || null;
    if (kind === 'meta') {
      const c = (await metaCreatives()).creatives.find(x => String(x.key) === ref || String(x.ad_id) === ref);
      if (c) { snapshot = H.metaSnapshot(c); label = label || c.label; product = product || c.product || null; }
    } else {
      const t = (await tvTotals([ref]))[ref.toUpperCase()];
      if (t) { snapshot = H.tvSnapshot(t); label = label || t.name; product = product || t.product || null; }
    }
    const link = { kind, ref: kind === 'tv' ? ref.toUpperCase() : ref, label: label || ref, product, snapshot, snapshot_at: snapshot ? new Date().toISOString() : null, linked_by: who(req), linked_at: new Date().toISOString() };
    const links = H.upsertLink(r.ad_links, link);
    await db.query('UPDATE scripts SET ad_links = $2::jsonb WHERE id = $1', [r.id, JSON.stringify(links)]);
    res.json({ ok: true, links, summary: H.summarizeResults(links) });
  } catch (err) { fail(res, err, 'results link'); }
});

router.delete('/:id/results/:kind/:ref', async (req, res) => {
  try {
    if (!canWrite(req)) throw bad(403, 'View-only access');
    const r = await scriptRow(req, 's.id, s.ad_links');
    const links = (Array.isArray(r.ad_links) ? r.ad_links : []).filter(l => !(l.kind === req.params.kind && String(l.ref) === String(req.params.ref)));
    await db.query('UPDATE scripts SET ad_links = $2::jsonb WHERE id = $1', [r.id, JSON.stringify(links)]);
    res.json({ ok: true, links, summary: H.summarizeResults(links) });
  } catch (err) { fail(res, err, 'results unlink'); }
});

module.exports = router;
