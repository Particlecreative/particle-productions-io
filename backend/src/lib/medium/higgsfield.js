/**
 * MEDIUM × Higgsfield Ads Studio — story-film briefs (Tomer, 15 Nov 2026).
 *
 * "Higgsfield studio briefs: 40–60s realistic drama videos connected to our products, like a story. Update every day on
 *  what changes there; it creates briefs that say the editors should make it in Higgsfield Ads Studio. Realistic or
 *  cartoon — preferably realistic — with the product in it. Options for longer, up to 2 minutes."
 *
 * Every day (the worker's clock): read the Ads Studio catalog — story styles, story cards, Particle's products — over
 * CP's Higgsfield connection (reading is free: nothing is generated), note what changed since the last read, and queue
 * the day's drama briefs (new story cards first, mostly realistic styles, the top products by spend).
 * The brief itself is written by the normal Medium writer (house style, score, Captain) with the drama instructions
 * and the chosen card's recipe — and tells the editor, step by step, how to make the film in Ads Studio.
 */
const db = require('../../db');
const { enqueue } = require('../captain/queue');
const { getConfig, PRODUCTS } = require('./config');
const week = require('./week');

// Live-action looks first; the rest are stylized (cartoon, clay, doll…). Singing ads aren't a drama.
const REALISTIC = /^(micro drama|cinematic story)$/i;
const NOT_A_DRAMA = /singing/i;
const LENGTHS = [40, 60, 90, 120];   // seconds — up to 60 by default, longer when asked (Tomer: "until 2m")
const CLIP_S = 15;                    // Ads Studio clips run ~15 s; a film is built from several

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
// The studio's brands (Captain Caption's registry: name, site, what it is, its products) — a film can be for any of them
const STUDIO_BRANDS = () => require('../captain/config').DEFAULTS.brands;

/** An Ads Studio brand → the studio's brand name ("Particle for Men" → "Particle") (pure — tested). */
function studioBrand(name, website = '') {
  const n = fold(name), host = fold(website).replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  const b = STUDIO_BRANDS().find(x => (x.match || []).some(t => n.includes(fold(t))) || (x.site && host && host === fold(x.site)));
  return b ? b.name : (String(name || '').trim() || 'Particle');
}

/** Ads Studio product name → Medium's product name ("Particle Hair Thickening Shampoo" → "Thickening Shampoo") (pure — tested). */
function mediumProduct(name) {
  const n = fold(name);
  const hits = PRODUCTS.filter(p => n.includes(fold(p))).sort((a, b) => b.length - a.length);
  return hits[0] || String(name || '').replace(/^particle\s+/i, '').trim();
}

/** The catalog as Medium keeps it (pure — tested). raw = ads_studio_story_presets; products = ads_studio_list_products. */
function shapeCatalog(raw, { brand = null, products = [], brands = [] } = {}) {
  const styles = (raw?.styles || []).filter(s => s?.id && !s.command && !NOT_A_DRAMA.test(s.title || ''))
    .map(s => ({ id: s.id, title: s.title, subtitle: s.subtitle || '', cover: s.cover || null, realistic: REALISTIC.test(s.title || '') }));
  const byId = new Map(styles.map(s => [s.id, s]));
  const cards = (raw?.cards || []).filter(c => c?.id && byId.has(c.style_id)).map(c => ({
    id: c.id, title: c.title, subtitle: c.subtitle || '', style_id: c.style_id, style: byId.get(c.style_id).title,
    realistic: byId.get(c.style_id).realistic, seconds: c.settings?.duration_seconds || null,
    poster: c.preview?.poster_url || null, video: c.preview?.video_url || null,
  }));
  return {
    styles, cards,
    brand: brand ? { id: brand.brand_id || brand.id, name: brand.name } : null,
    brands: (brands || []).map(b => ({ id: b.brand_id || b.id, name: b.name, brand: studioBrand(b.name, b.website) })),
    products: (products || []).map(p => ({ id: p.product_id || p.id, name: p.name, product: mediumProduct(p.name), price: p.price || null, images: p.images_count ?? null, ready: p.texts_ready !== false,
      brand: p.brand_name ? studioBrand(p.brand_name, p.brand_site) : 'Particle' })),
  };
}

/** What changed between two reads (pure — tested). */
function diffCatalog(prev, next) {
  if (!prev?.cards) return { first: true, added_cards: [], removed_cards: [], added_styles: [], removed_styles: [], added_products: [], removed_products: [] };
  const ids = (list) => new Set((list || []).map(x => x.id));
  const pick = (list, other) => (list || []).filter(x => !other.has(x.id)).map(x => ({ id: x.id, title: x.title || x.name, ...(x.style ? { style: x.style } : {}) }));
  return {
    first: false,
    added_cards: pick(next.cards, ids(prev.cards)), removed_cards: pick(prev.cards, ids(next.cards)),
    added_styles: pick(next.styles, ids(prev.styles)), removed_styles: pick(prev.styles, ids(next.styles)),
    added_products: pick(next.products, ids(prev.products)), removed_products: pick(prev.products, ids(next.products)),
  };
}
const hasChanges = (d) => ['added_cards', 'removed_cards', 'added_styles', 'removed_styles', 'added_products', 'removed_products'].some(k => d?.[k]?.length);

/** How many ~15 s clips a film of this length is built from (pure). */
const clipsFor = (seconds) => Math.max(2, Math.round((Number(seconds) || 60) / CLIP_S));
/** A length Medium offers: 40 / 60 / 90 / 120 (pure). */
const lengthOf = (s) => LENGTHS.reduce((best, x) => (Math.abs(x - Number(s || 60)) < Math.abs(best - Number(s || 60)) ? x : best), 60);

/**
 * The day's briefs (pure — tested). Mostly realistic (realistic_share), new story cards first, then the ones used least;
 * products by last-30-day spend (else the Ads Studio list), spread so no product repeats before the others had a turn.
 * used: { card_id → times in the last 60 days }, productsUsed: { product → times in the last 14 days }.
 */
function pickDaily({ catalog, n = 1, realisticShare = 0.8, added = [], used = {}, productsUsed = {}, topProducts = [], dayIndex = 0, length = 60 }) {
  const cards = catalog?.cards || [];
  const products = (catalog?.products || []).filter(p => p.ready);
  if (!cards.length || !products.length || n < 1) return [];
  const order = (topProducts.length ? topProducts : products.map(p => p.product))
    .map(name => products.find(p => fold(p.product) === fold(name)))
    .filter(Boolean);
  for (const p of products) if (!order.includes(p)) order.push(p);
  const out = [];
  const usedNow = { ...used }, prodNow = { ...productsUsed };
  for (let i = 0; i < n; i++) {
    // realistic_share 1 → all realistic, 0 → all stylized, in between every 1-in-k is stylized (0.8 → every 5th)
    const k = Math.max(2, Math.round(1 / Math.max(0.01, 1 - realisticShare)));
    const stylized = realisticShare <= 0 ? true : realisticShare >= 1 ? false : (dayIndex * n + i + 1) % k === 0;
    const pool = cards.filter(c => c.realistic === !stylized);
    const fresh = pool.filter(c => added.includes(c.id) && !usedNow[c.id]);
    const card = (fresh.length ? fresh : [...pool].sort((a, b) => (usedNow[a.id] || 0) - (usedNow[b.id] || 0) || a.title.localeCompare(b.title)))[0]
      || cards[0];
    const product = [...order].sort((a, b) => (prodNow[a.product] || 0) - (prodNow[b.product] || 0))[0]
      || order[0];
    usedNow[card.id] = (usedNow[card.id] || 0) + 1;
    prodNow[product.product] = (prodNow[product.product] || 0) + 1;
    out.push({ card, product, length, fresh: !!fresh.length });
  }
  return out;
}

const SKIP_PRODUCT = /package protection|shipping protection|\bpreview\b|gift ?card|subscription|\bsamples?\b|\btest(ing|in)?\b/i;   // not "Testosterone"
const titleCase = (s) => (s === s.toUpperCase() ? s.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()) : s);
const STOP = new Set(['and', 'the', 'for', 'men', 'particle', 'by', 'of', 'x']);
const tokens = (s) => fold(s).replace(/&/g, ' and ').split(/[^a-z0-9]+/).filter(t => t && !STOP.has(t)).map(t => t.slice(0, 5));
/** Same product, loosely ("Testosterone and Hormone" ≈ "Testosterone & Hormonal Support") (pure). */
function sameProduct(a, b) {
  const x = tokens(a), y = tokens(b);
  if (!x.length || !y.length) return false;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.filter(t => long.includes(t)).length / short.length >= 0.75;
}

/**
 * Every brand a film can be for, with its products (pure — tested). Ads Studio's products first (ready to use);
 * then the brand's other products — Particle's from Medium's list, the others from their websites (Captain's read)
 * and Captain's registry — marked ads_studio: false: the brief then tells the editor how to add them in Ads Studio.
 * sites: { brand → [{ name, url }] } (brand_site_pages).
 */
function brandOptions({ catalog = null, sites = {} } = {}) {
  return STUDIO_BRANDS().map(b => {
    const site = (sites[b.name] || []).filter(s => s?.name && !SKIP_PRODUCT.test(s.name));
    const exactUrl = (name) => site.find(s => fold(String(s.name).replace(/^particle\s+/i, '')) === fold(name))?.url || null;
    const looseUrl = (name) => exactUrl(name) || site.find(s => sameProduct(s.name, name))?.url || null;
    const list = (catalog?.products || []).filter(p => (p.brand || 'Particle') === b.name)
      .map(p => ({ key: `hf:${p.id}`, id: p.id, name: p.name, product: p.product, ready: p.ready !== false, ads_studio: true, url: exactUrl(p.product) }));
    const more = b.name === 'Particle' ? PRODUCTS : [...(b.products || []), ...site.map(s => titleCase(String(s.name).trim()))];
    for (const name of more) {
      const taken = b.name === 'Particle' ? list.some(x => fold(x.product) === fold(name)) : list.some(x => sameProduct(x.product, name));
      if (!taken) list.push({ key: `p:${name}`, id: null, name, product: name, ready: true, ads_studio: false, url: b.name === 'Particle' ? exactUrl(name) : looseUrl(name) });
    }
    return { name: b.name, about: b.about, site: b.site || null, ads_studio: (catalog?.brands || []).some(x => x.brand === b.name) || (b.name === 'Particle' && !!catalog?.brand), products: list };
  });
}

// ── Higgsfield (over CP's connection — Settings → Integrations → Higgsfield) ──
const HF = () => require('../higgsfield');

async function readCatalog() {
  const hf = HF();
  if (!(await hf.isConnected())) throw Object.assign(new Error('Higgsfield isn’t connected — Settings → Integrations → Higgsfield'), { code: 'HF_NOT_CONNECTED' });
  const session = await hf.openSession();
  const raw = await hf.callTool(session, 'ads_studio_story_presets', {});
  const brands = (await hf.callTool(session, 'ads_studio_list_brands', {}).catch(() => ({})))?.brands || [];
  const brand = brands.find(b => /particle/i.test(b.name || '')) || null;
  // every brand set up in Ads Studio, with its products (today only Particle for Men; others appear when the team adds them)
  const products = [];
  for (const b of brands.slice(0, 10)) {
    const list = (await hf.callTool(session, 'ads_studio_list_products', { brand_id: b.brand_id }).catch(() => ({})))?.products || [];
    for (const p of list) products.push({ ...p, brand_name: b.name, brand_site: b.website || '' });
  }
  return shapeCatalog(raw, { brand, products, brands });
}

/** The card's recipe (film prompt, screenplay, style) with our product — free, starts nothing. Trimmed for the writer. */
async function recipe(cardId, productId = null) {
  const hf = HF();
  const session = await hf.openSession();
  const r = await hf.callTool(session, 'ads_studio_story_recipe', { preset_id: cardId, ...(productId ? { product_id: productId } : {}) });
  const text = typeof r === 'string' ? r : r?.text || JSON.stringify(r);
  return text.replace(/https?:\/\/\S+/g, '').slice(0, 7000);
}

// ── state (settings.medium_config.higgsfield_state — written by the worker, not from the UI) ──
async function loadState() {
  const { rows } = await db.query(`SELECT medium_config->'higgsfield_state' AS s FROM settings WHERE brand_id = 'particle'`);
  return rows[0]?.s || {};
}
async function saveState(s) {
  await db.query(`UPDATE settings SET medium_config = jsonb_set(COALESCE(medium_config, '{}'::jsonb), '{higgsfield_state}', $1::jsonb, true) WHERE brand_id = 'particle'`, [JSON.stringify(s)]);
}

/** Read the catalog now and remember what changed (keeps the last 30 changes). */
async function refresh() {
  const prev = await loadState();
  try {
    const catalog = await readCatalog();
    const d = diffCatalog(prev.catalog, catalog);
    const changes = hasChanges(d) ? [{ at: new Date().toISOString(), ...d }, ...(prev.changes || [])].slice(0, 30) : (prev.changes || []);
    const next = { ...prev, catalog, read_at: new Date().toISOString(), error: null, changes };
    await saveState(next);
    return { cards: catalog.cards.length, styles: catalog.styles.length, products: catalog.products.length, changed: hasChanges(d), first: d.first, diff: d };
  } catch (e) {
    await saveState({ ...prev, error: e.message, tried_at: new Date().toISOString() });
    throw e;
  }
}

/**
 * Queue drama briefs. items: [{ card, product, length }] — product.brand (default Particle), product.ads_studio
 * (false → the brief starts with setting it up in Ads Studio), product.url (its page, for that).
 */
async function queue(items, { author = 'Medium', source = 'manual', note = null, batch = null } = {}) {
  const ids = [];
  const batchId = batch || (items.length > 1 ? `hf_${Date.now()}` : null);
  for (const [i, it] of items.entries()) {
    const len = lengthOf(it.length);
    const brand = it.product.brand || 'Particle';
    const reg = STUDIO_BRANDS().find(b => b.name === brand) || {};
    const request = {
      lane: 'Particle', format: 'video', move: 'HIGGSFIELD_DRAMA', product: it.product.product, brand, author, note, batch_id: batchId, autopilot: source === 'daily',
      source: `Higgsfield Ads Studio · ${it.card.style} · “${it.card.title}”${it.fresh ? ' (new in Ads Studio)' : ''}${brand !== 'Particle' ? ` · ${brand}` : ''}`,
      higgsfield: { card_id: it.card.id, card_title: it.card.title, card_subtitle: it.card.subtitle, card_seconds: it.card.seconds || null, style: it.card.style, realistic: it.card.realistic,
        product_id: it.product.ads_studio === false ? null : it.product.id, product_name: it.product.name, length: len, clips: clipsFor(len),
        brand, ads_studio: it.product.ads_studio !== false, brand_in_ads_studio: !!it.brand_in_ads_studio || brand === 'Particle', product_url: it.product.url || null, brand_site: reg.site || null,
        ...(items.length > 1 ? { variant: { n: i + 1, of: items.length } } : {}) },
    };
    let id;
    if (source === 'daily') id = await week.addAutomatic({ author, lane: 'Particle', product: it.product.product, format: 'video', move: 'HIGGSFIELD_DRAMA', request });
    else id = (await db.query(`INSERT INTO medium_briefs (status, source, author, lane, product, format, move, request) VALUES ('QUEUED', 'generator', $1, 'Particle', $2, 'video', 'HIGGSFIELD_DRAMA', $3) RETURNING id`, [author, it.product.product, JSON.stringify(request)])).rows[0].id;
    if (!id) break;   // the week is full
    ids.push(id);
    await enqueue('medium_generate', { brief_id: id }, { dedupeKey: `medium_generate:${id}`, priority: 6, maxAttempts: 1 });
  }
  return { queued: ids.length, ids };
}

async function usage() {
  const [cards, prods] = await Promise.all([
    db.query(`SELECT request->'higgsfield'->>'card_id' AS k, COUNT(*)::int AS n FROM medium_briefs WHERE move = 'HIGGSFIELD_DRAMA' AND created_at > NOW() - INTERVAL '60 days' AND status NOT IN ('ERROR') GROUP BY 1`),
    db.query(`SELECT product AS k, COUNT(*)::int AS n FROM medium_briefs WHERE move = 'HIGGSFIELD_DRAMA' AND created_at > NOW() - INTERVAL '14 days' AND status NOT IN ('ERROR') GROUP BY 1`),
  ]);
  return { used: Object.fromEntries(cards.rows.map(r => [r.k, r.n])), productsUsed: Object.fromEntries(prods.rows.map(r => [r.k, r.n])) };
}

/** The day's run: read the catalog, then queue a film when one is due this week (2 a week → Sunday and Wednesday). */
async function daily({ now = new Date() } = {}) {
  const cfg = await getConfig();
  const h = cfg.higgsfield || {};
  const out = { refreshed: await refresh().catch(e => ({ error: e.message })) };
  if (!h.enabled || out.refreshed.error) return out;
  const done = await week.written();
  const due = Math.min(week.filmsDue(week.quota(cfg).films, require('./autopilot').jerusalemNow(now).weekday) - done.films, week.WEEK_MAX - done.total);
  if (due < 1) { out.queued = { queued: 0, reason: 'this week’s films are written' }; return out; }
  const st = await loadState();
  const added = (st.changes || []).filter(c => Date.now() - new Date(c.at).getTime() < 7 * 86400000).flatMap(c => (c.added_cards || []).map(x => x.id));
  const top = await require('./ranks').monthProducts().then(list => (list || []).map(p => p.product)).catch(() => []);
  const dayIndex = Math.floor(now.getTime() / 86400000);
  // the daily films are Particle's (its Ads Studio products, top sellers first)
  const particle = st.catalog ? { ...st.catalog, products: (st.catalog.products || []).filter(p => (p.brand || 'Particle') === 'Particle') } : null;
  const items = pickDaily({ catalog: particle, n: due, realisticShare: Number(h.realistic_share ?? 0.8), added, ...(await usage()), topProducts: top, dayIndex, length: lengthOf(h.length || 60) });
  out.queued = items.length ? await queue(items, { author: 'Medium (daily Higgsfield brief)', source: 'daily' }) : { queued: 0, reason: 'no catalog or products' };
  return out;
}

/** The brands' product pages Captain read from their websites: { brand → [{ name, url }] }. */
async function sitesProducts() {
  const { rows } = await db.query(`SELECT brand, data->>'name' AS name, url FROM brand_site_pages WHERE kind = 'product' ORDER BY (data->>'reviews')::int DESC NULLS LAST, data->>'name'`).catch(() => ({ rows: [] }));
  const out = {};
  for (const r of rows) {
    const list = (out[r.brand] = out[r.brand] || []);
    if (r.name && !list.some(x => fold(x.name) === fold(r.name))) list.push({ name: r.name, url: r.url || null });
  }
  return out;
}

/** For the screen: the catalog, the brands and their products, what changed, and the switch. */
async function overview() {
  const [cfg, st, connected, sites] = await Promise.all([getConfig(), loadState(), HF().isConnected().catch(() => false), sitesProducts()]);
  return { connected, settings: cfg.higgsfield || {}, lengths: LENGTHS, catalog: st.catalog || null, brands: brandOptions({ catalog: st.catalog, sites }),
    read_at: st.read_at || null, error: st.error || null, changes: (st.changes || []).slice(0, 10) };
}

module.exports = { readCatalog, recipe, refresh, queue, daily, overview, pickDaily, shapeCatalog, diffCatalog, hasChanges, mediumProduct, clipsFor, lengthOf, brandOptions, studioBrand, sameProduct, LENGTHS, REALISTIC };
