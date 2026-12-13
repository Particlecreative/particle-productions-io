/**
 * SWIPE 🃏 — tickets from the Design board (read-only), and where each one would land in Figma.
 *
 * Columns are found by title at runtime (Status, Product, Campaign, Holiday Campaign, Platform, Designer, Figma Link,
 * Supporting Text, Concept, Versions, Sizes, Brands…) — never hardcoded ids. The board has no "Copy V1/V2/V3" columns
 * (spec §3.5 assumed them): the number of copy variants comes from Versions until the deal reads the copy itself.
 */
const db = require('../../db');
const monday = require('../monday');
const { ensure } = require('./schema');
const { getConfig } = require('./config');
const G = require('./grammar');
const { routeTicket, pkey } = require('./route');
const { sectionLayout, nextSlot, pickSizes } = require('./place');
const structure = require('./structure');

const WANT = {
  status: ['status', /^status$/i],
  product: ['dropdown', /^product$/i],
  campaign: ['dropdown', /^campaign$/i],
  holiday: ['status', /^holiday campaign$/i],
  platform: ['status', /^platform$/i],
  brand: ['status', /^brands?$/i],
  designer: ['people', /^designer$/i],
  requested: ['people', /^requested by$/i],
  figma: ['link', /^figma link$/i],
  supporting: ['long_text', /^supporting text$/i],
  concept: ['long_text', /^concept$/i],
  versions: ['numbers', /^versions?$/i],
  sizes: ['dropdown', /^sizes$/i],
  other_sizes: ['text', /^other sizes$/i],
  deadline: ['date', /^deadline$/i],
  department: ['status', /^department$/i],
};

async function columns(boardId) {
  const meta = await monday.boardMeta(boardId);
  const cols = {};
  for (const [key, [type, re]] of Object.entries(WANT)) {
    const c = Object.values(meta.columns).find(x => re.test(x.title) && (x.type === type || (type === 'status' && x.type === 'color')));
    if (c) cols[key] = c.id;
  }
  return { meta, cols };
}

const textOf = (item, id) => (id ? item.column_values?.find(v => v.id === id) : null);
const list = (s) => String(s || '').split(',').map(x => x.trim()).filter(Boolean);

/** A Monday item → the fields Swipe reads (pure apart from the column map). */
function shape(item, cols) {
  const v = (k) => textOf(item, cols[k]);
  const t = (k) => G.clean(v(k)?.text || '');
  const holiday = t('holiday');
  const persons = (k) => (v(k)?.persons_and_teams || []).filter(p => p.kind === 'person').map(p => String(p.id));
  const figmaUrl = (() => { const raw = v('figma'); try { return JSON.parse(raw?.value || '{}').url || null; } catch { return raw?.text || null; } })();
  return {
    id: String(item.id), name: G.clean(item.name), url: item.url, group: item.group?.title || null, created_at: item.created_at,
    lane: G.laneOfTitle(item.name),
    status: t('status') || null,
    products: list(t('product')), campaigns: list(t('campaign')), holiday: holiday && !/^(none|-)$/i.test(holiday) ? holiday : null,
    platform: t('platform') || null, brand: t('brand') || null, department: t('department') || null,
    designer: { ids: persons('designer'), names: list(t('designer')) },
    requested_by: list(t('requested')),
    figma_link: figmaUrl,
    supporting: v('supporting')?.text || '', concept: v('concept')?.text || '',
    versions: Number(t('versions')) || null, sizes: list(t('sizes')), other_sizes: t('other_sizes') || null,
    deadline: t('deadline') || null,
  };
}

/** Is a status label on the board (and active)? */
const hasLabel = (meta, colId, label) => {
  const m = meta.statusMaps?.[colId];
  const idx = m?.byLabel?.[String(label).toLowerCase().replace(/\s+/g, ' ').trim()];
  return idx != null && !m.byIndex?.[idx]?.deactivated ? Number(idx) : null;
};

async function tables() {
  await ensure();
  const [aliases, creators, rules] = await Promise.all([
    db.query('SELECT * FROM swipe_aliases').then(r => r.rows),
    db.query('SELECT * FROM swipe_creators ORDER BY seen DESC').then(r => r.rows),
    db.query('SELECT * FROM swipe_rules ORDER BY pinned DESC, priority, id').then(r => r.rows),
  ]);
  return { aliases, creators, rules };
}

/** The latest correction an admin made for this ticket on the Swipe screen (page pick / slot drag). */
async function override(itemId) {
  const { rows } = await db.query(`SELECT * FROM swipe_corrections WHERE monday_item_id = $1 AND source = 'admin' ORDER BY seen_at DESC LIMIT 1`, [String(itemId)]);
  return rows[0] || null;
}

/** The section name parts for a ticket on a page. */
function sectionParts(ticket, page, { creators, fallback = 'SWIPE', aliases = [] }) {
  const holidaysPage = page.role === 'holidays';
  const alias = (n) => aliases.find(a => pkey(a.alias) === pkey(n))?.canonical || n;
  const products = ticket.products.map(alias);
  const product = page.role === 'products' && !/multiple products/i.test(page.label) && !holidaysPage ? page.label
    : products.length > 1 ? products.join(' + ') : (products[0] || page.label);
  const year = new Date(ticket.created_at || Date.now()).getFullYear();
  const campaign = holidaysPage
    ? (ticket.campaigns[0] || (ticket.holiday ? `${ticket.holiday} ${year}` : page.label))
    : null;
  const channel = ticket.platform && !/^other$/i.test(ticket.platform) ? ticket.platform : 'Meta';
  const concept = G.conceptFromTitle(ticket.name, { product: ticket.products[0], campaign: ticket.campaigns[0], channel });
  const creator = ticket.designer.names[0] ? G.creatorTag(ticket.designer.names[0], creators, fallback) : fallback;
  return { product, campaign, channel, concept, creator };
}

/**
 * Where a ticket lands: route (file + page) → the page as last crawled → section size → next free slot → names.
 * Uses the stored model only (no Figma calls), so the queue can show it for every row.
 */
async function destination(ticket, { cfg, model, tabs, withMap = false, variants: forced = null } = {}) {
  cfg = cfg || await getConfig();
  model = model || await structure.latest();
  tabs = tabs || await tables();
  const files = model.files.map(f => ({ file_key: f.file_key, name: f.name, role: f.role, lane: f.lane || 'Particle', pages: f.pages }));
  let route = routeTicket(ticket, { files, aliases: tabs.aliases, rules: tabs.rules, min: cfg.confidence_min });
  const ov = await override(ticket.id);
  if (ov?.after?.page_id) {
    const f = files.find(x => x.file_key === ov.after.file_key);
    const p = f?.pages.find(x => x.page_id === ov.after.page_id);
    if (p) route = { ...route, rule: 'override', file_key: f.file_key, file_name: f.name, page_id: p.page_id, page_label: p.label, group: p.group, confidence: 1, inbox: false, reason: `Picked by ${ov.by_user || 'an admin'}` };
  }
  const variants = Math.max(1, Math.min(forced || ticket.versions || 1, 8));
  const sizes = pickSizes({ ticket: ticket.sizes, cfg: cfg.sizes });
  const layout = sectionLayout(variants, sizes, cfg.grid);
  const concept = G.conceptFromTitle(ticket.name, { product: ticket.products[0], campaign: ticket.campaigns[0], channel: ticket.platform });
  const out = { route, concept, variants, variants_from: forced ? 'cards shipped' : ticket.versions ? 'Versions column' : 'default (no Versions)', sizes, layout: { width: layout.width, height: layout.height }, model_version: model.version };
  if (!model.version) return { ...out, needs_crawl: true };
  if (route.inbox || !route.page_id) return out;
  const pg = await structure.page(route.file_key, route.page_id);
  if (!pg) return out;
  const role = files.find(f => f.file_key === route.file_key)?.role;
  const fileLane = files.find(f => f.file_key === route.file_key)?.lane || 'Particle';
  const grid = { padding: pg.grid?.padding ?? cfg.grid.padding, pitch: pg.grid?.pitch ?? cfg.grid.pitch, rowGap: cfg.grid.rowGap };
  const pageSizes = pickSizes({ page: pg.grid?.rows, ticket: ticket.sizes, cfg: cfg.sizes });
  const sized = sectionLayout(variants, pageSizes, grid);
  const { rows: [prev] } = await db.query('SELECT * FROM swipe_placements WHERE monday_item_id = $1 AND mode = $2 AND file_key = $3', [ticket.id, cfg.mode, route.file_key]);
  const slot = ov?.after?.slot && ov.after.page_id === route.page_id
    ? { ...ov.after.slot, w: sized.width, h: sized.height, reason: `Placed by ${ov.by_user || 'an admin'}` }
    : nextSlot(pg.nodes || [], { w: sized.width, h: sized.height }, { existing: prev?.page_id === route.page_id ? prev.bounds : null });
  const parts = { ...sectionParts(ticket, { ...pg, role }, { creators: tabs.creators, fallback: cfg.creator_fallback, aliases: tabs.aliases }), lane: fileLane !== 'Particle' ? fileLane : null };
  const style = { channelCase: pg.grammar?.channel_case, frameCreator: pg.grammar?.frame_creator, sep: pg.grammar?.sep, vPad: pg.grammar?.v_pad };
  const section = G.formatSection(parts, style);
  const frames = sized.frames.map(f => ({ ...f, name: G.formatFrame(parts, f.w, f.h, f.v, style) }));
  return {
    ...out, sizes: pageSizes, layout: { width: sized.width, height: sized.height }, slot, parts, section_name: section, frames,
    figma_url: `https://www.figma.com/design/${route.file_key}/?node-id=${encodeURIComponent(route.page_id.replace(':', '-'))}`,
    page: withMap ? { label: pg.label, group: pg.group, grid: pg.grid, grammar: pg.grammar, nodes: (pg.nodes || []).map(n => ({ id: n.id, type: n.type, name: n.name, x: n.x, y: n.y, w: n.w, h: n.h, band: n.band })) } : { label: pg.label, group: pg.group },
    rebuild: !!prev,
  };
}

const norm = (x) => String(x || '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Items in some groups of a board (newest first), with the same fields as fetchAllItems. */
async function itemsInGroups(boardId, groupIds, cols) {
  if (!groupIds.length) return [];
  const d = await monday.mondayQuery(
    `query ($board: [ID!], $groups: [String], $cols: [String!]) { boards(ids: $board) { groups(ids: $groups) { id items_page(limit: 100) { items { ${monday.ITEM_FIELDS} } } } } }`,
    { board: [String(boardId)], groups: groupIds, cols });
  return (d?.boards?.[0]?.groups || []).flatMap(g => g.items_page?.items || []);
}

/**
 * The queue (Tomer, 30 Nov 2026: "tickets on Form Requests / Pending, or paste a Monday ticket link"):
 * Design items in the queue groups (Form Requests) or the queue statuses (Ready for Swipe once it exists, Pending,
 * Ready for Assignment), Particle-brand Meta work, newest first. Any other ticket opens by pasting its link.
 */
async function queue({ limit = 150 } = {}) {
  const cfg = await getConfig();
  const { meta, cols } = await columns(cfg.design_board);
  if (!cols.status) throw new Error('The Design board has no Status column');
  const wantStatuses = [...cfg.trigger_statuses, ...(cfg.queue_statuses || cfg.queue_fallback_statuses || [])];
  const statuses = [...new Map(wantStatuses.map(l => [norm(l), { label: l, idx: hasLabel(meta, cols.status, l) }])).values()].filter(x => x.idx != null);
  const groups = (cfg.queue_groups || []).map(t => meta.groups.find(g => norm(g.title) === norm(t))).filter(Boolean);
  const [byStatus, byGroup] = await Promise.all([
    statuses.length ? monday.fetchAllItems(cfg.design_board, {
      cols: Object.values(cols),
      queryParams: { rules: [{ column_id: cols.status, compare_value: statuses.map(x => x.idx), operator: 'any_of' }], order_by: [{ column_id: '__creation_log__', direction: 'desc' }] },
      limit: 100, maxPages: 2,
    }).then(r => r.items) : [],
    itemsInGroups(cfg.design_board, groups.map(g => g.id), Object.values(cols)),
  ]);
  const seen = new Set();
  let rows = [...byGroup, ...byStatus].filter(i => !seen.has(String(i.id)) && seen.add(String(i.id))).map(i => shape(i, cols));
  rows = rows.filter(r => (!r.brand || /particle/i.test(r.brand)) && (!r.platform || /meta/i.test(r.platform)));
  rows.sort((x, y) => String(y.created_at || '').localeCompare(String(x.created_at || '')));
  const total = rows.length;
  rows = rows.slice(0, limit);
  const model = await structure.latest();
  const tabs = await tables();
  const out = [];
  for (const r of rows) {
    const d = await destination(r, { cfg, model, tabs }).catch(e => ({ error: e.message }));
    out.push({ ...r, supporting: undefined, concept: undefined, destination: d });
  }
  const triggerOn = cfg.trigger_statuses.some(l => hasLabel(meta, cols.status, l) != null);
  return {
    items: out, total, groups: groups.map(g => g.title), statuses: statuses.map(x => x.label),
    missing_trigger: triggerOn ? [] : cfg.trigger_statuses, fallback: !triggerOn, model_version: model.version,
  };
}

/** "https://….monday.com/boards/8036329818/pulses/123" · "…/items/123" · "123" → item id (pure). */
function itemIdFrom(text) {
  const t = String(text || '').trim();
  const m = t.match(/\/(?:pulses|items)\/(\d{5,20})/) || t.match(/[?&]item(?:_id)?=(\d{5,20})/) || t.match(/^(\d{5,20})$/);
  return m ? m[1] : null;
}

/** One ticket: the brief (columns + the first update), and where it lands, with the page mini-map. */
async function ticket(itemId) {
  const cfg = await getConfig();
  const { cols } = await columns(cfg.design_board);
  const items = await monday.itemsByIds([String(itemId)], { cols: Object.values(cols) });
  if (!items[0]) throw Object.assign(new Error('No Monday ticket with that id — check the link'), { status: 404 });
  if (items[0].board?.id && String(items[0].board.id) !== String(cfg.design_board)) throw Object.assign(new Error('That ticket is on another board — Swipe works on Design Projects 2.0 tickets'), { status: 400 });
  const t = shape(items[0], cols);
  const up = await monday.mondayQuery(`query ($ids: [ID!]) { items(ids: $ids) { updates(limit: 50) { id text_body created_at creator { id name } } assets { id name public_url file_extension } } }`, { ids: [String(itemId)] }).catch(() => null);
  const updates = up?.items?.[0]?.updates || [];
  const first = [...updates].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))[0] || null;
  const assets = (up?.items?.[0]?.assets || []).filter(a => isImage(a)).slice(0, 8).map(a => ({ id: String(a.id), name: a.name, url: a.public_url }));
  const added = await swipeRefs(t.id);
  const upIds = [...new Set([...upspringIds(t.supporting, t.concept, first?.text_body), ...added.filter(r => r.upspring_id).map(r => r.upspring_id)])];
  const upspring = upIds.length ? await upspringRefs(upIds) : [];
  const linked = [];
  for (const u of briefImageLinks(t.supporting, t.concept, first?.text_body)) {
    const li = await linkedImage(u);
    linked.push({ url: u, ok: li.ok, error: li.error || null, host: (() => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } })() });
  }
  const mentioned = mentionedFiles(t.supporting, t.concept, first?.text_body).filter(n => !assets.some(a => String(a.name).toLowerCase() === n.toLowerCase()));
  const dest = await destination(t, { cfg, withMap: true });
  const evidence = { match: await archetypeMatch(dest, t).catch(() => null) };
  const { rows: runs } = await db.query('SELECT id, mode, kind, status, started_by, started_at, ended_at FROM swipe_runs WHERE monday_item_id = $1 ORDER BY started_at DESC LIMIT 10', [t.id]);
  return { ...t, brief: first ? { text: first.text_body, by: first.creator?.name || null, at: first.created_at } : null, references: assets, upspring, linked, added: added.filter(r => !r.upspring_id).map(({ bytes, ...r }) => r), missing_files: assets.length ? [] : mentioned, destination: dest, evidence, runs, mode: cfg.mode };
}

/** Monday writes file_extension with a dot (".jpg") — the name is the fallback. (pure) */
function isImage(a) {
  const ext = String(a?.file_extension || '').replace(/^\./, '').toLowerCase() || (String(a?.name || '').match(/\.([a-z0-9]{2,5})$/i)?.[1] || '').toLowerCase();
  return /^(png|jpe?g|webp|gif)$/.test(ext);
}

/** File names a brief mentions ("attached reference (aca46d3f-….jpg, Fem Plus)"). (pure) */
function mentionedFiles(...texts) {
  const out = [];
  for (const t of texts) for (const m of String(t || '').matchAll(/([\w.-]{3,80}\.(?:jpe?g|png|webp|gif|mp4|mov|pdf))/gi)) if (!out.includes(m[1])) out.push(m[1]);
  return out.slice(0, 5);
}

// Links in a brief that aren't images by nature (Figma, Monday, Frame.io, docs) — never fetched as references
const NOT_IMAGES = /(figma\.com|monday\.com|frame\.io|f\.io\/|docs\.google|drive\.google|dropbox\.com|upspring\.ai|notion\.so|youtube\.com|youtu\.be|vimeo\.com|particleformen\.com|scienceforyou|gentlemantoday|wearecolognes)/i;
/** https links a brief mentions that may be images (Facebook Ad Library images, fbcdn, direct .jpg/.png …). (pure) */
function briefImageLinks(...texts) {
  const out = [];
  for (const t of texts) for (const m of String(t || '').matchAll(/https:\/\/[^\s)"'<>]+/gi)) {
    const u = m[0].replace(/[.,;:]+$/, '');
    if (NOT_IMAGES.test(u) || out.includes(u)) continue;
    out.push(u);
  }
  return out.slice(0, 4);
}
/** Only public https hosts — never an internal address from ticket text. (pure) */
function safeUrl(u) {
  try {
    const x = new URL(u);
    if (x.protocol !== 'https:') return false;
    const h = x.hostname.toLowerCase();
    if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || /^\[|^\d+\.\d+\.\d+\.\d+$/.test(h)) return false;
    return true;
  } catch { return false; }
}
const linkCache = new Map();
/** Fetch a linked image (cached a day, ≤ 3.6 MB, images only, https public hosts only). → { url, ok, mimeType?, base64?, error? } */
async function linkedImage(url) {
  const hit = linkCache.get(url);
  if (hit && hit.at > Date.now() - 86400000) return hit.v;
  let v;
  if (!safeUrl(url)) v = { url, ok: false, error: 'not a public https link' };
  else {
    try {
      const r = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh) CP-Swipe/1.0', Accept: 'image/*' }, signal: AbortSignal.timeout(20000) });
      const type = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!r.ok) v = { url, ok: false, error: `the link answered ${r.status}` };
      else if (!/^image\/(jpeg|png|webp|gif)$/.test(type)) v = { url, ok: false, error: 'not an image' };
      else {
        const buf = Buffer.from(await r.arrayBuffer());
        v = buf.length > 3.6 * 1024 * 1024 ? { url, ok: false, error: 'over 3.6 MB' } : { url, ok: true, mimeType: type, base64: buf.toString('base64') };
      }
    } catch (e) { v = { url, ok: false, error: e.name === 'TimeoutError' ? 'timed out' : 'couldn’t be opened' }; }
  }
  linkCache.set(url, { at: Date.now(), v });
  if (linkCache.size > 300) linkCache.delete(linkCache.keys().next().value);
  return v;
}

/** References someone added in Swipe for this ticket (uploads, links). */
async function swipeRefs(itemId) {
  await ensure();
  const { rows } = await db.query('SELECT id, kind, name, mime, url, upspring_id, created_by, created_at FROM swipe_refs WHERE monday_item_id = $1 ORDER BY id', [String(itemId)]);
  return rows;
}

/** Upspring ad links in the brief ("Reference: https://app.upspring.ai/public/intelligence/ad/b583bacb13e6") → ids. (pure) */
function upspringIds(...texts) {
  const ids = [];
  for (const t of texts) for (const m of String(t || '').matchAll(/https?:\/\/[^\s)"'<>]*upspring\.ai\/[^\s)"'<>]*/gi)) {
    const id = require('../medium/upspring').upspringAdId(m[0].replace(/[.,;:]+$/, ''));
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids.slice(0, 4);
}

const upCache = new Map();
/** The Upspring ads a brief links to: advertiser, hook, a description, the image (a still for videos). Cached a day. */
async function upspringRefs(ids) {
  const up = require('../medium/upspring');
  const out = [];
  for (const id of ids) {
    const hit = upCache.get(id);
    if (hit && hit.at > Date.now() - 86400000) { out.push(hit.v); continue; }
    const link = `https://app.upspring.ai/public/intelligence/ad/${id}`;
    try {
      let a = await up.ad(id, 'full');
      if (!a?.media) a = { ...a, media: (await up.ad(id, 'media').catch(() => null))?.media };
      const m = a?.media || {};
      const v = { id, link, advertiser: a?.advertiser?.name || null, title: a?.one_line || a?.hook_text || null, hook: a?.hook_text || null, media_type: a?.media_type || null,
        image_url: m.image_url || m.thumbnail_url || null, thumbnail_url: m.thumbnail_url || m.image_url || null, width: m.width || null, height: m.height || null,
        about: up.adAsReference(a).slice(0, 1500) };
      upCache.set(id, { at: Date.now(), v });
      out.push(v);
    } catch (e) { out.push({ id, link, error: e.message }); }
  }
  return out;
}

async function download(url, name) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 3.6 * 1024 * 1024) return null;
    const type = (r.headers.get('content-type') || '').split(';')[0].trim();
    const mimeType = ['image/png', 'image/webp', 'image/gif', 'image/jpeg'].includes(type) ? type : /\.png(\?|$)/i.test(url) ? 'image/png' : /\.webp(\?|$)/i.test(url) ? 'image/webp' : 'image/jpeg';
    return { name, mimeType, base64: buf.toString('base64') };
  } catch { return null; }
}

/**
 * The ticket's reference images as base64 for Claude / Higgsfield: files attached on Monday first (fresh public URLs —
 * they expire after about an hour), then Upspring ads the brief links to. Files over ~3.6 MB are skipped.
 * ticket: { references, upspring } (or a bare list of Monday assets). → [{ name, mimeType, base64, from, about? }]
 */
async function referenceImages(ticket = {}, { max = 3 } = {}) {
  const mondayRefs = Array.isArray(ticket) ? ticket : (ticket.references || []);
  const out = [];
  const ids = mondayRefs.map(r => r.id).filter(Boolean).slice(0, max);
  if (ids.length) {
    const fresh = await monday.assetsByIds(ids).catch(() => []);
    for (const a of fresh.filter(isImage)) {
      if (out.length >= max) break;
      const img = await download(a.public_url, a.name);
      if (img) out.push({ ...img, from: 'monday' });
    }
  }
  for (const r of (Array.isArray(ticket) ? [] : ticket.added || [])) {
    if (out.length >= max) break;
    if (r.kind === 'upload') {
      const { rows: [b] } = await db.query('SELECT bytes, mime FROM swipe_refs WHERE id = $1', [r.id]);
      if (b?.bytes && b.bytes.length <= 3.6 * 1024 * 1024) out.push({ name: r.name || 'reference', mimeType: b.mime || 'image/jpeg', base64: Buffer.from(b.bytes).toString('base64'), from: 'swipe' });
    } else if (r.kind === 'url' && r.url) {
      const img = await download(r.url, r.name || 'reference');
      if (img) out.push({ ...img, from: 'swipe' });
    }
  }
  for (const l of (Array.isArray(ticket) ? [] : (ticket.linked || []).filter(x => x.ok))) {
    if (out.length >= max) break;
    const li = await linkedImage(l.url);
    if (li.ok) out.push({ name: l.host || 'linked image', mimeType: li.mimeType, base64: li.base64, from: 'link' });
  }
  for (const u of (Array.isArray(ticket) ? [] : ticket.upspring || [])) {
    if (out.length >= max || !u.image_url) continue;
    const img = await download(u.image_url, `Upspring · ${u.advertiser || u.id}`);
    if (img) out.push({ ...img, from: 'upspring', about: u.about });
  }
  return out;
}

/** The 2026 archetype the ticket reads as, with a real past section of that kind (same page first). */
async function archetypeMatch(dest, t) {
  const { classify, ARCHETYPES } = require('./library');
  const key = classify(dest?.parts?.concept || t.name) || classify(`${t.name} ${t.concept} ${t.supporting}`);
  if (!key) return null;
  const arch = ARCHETYPES.find(a => a.key === key);
  const model = await structure.latest({ withNodes: true });
  const pick = [];
  for (const f of model.files) for (const p of f.pages) for (const n of p.nodes || []) {
    if (n.type !== 'SECTION') continue;
    const parsed = G.parseSection(n.name);
    if (parsed.ok && classify(parsed.concept) === key) pick.push({ file_key: f.file_key, page: p.label, page_id: p.page_id, id: n.id, name: G.unescape(n.name), same: p.page_id === dest?.route?.page_id });
  }
  pick.sort((a, b) => (b.same - a.same) || (G.idKey(b.id) - G.idKey(a.id)));
  return { key, name: arch.name, example: pick[0] || null, seen: pick.length };
}

/** An admin picks another page or drags the slot on the mini-map → stored as a correction the learner reads. */
async function setOverride(itemId, { file_key, page_id, slot = null }, user) {
  await ensure();
  const before = await override(itemId);
  await db.query(`INSERT INTO swipe_corrections (monday_item_id, kind, before, after, source, by_user) VALUES ($1, $2, $3, $4, 'admin', $5)`,
    [String(itemId), slot ? 'move' : 'page', JSON.stringify(before?.after || null), JSON.stringify({ file_key, page_id, slot }), user?.name || user?.email || null]);
}
async function clearOverride(itemId) {
  await db.query(`DELETE FROM swipe_corrections WHERE monday_item_id = $1 AND source = 'admin'`, [String(itemId)]);
}

module.exports = { WANT, columns, shape, queue, itemIdFrom, isImage, upspringIds, upspringRefs, mentionedFiles, swipeRefs, briefImageLinks, safeUrl, linkedImage, referenceImages, ticket, destination, sectionParts, setOverride, clearOverride, tables, hasLabel };
