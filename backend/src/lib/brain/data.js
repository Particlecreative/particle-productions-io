/**
 * What Particle Brain may read from CP (15 Dec 2026), one function per tool — the REST routes (/api/brain/v1/…) and the
 * MCP server (/api/brain/mcp) both call TOOLS[name].run(brandId, args, { keyId }) — file links are signed for that key.
 *   productions   id, name, product, type, stage, producer, dates, links, scripts, its TV files — never money
 *                 (budgets, payments, suppliers, contracts, invoices), never notes
 *   commercials   the TV Library: each commercial with its files (Dropbox / Drive / Box links), markets, codes, on air
 *   brand kit     palette, typefaces, logo rules, taglines, brand book, per-product fonts / colours / links, copy rules,
 *                 and every indexed brand file (logos, fonts, packshots…) with view / download links that never expire
 *                 and always open the current file (lib/brain/links.js)
 *   product images  per product: the real-photo cut-out (transparent PNG) and the product sheet, plus brand-kit pictures
 * Sources load once a minute per brand (in memory); the brand files' index is the brand kit's own (refreshed daily).
 */
const db = require('../../db');
const { productIndex, parseQuery, hasWords, norm } = require('./match');
const L = require('./links');

const TTL_MS = 60 * 1000;
const day = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);
const mb = (bytes) => (Number(bytes) ? Math.round(Number(bytes) / 1048576 * 10) / 10 : null);
const clampInt = (v, def, max) => Math.min(max, Math.max(1, Number.parseInt(v, 10) || def));
const str = (v, n = 200) => (v == null ? '' : String(v).trim().slice(0, n));
const bool = (v) => (v === true || v === 'true' || v === '1' || v === 1 ? true : v === false || v === 'false' || v === '0' || v === 0 ? false : null);
const MONEY_WORDS = /contract|invoice|budget|payment|finance|receipt|quote|bank|salary|fee|cost/i;

// ── Loading (once a minute per brand) ──────────────────────────────────────────────────────────────────────────────
const cache = new Map();   // `${what}:${brandId}` → { at, value: Promise }
function cached(key, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const value = fn().catch((e) => { cache.delete(key); throw e; });
  cache.set(key, { at: Date.now(), value });
  return value;
}

const loadProductions = (brandId) => cached(`prod:${brandId}`, async () => {
  const { rows } = await db.query(`SELECT id, project_name, product_type, producer, stage, production_type, production_category,
      production_year, planned_start, planned_end, shoot_dates, delivery_date, air_date, parent_id, created_at
    FROM productions WHERE brand_id = $1 ORDER BY COALESCE(planned_start, created_at::date) DESC, id DESC`, [brandId]);
  const ids = rows.map(r => r.id);
  const [links, scripts, tracker] = ids.length ? await Promise.all([
    db.query('SELECT production_id, category, title, url FROM links WHERE production_id = ANY($1) ORDER BY "order" NULLS LAST, created_at', [ids]),
    db.query('SELECT id, title, status, updated_at, production_id FROM scripts WHERE production_id = ANY($1) ORDER BY updated_at DESC', [ids]).catch(() => ({ rows: [] })),
    db.query('SELECT production_id, deadline, deadline_label, links FROM production_tracker WHERE production_id = ANY($1)', [ids]).catch(() => ({ rows: [] })),
  ]) : [{ rows: [] }, { rows: [] }, { rows: [] }];
  const by = (list) => { const m = new Map(); for (const r of list) { if (!m.has(r.production_id)) m.set(r.production_id, []); m.get(r.production_id).push(r); } return m; };
  const L1 = by(links.rows); const S1 = by(scripts.rows); const T1 = new Map(tracker.rows.map(r => [r.production_id, r]));
  return rows.map(r => ({ ...r, _links: L1.get(r.id) || [], _scripts: S1.get(r.id) || [], _tracker: T1.get(r.id) || null }));
});

const loadLibrary = (brandId) => cached(`lib:${brandId}`, async () => {
  const { rows } = await db.query(`SELECT li.id, li.production_id, p.project_name, li.category, li.title, li.product, li.url, li.file_name, li.ext,
      li.file_kind, li.size_bytes, li.file_modified, li.specs, li.market, li.on_air, li.code, li.vanity, li.landing_url, li.created_at
    FROM library_items li LEFT JOIN productions p ON p.id = li.production_id
    WHERE li.brand_id = $1 ORDER BY COALESCE(li.file_modified, li.created_at) DESC`, [brandId]);
  return rows;
});

const loadBrand = (brandId) => cached(`brand:${brandId}`, async () => {
  const kit = await require('../studio/brandKit').get(brandId);
  let assets = { files: [], sources: [] };
  try { assets = await require('../studio/brandAssets').assets(brandId, kit.kit.sources || [], kit.products || []); } catch (e) { console.warn('[brain] brand files', e.message); }
  return { kit, assets };
});

const loadSwipe = () => cached('swipe', async () => {
  const { rows } = await db.query(`SELECT key, label, sheet_jpeg IS NOT NULL AS has_sheet, cutout_id, cutout_meta->>'status' AS cutout_status,
      cutout_meta->>'from' AS cutout_from, updated_at FROM swipe_products ORDER BY label`).catch(() => ({ rows: [] }));
  return rows;
});

/** Every product name the sources use → the matcher. */
async function products(brandId) {
  const [prods, lib, brand, swipe] = await Promise.all([loadProductions(brandId), loadLibrary(brandId), loadBrand(brandId).catch(() => null), brandId === 'particle' ? loadSwipe() : []]);
  const names = [
    ...prods.flatMap(p => p.product_type || []), ...lib.map(i => i.product),
    ...(brand?.kit?.products || []).map(p => p.name), ...Object.keys(brand?.kit?.kit?.products || {}), ...swipe.map(s => s.label),
  ];
  return productIndex(names);
}

// ── Shaping ─────────────────────────────────────────────────────────────────────────────────────────────────────────
function linkOut(l) {
  const url = str(l.url, 600);
  if (!/^https:\/\//i.test(url) || MONEY_WORDS.test(`${l.category} ${l.title}`)) return null;
  return { category: l.category || null, title: l.title || null, url };
}

function productionOut(p, { full = false, commercials = [] } = {}) {
  const trackerLinks = Array.isArray(p._tracker?.links) ? p._tracker.links.map(x => linkOut({ category: x?.category || 'Tracker', title: x?.title || x?.label, url: x?.url })).filter(Boolean) : [];
  const out = {
    id: p.id, name: p.project_name, product: (p.product_type || []).filter(x => x && x !== 'Other'), type: p.production_type || null,
    category: p.production_category || null, stage: p.stage || null, year: p.production_year || null, producer: p.producer || null,
    dates: {
      planned_start: day(p.planned_start), planned_end: day(p.planned_end), shoot: (p.shoot_dates || []).map(day).filter(Boolean),
      delivery: day(p.delivery_date), on_air: day(p.air_date), deadline: day(p._tracker?.deadline),
    },
    parent_id: p.parent_id || null,
    links: [...p._links.map(linkOut).filter(Boolean), ...trackerLinks],
    scripts: p._scripts.length,
    commercials: commercials.length,
    cp_url: L.cpUrl(`/production/${encodeURIComponent(p.id)}`),
  };
  if (full) {
    out.scripts = p._scripts.map(s => ({ title: s.title, status: s.status || null, updated: day(s.updated_at), cp_url: L.cpUrl(`/production/${encodeURIComponent(p.id)}?tab=Scripts&script_id=${s.id}`) }));
    out.commercials = commercials;
  }
  return out;
}

/** Library rows → commercials (one per sheet row / spot; its files per market and version). Pure. */
function groupCommercials(rows) {
  const groups = new Map();
  for (const r of rows) {
    const g = r.specs?.group || r.id;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(r);
  }
  const out = [];
  for (const files of groups.values()) {
    const first = files[0];
    const markets = [...new Set(files.map(f => f.market).filter(Boolean))];
    const codes = [...new Set(files.map(f => f.code).filter(Boolean))];
    out.push({
      title: first.title, product: first.product || null,
      duration_s: first.specs?.duration || null, version: first.specs?.version || null,
      production: first.production_id ? { id: first.production_id, name: first.project_name || null } : null,
      on_air: files.some(f => f.on_air), markets, codes,
      newest: day(files.map(f => f.file_modified || f.created_at).filter(Boolean).map(d => (d instanceof Date ? d.toISOString() : String(d))).sort().pop()),
      files: files.map(f => ({
        name: f.file_name || f.title, market: f.market || null, code: f.code || null, on_air: !!f.on_air,
        kind: f.file_kind || null, ext: f.ext || null, size_mb: mb(f.size_bytes), modified: day(f.file_modified),
        url: f.url || null, vanity: f.vanity || null, landing_url: f.landing_url || null,
      })),
    });
  }
  return out.sort((a, b) => String(b.newest || '').localeCompare(String(a.newest || '')));
}

const commercialText = (c) => [c.title, c.product, c.production?.name, c.production?.id, ...c.markets, ...c.codes, ...c.files.map(f => f.name)].join(' ');

/** Brand-kit index files → what Brain gets (with links). `link`: from links.brandFileLinker. Pure apart from `link`. */
function brandFileOut(f, src, link) {
  const out = {
    name: f.name, product: f.product || null, folder: f.group || null, section: src?.section || null, source: src?.title || null,
    kind: f.kind, ext: f.ext || null, size_mb: mb(f.size), modified: day(f.modified), ready: !!f.ready,
  };
  if (f.tags?.length) out.tags = f.tags;
  if (f.font) out.font = f.font;
  const l = link(f.id);
  out.view_url = l.view;
  out.download_url = l.download;
  if (['image', 'vector', 'pdf', 'video'].includes(f.kind)) out.thumb_url = l.thumb;
  return out;
}
const fileText = (f) => `${f.path} ${f.product || ''} ${(f.tags || []).join(' ')} ${f.font?.family || ''} ${f.font?.style || ''}`;
const isLogo = (f) => /logo/i.test(f.path);
const PICTURE_KINDS = ['image', 'vector', 'pdf'];
const isOld = (f) => (f.tags || []).includes('Old');
/** Newest first, old versions last, ready files before working files. */
const fileOrder = (a, b) => (isOld(a) - isOld(b)) || (Number(b.ready) - Number(a.ready)) || String(b.modified || '').localeCompare(String(a.modified || ''));

// ── The tools ───────────────────────────────────────────────────────────────────────────────────────────────────────
async function listProducts(brandId) {
  const idx = await products(brandId);
  const [prods, lib, swipe] = await Promise.all([loadProductions(brandId), loadLibrary(brandId), brandId === 'particle' ? loadSwipe() : []]);
  return {
    products: idx.list().map(p => {
      const k = norm(p.name);
      return {
        ...p,
        productions: prods.filter(x => idx.matches(x.product_type || [], k)).length,
        tv_files: lib.filter(x => idx.matches(x.product, k)).length,
        product_images: swipe.filter(x => idx.matches(x.label, k, { loose: true })).length,
      };
    }),
  };
}

async function listProductions(brandId, a = {}) {
  const idx = await products(brandId);
  const want = a.product ? idx.keyOf(a.product) : null;
  if (a.product && !want) return { productions: [], total: 0, note: `No product called "${str(a.product, 60)}". Call list_products for the names.` };
  const ws = parseQuery(str(a.query), idx).words;
  const stage = norm(a.stage);
  const year = Number(a.year) || null;
  const rows = (await loadProductions(brandId)).filter(p =>
    (!want || idx.matches(p.product_type || [], want))
    && (!stage || norm(p.stage) === stage || (stage === 'active' && !['completed', 'paused'].includes(norm(p.stage))))
    && (!year || p.production_year === year || String(day(p.planned_start) || '').startsWith(String(year)))
    && hasWords(`${p.id} ${p.project_name} ${(p.product_type || []).join(' ')} ${p.production_type} ${p.producer} ${p.stage}`, ws));
  const limit = clampInt(a.limit, 25, 100);
  const lib = await loadLibrary(brandId);
  const tvCount = new Map();
  for (const c of groupCommercials(lib)) if (c.production) tvCount.set(c.production.id, (tvCount.get(c.production.id) || 0) + 1);
  return { total: rows.length, productions: rows.slice(0, limit).map(p => ({ ...productionOut(p), commercials: tvCount.get(p.id) || 0 })) };
}

async function getProduction(brandId, a = {}) {
  const id = str(a.id, 40);
  const all = await loadProductions(brandId);
  let p = all.find(x => x.id.toLowerCase() === id.toLowerCase());
  if (!p && id) {
    const ws = parseQuery(id, await products(brandId)).words;
    const hits = all.filter(x => hasWords(`${x.id} ${x.project_name}`, ws));
    if (hits.length === 1) [p] = hits;
    else if (hits.length > 1) return { found: false, matches: hits.slice(0, 10).map(x => ({ id: x.id, name: x.project_name, stage: x.stage })), note: 'Several productions match — call again with one id.' };
  }
  if (!p) return { found: false, note: `No production "${id}".` };
  const commercials = groupCommercials((await loadLibrary(brandId)).filter(r => r.production_id === p.id));
  return { found: true, production: productionOut(p, { full: true, commercials }) };
}

async function listCommercials(brandId, a = {}) {
  const idx = await products(brandId);
  const want = a.product ? idx.keyOf(a.product) : null;
  if (a.product && !want) return { commercials: [], total: 0, note: `No product called "${str(a.product, 60)}". Call list_products for the names.` };
  const ws = parseQuery(str(a.query), idx).words;
  const market = str(a.market, 20).toUpperCase();
  const onAir = bool(a.on_air);
  const year = Number(a.year) || null;
  const rows = (await loadLibrary(brandId)).filter(r => !want || idx.matches(r.product, want));
  let list = groupCommercials(rows).filter(c =>
    (!market || c.markets.includes(market))
    && (onAir === null || c.on_air === onAir)
    && (!year || String(c.newest || '').startsWith(String(year)))
    && hasWords(commercialText(c), ws));
  if (market) list = list.map(c => ({ ...c, files: c.files.filter(f => !f.market || f.market === market) }));
  const limit = clampInt(a.limit, 50, 200);
  return { total: list.length, files: list.reduce((n, c) => n + c.files.length, 0), commercials: list.slice(0, limit) };
}

async function getBrandKit(brandId, a = {}, ctx = {}) {
  const { kit, assets } = await loadBrand(brandId);
  const idx = await products(brandId);
  const want = a.product ? idx.keyOf(a.product) : null;
  const link = L.brandFileLinker(ctx.keyId);
  const src = new Map((assets.sources || []).map(s => [s.id, s]));
  const files = assets.files || [];
  const g = kit.kit.guide || {};
  const perProduct = Object.entries(kit.kit.products || {})
    .filter(([name]) => !want || idx.matches(name, want))
    .map(([name, e]) => ({ product: name, fonts: e.fonts || null, colors: e.colors || [], links: e.links || {}, notes: e.notes || null }));
  // Font files: one entry per family, its styles with download links
  const fams = new Map();
  for (const f of files.filter(x => x.kind === 'font' && x.font?.family && !isOld(x))) {
    if (!fams.has(f.font.family)) fams.set(f.font.family, []);
    fams.get(f.font.family).push({ style: f.font.style || null, file: f.name, download_url: link(f.id).download });
  }
  const logos = files.filter(f => isLogo(f) && f.ready && PICTURE_KINDS.includes(f.kind) && (!want || !f.product || idx.matches(f.product, want, { loose: true })))
    .sort((x, y) => ((src.get(y.src)?.section === 'logos') - (src.get(x.src)?.section === 'logos')) || fileOrder(x, y)).slice(0, clampInt(a.logos, 12, 40)).map(f => brandFileOut(f, src.get(f.src), link));
  return {
    palette: g.palette || [], typefaces: g.typefaces || [], logo_rules: g.rules || [], taglines: g.taglines || [], brand_book: g.brandbook || null,
    general: kit.kit.general || null, products: perProduct,
    font_files: [...fams.entries()].map(([family, styles]) => ({ family, styles: styles.slice(0, 20) })),
    logos,
    copy_rules: { approved_terms: (kit.copy?.terms || []).slice(0, 80).map(t => t.text), rules: (kit.copy?.rules || []).slice(0, 40).map(r => r.text) },
    updated_at: kit.updated_at || null,
  };
}

async function findBrandFiles(brandId, a = {}, ctx = {}) {
  const { assets } = await loadBrand(brandId);
  const idx = await products(brandId);
  const q = parseQuery(str(a.query), idx);
  const wantName = a.product || q.product;
  const want = wantName ? idx.keyOf(wantName) : null;
  const kind = str(a.kind, 20).toLowerCase();
  const section = str(a.section, 20).toLowerCase();
  const working = bool(a.include_working) === true;
  const link = L.brandFileLinker(ctx.keyId);
  const src = new Map((assets.sources || []).map(s => [s.id, s]));
  const list = (assets.files || []).filter(f =>
    (working || f.ready)
    && (!want || idx.matches(f.product || '', want, { loose: true }))
    && (!kind || f.kind === kind || (kind === 'logo' && isLogo(f) && PICTURE_KINDS.includes(f.kind)))
    && (!section || src.get(f.src)?.section === section)
    && hasWords(fileText(f), q.words))
    // A logo question: the brand kit's Logos folders first (a video called "CTA_logo" is not the logo)
    .sort((x, y) => (kind === 'logo' ? (src.get(y.src)?.section === 'logos') - (src.get(x.src)?.section === 'logos') : 0) || fileOrder(x, y));
  const limit = clampInt(a.limit, 30, 200);
  return { total: list.length, files: list.slice(0, limit).map(f => brandFileOut(f, src.get(f.src), link)) };
}

async function productImages(brandId, a = {}, ctx = {}) {
  const idx = await products(brandId);
  const want = a.product ? idx.keyOf(a.product) : null;
  if (a.product && !want) return { products: [], note: `No product called "${str(a.product, 60)}". Call list_products for the names.` };
  const swipe = (brandId === 'particle' ? await loadSwipe() : []).filter(s => !want || idx.matches(s.label, want, { loose: true }));
  const { assets } = await loadBrand(brandId);
  const link = L.brandFileLinker(ctx.keyId);
  const src = new Map((assets.sources || []).map(s => [s.id, s]));
  const perPhotoLimit = clampInt(a.photos, 8, 40);
  const pics = (assets.files || []).filter(f => f.ready && ['image', 'vector'].includes(f.kind) && f.product
    && ['products', 'photos'].includes(src.get(f.src)?.section) && (!want || idx.matches(f.product, want, { loose: true }))).sort(fileOrder);
  const byProduct = new Map();
  for (const s of swipe) {
    byProduct.set(norm(s.label), {
      product: s.label,
      cutout: s.cutout_id && s.cutout_status === 'done' ? { url: L.productImageUrl('cutout', s.key, ctx.keyId), what: 'Transparent PNG cut out of the real product photo', from: s.cutout_from || null } : null,
      product_sheet: s.has_sheet ? { url: L.productImageUrl('sheet', s.key, ctx.keyId), what: 'The product sheet (every view of the pack), JPEG' } : null,
      photos: [],
    });
  }
  for (const f of pics) {
    const k = norm(f.product);
    if (!byProduct.has(k)) byProduct.set(k, { product: f.product, cutout: null, product_sheet: null, photos: [] });
    const e = byProduct.get(k);
    if (e.photos.length < perPhotoLimit) e.photos.push(brandFileOut(f, src.get(f.src), link));
  }
  return { products: [...byProduct.values()].sort((x, y) => x.product.localeCompare(y.product)) };
}

async function search(brandId, a = {}, ctx = {}) {
  const query = str(a.query, 300);
  if (!query) return { note: 'Give a query, e.g. "fc commercials", "latest logo", "Gravité 2026 productions".' };
  const idx = await products(brandId);
  const q = parseQuery(query, idx);
  const types = q.types.length ? q.types : ['commercials', 'productions', 'brand', 'images'];
  const limit = clampInt(a.limit, 10, 50);
  const text = q.words.filter(w => !['logo', 'font', 'typeface', 'packshot', 'cutout'].includes(w)).join(' ');
  const out = { understood: { product: q.product, looking_for: types, words: q.words, year: q.year, latest: q.latest } };
  const jobs = [];
  if (types.includes('commercials')) jobs.push(listCommercials(brandId, { product: q.product, query: q.words.join(' '), year: q.year, limit }).then(r => { out.commercials = r; }));
  if (types.includes('productions')) jobs.push(listProductions(brandId, { product: q.product, query: q.words.join(' '), year: q.year, limit }).then(r => { out.productions = r; }));
  if (types.includes('brand')) {
    const fontAsk = q.words.some(w => ['font', 'typeface'].includes(w));
    const logoAsk = q.words.includes('logo');
    jobs.push(findBrandFiles(brandId, { query: [q.product, text].filter(Boolean).join(' '), kind: fontAsk ? 'font' : logoAsk ? 'logo' : '', limit }, ctx).then(r => { out.brand_files = r; }));
    if (fontAsk || q.words.some(w => ['colour', 'color', 'palette'].includes(w)) || !q.words.length) {
      jobs.push(getBrandKit(brandId, { product: q.product, logos: 4 }, ctx).then(r => { out.brand_kit = { palette: r.palette, typefaces: r.typefaces, products: r.products, font_files: r.font_files }; }));
    }
  }
  // Pictures only when asked for, or for a named product (they don't match words)
  if (q.types.includes('images') || (types.includes('images') && q.product)) jobs.push(productImages(brandId, { product: q.product, photos: 4 }, ctx).then(r => { out.product_images = r; }));
  await Promise.all(jobs);
  // Only the first few of each: say how to get them all
  const more = [];
  if (out.commercials && out.commercials.total > out.commercials.commercials.length) more.push(`${out.commercials.total} commercials (list_tv_commercials${q.product ? ` product="${q.product}"` : ''} limit=200)`);
  if (out.productions && out.productions.total > out.productions.productions.length) more.push(`${out.productions.total} productions (list_productions${q.product ? ` product="${q.product}"` : ''} limit=100)`);
  if (out.brand_files && out.brand_files.total > out.brand_files.files.length) more.push(`${out.brand_files.total} brand files (find_brand_files)`);
  if (more.length) out.note = `Showing the first ${limit} of each. For all: ${more.join('; ')}.`;
  return out;
}

const S = (props, required = []) => ({ type: 'object', properties: props, required, additionalProperties: false });
const P = {
  product: { type: 'string', description: 'Product name or short name: "Face Cream" / "fc", "Gravité" / "gravite", "Anti-Gray Serum" / "ags"…' },
  query: { type: 'string', description: 'Words to look for' },
  limit: { type: 'integer', minimum: 1, maximum: 200 },
};

/** name → { description, input (JSON Schema), run }. The same list is the MCP tools/list and the REST routes. */
const TOOLS = {
  search: {
    description: 'One search across Particle\'s CP: TV commercials (with file links), productions, brand kit files (logos, fonts…) and product images. Understands product short names and plain questions — "fc commercials", "latest logo", "gravite productions 2026", "neck cream packshot". Start here when unsure which tool fits.',
    input: S({ query: { type: 'string', description: 'The question or keywords' }, limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Per kind of result (default 10)' } }, ['query']),
    run: search,
  },
  list_products: {
    description: 'Every product name CP knows, its short names (fc, ags…) and how many productions, TV files and product images each has.',
    input: S({}),
    run: listProducts,
  },
  list_tv_commercials: {
    description: 'TV commercials from the TV Library, newest first. Each commercial lists its files (one per market / version) with the Dropbox / Drive / Box link, size, code, and whether it is on air. Filter by product, words in the title or file name, market (US, AUS…), on air, year.',
    input: S({ product: P.product, query: P.query, market: { type: 'string', description: 'Market code, e.g. US, AUS' }, on_air: { type: 'boolean' }, year: { type: 'integer' }, limit: P.limit }),
    run: listCommercials,
  },
  list_productions: {
    description: 'Productions (PRD ids), newest first: name, product, type (Shoot / AI…), stage, producer, dates, links (Dropbox, Frame.io, Figma…), how many scripts and TV commercials. No budgets or payments. stage: Pending, Pre Production, Production, Post, Wrap-up, Completed, Paused, or "active" (not completed or paused).',
    input: S({ product: P.product, query: P.query, stage: { type: 'string' }, year: { type: 'integer' }, limit: P.limit }),
    run: listProductions,
  },
  get_production: {
    description: 'One production by id (e.g. PRD26-80) or name: its dates, links, scripts (CP links, need a CP login) and its TV commercials with file links.',
    input: S({ id: { type: 'string', description: 'PRD id or production name' } }, ['id']),
    run: getProduction,
  },
  get_brand_kit: {
    description: 'The brand kit: colour palette (hex, Pantone, CMYK), typefaces and their font files, logo rules, taglines, brand book, per-product fonts / colours / links, the latest logo files (view + download links), and the copy rules (approved spellings). Optional product.',
    input: S({ product: P.product, logos: { type: 'integer', minimum: 1, maximum: 40, description: 'How many logo files (default 12)' } }),
    run: getBrandKit,
  },
  find_brand_files: {
    description: 'Files in the brand kit\'s Dropbox folders (logos, fonts, packshots, backgrounds, motion, social…), newest first, with view / download links that never expire and always open the current file. kind: image, vector, pdf, video, audio, font, logo, archive… section: logos, products, motion, backgrounds, social, fonts, photos, other.',
    input: S({ query: P.query, product: P.product, kind: { type: 'string' }, section: { type: 'string' }, include_working: { type: 'boolean', description: 'Also working / source files (After Effects projects, textures…)' }, limit: P.limit }),
    run: findBrandFiles,
  },
  get_product_images: {
    description: 'Product pictures per product: the cut-out (transparent PNG from the real product photo), the product sheet (every view of the pack), and packshots / photos from the brand kit — all with links that never expire and always open the current picture.',
    input: S({ product: P.product, photos: { type: 'integer', minimum: 1, maximum: 40, description: 'Brand-kit photos per product (default 8)' } }),
    run: productImages,
  },
};

/** How many things an answer holds (for the log). Pure. */
function countOf(r) {
  if (!r || typeof r !== 'object') return null;
  for (const k of ['commercials', 'productions', 'files', 'products']) if (Array.isArray(r[k])) return r[k].length;
  if (r.production) return 1;
  if (r.palette) return (r.logos?.length || 0) + (r.font_files?.length || 0);
  const parts = ['commercials', 'productions', 'brand_files', 'product_images'].map(k => r[k]).filter(Boolean);
  return parts.length ? parts.reduce((n, p) => n + (p.commercials?.length || p.productions?.length || p.files?.length || p.products?.length || 0), 0) : null;
}

module.exports = { TOOLS, countOf, groupCommercials, productionOut, brandFileOut, fileOrder, _cache: cache };
