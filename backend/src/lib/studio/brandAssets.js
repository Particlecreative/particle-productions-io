/**
 * Brand kit assets (Tomer, 29 Nov 2026: "take all of the assets … search, tabs, previews, multiple downloads").
 *
 * The studio adds Dropbox shared-folder links to the kit (logos, 3D models, backgrounds, motion…). Every file under them
 * is indexed (studio_brand_index, one row per link, refreshed daily or from "Refresh from Dropbox"), sorted into tabs by
 * the link's section, its folders and its file type, and matched to Monday's products by folder / file name.
 *
 * <img>/<video> can't send the login header, so the browser gets one brand token (HMAC, 12 h) per page load:
 *   /api/studio/brand/f/:fileId/thumb|view|download?bt=…   (served before the login check — routes/studio.js)
 * Only files in the index can be served (no open proxy). Several files at once → POST /brand-kit/zip → a one-off ticket
 * whose GET streams a .zip straight from Dropbox (lib/studio/zipStream.js).
 * The brand book's pages (images) live in studio_brand_pages.
 */
const crypto = require('crypto');
const db = require('../../db');
const dbx = require('../creative/providers/dropbox');
const ff = require('../creative/providers/ffmpeg');

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const STALE_MS = 24 * 60 * 60 * 1000;
const MAX_ZIP_BYTES = 3.5 * 1024 * 1024 * 1024;
const MAX_ZIP_FILES = 500;

let ready = null;
function ensure() {
  if (!ready) {
    ready = db.query(`
      CREATE TABLE IF NOT EXISTS studio_brand_index (brand_id TEXT NOT NULL, source_id TEXT NOT NULL, url TEXT,
        files JSONB NOT NULL DEFAULT '[]'::jsonb, folders INT, truncated BOOLEAN NOT NULL DEFAULT FALSE, error TEXT,
        indexed_at TIMESTAMPTZ, PRIMARY KEY (brand_id, source_id));
      CREATE TABLE IF NOT EXISTS studio_brand_pages (brand_id TEXT NOT NULL, n INT NOT NULL, content_type TEXT NOT NULL,
        bytes BYTEA NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (brand_id, n));
    `).catch((e) => { ready = null; throw e; });
  }
  return ready;
}

const sha = (s, n = 20) => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, n);
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');

/** A Dropbox shared FOLDER link (the kit only takes those) → canonical form, else ''. */
function cleanSourceUrl(u) {
  let x;
  try { x = new URL(String(u || '').trim()); } catch { return ''; }
  if (x.protocol !== 'https:' || !/(^|\.)dropbox\.com$/i.test(x.hostname) || !/^\/(scl\/fo|sh)\//.test(x.pathname)) return '';
  x.hostname = 'www.dropbox.com';
  x.searchParams.delete('dl');
  x.searchParams.delete('e');
  x.searchParams.delete('st');
  x.searchParams.set('dl', '0');
  x.hash = '';
  return x.toString();
}
const sourceIdOf = (url) => sha(cleanSourceUrl(url) || url, 12);
const fileIdOf = (sourceId, path) => sha(`${sourceId}|${path}`, 20);

// ── What gets indexed ───────────────────────────────────────────────────────────────────────────────────────────────
const SKIP_DIR_NAME = /^(adobe (after effects|premiere pro) auto-save|__macosx|\..*)$|\.(aep|prproj)_ame$|\.(aep|prproj) logs$/i;
const SKIP_FILE = /^(\.|icon\r?$|thumbs\.db$|desktop\.ini$)|auto-save|report\.txt$|\.(pek|cfa|ims|mcdb|lck|tmp|bak|xmp|prmdc)$/i;
const skipDir = (rel, name) => SKIP_DIR_NAME.test(name);
const skipFile = (name) => SKIP_FILE.test(name);

const KINDS = {
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'tif', 'tiff', 'bmp', 'heic'],
  vector: ['svg', 'eps', 'ai'],
  pdf: ['pdf'],
  video: ['mp4', 'mov', 'm4v', 'webm', 'avi', 'mxf'],
  audio: ['wav', 'mp3', 'aif', 'aiff', 'm4a', 'aac'],
  font: ['ttf', 'otf', 'woff', 'woff2'],
  project: ['aep', 'aet', 'prproj', 'psd', 'psb', 'fig', 'sketch', 'indd', 'mogrt', 'ffx', 'prin', 'drp'],
  '3d': ['c4d', 'blend', 'obj', 'fbx', 'mtl', 'glb', 'gltf', 'usdz', 'ksp', 'exr', 'hdr', '3ds', 'max'],
  archive: ['zip', 'rar', '7z'],
  lut: ['cube', 'look'],
  doc: ['txt', 'md', 'doc', 'docx', 'rtf', 'csv', 'xlsx'],
};
const KIND_OF = Object.fromEntries(Object.entries(KINDS).flatMap(([k, exts]) => exts.map(e => [e, k])));
const READY_KINDS = new Set(['image', 'vector', 'pdf', 'video', 'audio', 'font', 'archive', 'lut']);
/** Working folders — what's inside is a source file (an After Effects project's footage, textures, old versions). */
const SOURCE_DIR = /(^|\/)(ae|pr|aep|wips?|tex|textures?|project files?|files for artist|old( \([^)]*\))?|raw footage|stock footage|footage|aejuice footages|exemple|example|sound|music|vo|sfx|\d+[._ ]*\s*(assets|ae|pr|sound|edit|design))(\/|$)/i;
/** …and folders that name a working file inside them ("Face Mask C4D", "face mask tex", "Bottle Textures"). */
const SOURCE_WORD = /(^|\/)[^/]*\b(tex|textures?|c4d|blender|maps|uv)\b[^/]*(\/|$)/i;
const FORMAT_DIR = /^(svg|png|pdf|jpe?g|mp4|mov|tiff?|exr|psd|gif|webp)$/i;

const extOf = (name) => (String(name).includes('.') ? String(name).split('.').pop().toLowerCase() : '');
const prettySeg = (s) => {
  // "01_Brand Assets" → "Brand Assets", "06. DELIVERABLES" → "Deliverables" — but "9x16" stays "9x16"
  let t = String(s).replace(/^\d+[._\s-]+\s*/, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim() || String(s);
  if (t.length > 3 && t === t.toUpperCase()) t = t.charAt(0) + t.slice(1).toLowerCase();
  return t;
};

/**
 * One file → { kind, ready, group, tags }. Pure.
 *   group: its folders under the link, numbering stripped, format-only folders (SVG / PNG / PDF…) dropped
 *   tags:  aspect ratios (9x16), logo colour / background, transparent / alpha, old
 */
function classify(path, name) {
  const ext = extOf(name);
  const kind = KIND_OF[ext] || 'other';
  const dirs = String(path).split('/').slice(1, -1);
  const dirPath = dirs.join('/');
  const ready = READY_KINDS.has(kind) && !SOURCE_DIR.test(dirPath) && !SOURCE_WORD.test(dirPath);
  const group = dirs.filter(d => !FORMAT_DIR.test(d)).map(prettySeg).join(' › ');
  const tags = [];
  const hay = `${dirPath} ${name}`;
  const ratio = hay.match(/(?:^|[^0-9])(\d{1,2})\s*[x×:]\s*(\d{1,2})(?![0-9])/);
  if (ratio && Number(ratio[1]) <= 21 && Number(ratio[2]) <= 21) tags.push(`${ratio[1]}x${ratio[2]}`);
  const lower = name.toLowerCase();
  const colour = lower.match(/\b(black|white|primary colou?r)\b(?! background)/);
  if (colour) tags.push(colour[1].startsWith('primary') ? 'Primary colour' : colour[1][0].toUpperCase() + colour[1].slice(1));
  const bg = lower.match(/\b(transparent|white|black|primary colou?r) background\b/);
  if (bg) tags.push(bg[1] === 'transparent' ? 'Transparent' : `On ${bg[1].startsWith('primary') ? 'primary colour' : bg[1]}`);
  if (/\balpha\b/i.test(hay)) tags.push('Alpha');
  if (/(^|\/)old\b/i.test(dirPath)) tags.push('Old');
  return { kind, ready, group, tags };
}

/** Product label for a file, from its folders (deepest first) then its name. `products` = [{ name, color }]. Pure. */
const ALIASES = { ags: 'Anti Gray Serum', antigray: 'Anti Gray Serum', iefc: 'Instant Eye Firming Cream', eyefirming: 'Instant Eye Firming Cream', abcream: 'AB Firming Cream', abfirming: 'AB Firming Cream', gravite: 'Gravité', neoroot: 'NeoRoot', facewash: 'Face Wash Cleanser', deo: 'Deodorant' };
function productIndex(products = []) {
  const byKey = new Map();
  for (const p of products) if (p?.name) byKey.set(norm(p.name), p);
  return byKey;
}
function productOf(path, name, idx) {
  const lookup = (key) => {
    if (!key || key.length < 3) return null;
    if (idx.has(key)) return idx.get(key);
    if (ALIASES[key]) return idx.get(norm(ALIASES[key])) || { name: ALIASES[key], color: null };
    if (key.length >= 6) for (const [k, p] of idx) if (k.startsWith(key) || (k.length >= 8 && key.startsWith(k))) return p;
    return null;
  };
  const dirs = String(path).split('/').slice(1, -1);
  for (let i = dirs.length - 1; i >= 0; i--) {
    const hit = lookup(norm(dirs[i]));
    if (hit) return hit;
  }
  // Product / bundle folders that Monday doesn't list ("Starter Bundle", "Varros") still name the product
  const pi = dirs.findIndex(d => /^(products|bundles)$/i.test(d));
  if (pi >= 0 && dirs[pi + 1] && !/^(old|tex|project files)/i.test(dirs[pi + 1])) return { name: dirs[pi + 1], color: null };
  const n = norm(String(name).replace(/\.[^.]+$/, ''));
  let best = null;
  for (const [k, p] of idx) if (k.length >= 8 && n.includes(k) && (!best || k.length > norm(best.name).length)) best = p;
  return best;
}

/** "NeueHaasGrotDisp-55Roman.otf" → { family: 'Neue Haas Grotesk Display', style: 'Roman' }. Pure. */
function fontInfo(name) {
  const base = String(name).replace(/\.[^.]+$/, '').replace(/-[0-9a-f]{10,}$/i, '');
  const [fam, ...rest] = base.split('-');
  const words = (s) => s.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/\s+/g, ' ').trim();
  const cap = (s) => s.replace(/\b[a-z]/g, c => c.toUpperCase());
  let family = cap(words(fam)).replace(/\bGrot\b/, 'Grotesk').replace(/\bDisp\b/, 'Display');
  let style = cap(words(rest.join(' '))).replace(/\bVariable ?Font( Wght)?\b/i, 'Variable').replace(/^\d+\s*/, '').trim();
  if (!style) style = 'Regular';
  if (!family) family = base;
  return { family, style };
}

/**
 * A font's own family / style from its OpenType "name" table — for files named like "24462414922.ttf" (exports from a
 * font manager). Typographic names (16 / 17) first, then 1 / 2; Windows UTF-16 first, then Mac Roman. Pure. → null if unreadable.
 */
function fontNames(buf) {
  try {
    if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
    const numTables = buf.readUInt16BE(4);
    let nameOff = -1;
    for (let i = 0; i < numTables; i++) {
      const rec = 12 + i * 16;
      if (rec + 16 > buf.length) break;
      if (buf.toString('latin1', rec, rec + 4) === 'name') { nameOff = buf.readUInt32BE(rec + 8); break; }
    }
    if (nameOff < 0 || nameOff + 6 > buf.length) return null;
    const count = buf.readUInt16BE(nameOff + 2);
    const strings = nameOff + buf.readUInt16BE(nameOff + 4);
    const found = {};
    for (let i = 0; i < count; i++) {
      const r = nameOff + 6 + i * 12;
      if (r + 12 > buf.length) break;
      const [platform, encoding, , nameId, len, off] = [0, 2, 4, 6, 8, 10].map(k => buf.readUInt16BE(r + k));
      if (![1, 2, 16, 17].includes(nameId)) continue;
      const at = strings + off;
      if (at + len > buf.length) continue;
      let text = null;
      if (platform === 3 || platform === 0) {
        const b = Buffer.from(buf.subarray(at, at + len));
        b.swap16();
        text = b.toString('utf16le');
      } else if (platform === 1 && encoding === 0) text = buf.toString('latin1', at, at + len);
      if (text && (!found[nameId] || platform === 3)) found[nameId] = text.trim();
    }
    const family = found[16] || found[1];
    const style = found[17] || found[2] || 'Regular';
    return family ? { family: family.slice(0, 80), style: style.slice(0, 40) } : null;
  } catch { return null; }
}
const NAMELESS_FONT = /^[^a-z]*\.(ttf|otf)$/i;   // no letters in the file name

// ── The index ───────────────────────────────────────────────────────────────────────────────────────────────────────
const mem = new Map();        // brandId → { at, rows, byId }
const indexing = new Map();   // brandId → Promise

async function loadIndex(brandId, { fresh = false } = {}) {
  const hit = mem.get(brandId);
  if (hit && !fresh && Date.now() - hit.at < 60000) return hit;
  await ensure();
  const { rows } = await db.query('SELECT source_id, url, files, folders, truncated, error, indexed_at FROM studio_brand_index WHERE brand_id = $1', [brandId]);
  const byId = new Map();
  for (const r of rows) for (const f of r.files || []) byId.set(fileIdOf(r.source_id, f.p), { sourceId: r.source_id, url: r.url, f });
  const out = { at: Date.now(), rows, byId };
  mem.set(brandId, out);
  return out;
}

/** Crawls every source link (one at a time) and stores what it finds. Single-flight per brand. */
function reindex(brandId, sources) {
  if (indexing.has(brandId)) return indexing.get(brandId);
  const run = (async () => {
    await ensure();
    const keep = [];
    for (const s of sources || []) {
      const url = cleanSourceUrl(s.url);
      if (!url) continue;
      const id = sourceIdOf(url);
      keep.push(id);
      try {
        const { files, folders, truncated } = await dbx.walkSharedFolder(url, { skipDir });
        const slim = files.filter(f => !skipFile(f.name)).map(f => ({ p: f.path, z: f.size || 0, m: f.modified || null, r: f.rev || null }));
        // Fonts with no name in their file name: read the name from inside the font (a few small files)
        for (const f of slim.filter(x => NAMELESS_FONT.test(x.p.split('/').pop()) && x.z && x.z < 3 * 1024 * 1024).slice(0, 40)) {
          try {
            const src = await dbx.sharedLinkFileUrl(url, f.p);
            const res = src && await fetch(src, { signal: AbortSignal.timeout(20000) });
            const fn = res?.ok ? fontNames(Buffer.from(await res.arrayBuffer())) : null;
            if (fn) f.fn = fn;
          } catch { /* keeps the file name */ }
        }
        await db.query(`INSERT INTO studio_brand_index (brand_id, source_id, url, files, folders, truncated, error, indexed_at)
          VALUES ($1,$2,$3,$4,$5,$6,NULL,NOW())
          ON CONFLICT (brand_id, source_id) DO UPDATE SET url = EXCLUDED.url, files = EXCLUDED.files, folders = EXCLUDED.folders,
            truncated = EXCLUDED.truncated, error = NULL, indexed_at = NOW()`,
        [brandId, id, url, JSON.stringify(slim), folders, truncated]);
      } catch (e) {
        console.warn('[brand kit] indexing failed', id, e.message);
        await db.query(`INSERT INTO studio_brand_index (brand_id, source_id, url, error, indexed_at) VALUES ($1,$2,$3,$4,NOW())
          ON CONFLICT (brand_id, source_id) DO UPDATE SET url = EXCLUDED.url, error = EXCLUDED.error, indexed_at = NOW()`,
        [brandId, id, url, String(e.summary || e.message).slice(0, 300)]).catch(() => {});
      }
    }
    await db.query('DELETE FROM studio_brand_index WHERE brand_id = $1 AND NOT (source_id = ANY($2::text[]))', [brandId, keep]).catch(() => {});
    await loadIndex(brandId, { fresh: true });
  })().finally(() => indexing.delete(brandId));
  indexing.set(brandId, run);
  return run;
}

/** Starts a background crawl when a link is new or yesterday's. → true while one runs. */
async function maybeReindex(brandId, sources) {
  if (indexing.has(brandId)) return true;
  const idx = await loadIndex(brandId);
  const have = new Map(idx.rows.map(r => [r.source_id, r]));
  const stale = (sources || []).some((s) => {
    const url = cleanSourceUrl(s.url);
    if (!url) return false;
    const r = have.get(sourceIdOf(url));
    return !r || !r.indexed_at || Date.now() - new Date(r.indexed_at).getTime() > STALE_MS;
  });
  if (!stale) return false;
  reindex(brandId, sources).catch(e => console.warn('[brand kit] reindex', e.message));
  return true;
}

// ── Brand token ─────────────────────────────────────────────────────────────────────────────────────────────────────
const secret = () => `${process.env.CREATIVE_MEDIA_SECRET || process.env.JWT_SECRET || 'dev'}:brand-kit`;
const sign = (body) => crypto.createHmac('sha256', secret()).update(body).digest('base64url').slice(0, 32);
function brandToken(brandId, now = Date.now(), ttlMs = TOKEN_TTL_MS) {
  const e = now + ttlMs;   // the page: 12 h; links handed to Particle Brain: 7 days (lib/brain/links.js)
  const body = Buffer.from(JSON.stringify({ b: String(brandId), e })).toString('base64url');
  return { token: `${body}.${sign(body)}`, expires_at: new Date(e).toISOString() };
}
function verifyToken(tok) {
  const [body, sig] = String(tok || '').split('.');
  if (!body || !sig) return null;
  const a = Buffer.from(sig);
  const b = Buffer.from(sign(body));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let p;
  try { p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { return null; }
  if (!p?.b || typeof p.e !== 'number' || p.e < Date.now()) return null;
  return { brandId: p.b };
}

/** Everything the page needs: the token, the links' state, every file (classified, product-matched). */
async function assets(brandId, sources = [], products = []) {
  const running = await maybeReindex(brandId, sources).catch(() => false);
  const idx = await loadIndex(brandId);
  const rowById = new Map(idx.rows.map(r => [r.source_id, r]));
  const pidx = productIndex(products);
  const outSources = [];
  const files = [];
  for (const s of sources) {
    const url = cleanSourceUrl(s.url);
    if (!url) continue;
    const id = sourceIdOf(url);
    const r = rowById.get(id);
    let size = 0;
    for (const f of r?.files || []) {
      const name = f.p.split('/').pop();
      const c = classify(f.p, name);
      const prod = productOf(f.p, name, pidx);
      const out = { id: fileIdOf(id, f.p), src: id, path: f.p, name, ext: extOf(name), size: f.z || 0, modified: f.m || null, kind: c.kind, ready: c.ready, group: c.group };
      if (c.tags.length) out.tags = c.tags;
      if (prod) out.product = prod.name;
      if (c.kind === 'font') out.font = f.fn || fontInfo(name);
      size += f.z || 0;
      files.push(out);
    }
    outSources.push({ id, title: s.title, section: s.section, url, count: r?.files?.length || 0, size, indexed_at: r?.indexed_at || null, error: r?.error || null, truncated: !!r?.truncated });
  }
  const { rows: pages } = await db.query('SELECT COUNT(*)::int AS n FROM studio_brand_pages WHERE brand_id = $1', [brandId]).catch(() => ({ rows: [{ n: 0 }] }));
  return { ...brandToken(brandId), indexing: running || indexing.has(brandId), sources: outSources, files, pages: pages[0]?.n || 0 };
}

// ── Serving ─────────────────────────────────────────────────────────────────────────────────────────────────────────
async function fileFor(brandId, fileId) {
  if (!/^[0-9a-f]{20}$/.test(String(fileId))) return null;
  const idx = await loadIndex(brandId);
  const hit = idx.byId.get(fileId);
  if (!hit?.url) return null;
  const name = hit.f.p.split('/').pop();
  return { url: hit.url, path: hit.f.p, name, ext: extOf(name), kind: KIND_OF[extOf(name)] || 'other', size: hit.f.z || 0, rev: hit.f.r || '', modified: hit.f.m || null };
}

const THUMB_IMG = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'tif', 'tiff', 'bmp']);
const failures = new Map();
let slots = 0;
const waiters = [];
async function withSlot(fn) {
  if (slots >= 3) await new Promise(r => waiters.push(r));
  slots++;
  try { return await fn(); } finally { slots--; const n = waiters.shift(); if (n) n(); }
}
async function cacheGet(key) {
  try { const { rows } = await db.query('SELECT content_type, bytes FROM creative_media_cache WHERE cache_key = $1', [key]); return rows[0] || null; } catch { return null; }
}
async function cachePut(key, type, bytes) {
  try {
    await db.query(`INSERT INTO creative_media_cache (cache_key, provider, content_type, bytes, size_bytes) VALUES ($1,'brandkit',$2,$3,$4)
      ON CONFLICT (cache_key) DO NOTHING`, [key, type, bytes, bytes.length]);
  } catch { /* best-effort */ }
}

/** Preview bytes: images and PDFs from Dropbox's thumbnailer (PNG keeps transparency), videos → a frame at 1 s. */
async function thumb(file) {
  const key = sha(`brandkit|${file.url}|${file.path}|${file.rev}|thumb2`, 40);
  const hit = await cacheGet(key);
  if (hit) return { type: hit.content_type, bytes: hit.bytes };
  const failedAt = failures.get(key);
  if (failedAt && Date.now() - failedAt < 15 * 60 * 1000) return null;
  try {
    const out = await withSlot(async () => {
      if (THUMB_IMG.has(file.ext) || file.ext === 'pdf') {
        const png = ['png', 'gif', 'webp', 'pdf'].includes(file.ext);
        if (file.ext !== 'pdf' && file.size > 20 * 1024 * 1024) return null;   // Dropbox won't thumbnail larger photos
        return { type: png ? 'image/png' : 'image/jpeg', bytes: await dbx.thumbnail(file.url, file.path, { size: 'w640h480', format: png ? 'png' : 'jpeg' }) };
      }
      if (file.kind === 'video') {
        const src = await dbx.sharedLinkFileUrl(file.url, file.path);
        return src ? { type: 'image/jpeg', bytes: await ff.posterFromUrl(src, { width: 640, timeoutMs: 45000 }) } : null;
      }
      return null;
    });
    if (!out?.bytes?.length) { failures.set(key, Date.now()); return null; }
    await cachePut(key, out.type, out.bytes);
    return out;
  } catch (e) {
    failures.set(key, Date.now());
    if (failures.size > 5000) failures.delete(failures.keys().next().value);
    console.warn('[brand kit] thumb failed', file.ext, e.message.slice(0, 160));
    return null;
  }
}

const MIME = {
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', pdf: 'application/pdf',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4',
  ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2', zip: 'application/zip', txt: 'text/plain; charset=utf-8',
};
const mimeOf = (ext) => MIME[ext] || 'application/octet-stream';
const asciiName = (n) => String(n).replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
const disposition = (kind, name) => `${kind}; filename="${asciiName(name)}"; filename*=UTF-8''${encodeURIComponent(name)}`;

/** Pipes a Dropbox shared-link file to the response (Range passes through, so videos seek). */
async function pipe(file, req, res, { download = false } = {}) {
  const { Readable } = require('stream');
  const src = await dbx.sharedLinkFileUrl(file.url, file.path);
  if (!src) return res.status(503).end();
  const ac = new AbortController();
  res.on('close', () => ac.abort());
  const up = await fetch(src, { headers: req.headers.range && !download ? { Range: req.headers.range } : {}, signal: ac.signal });
  if (!up.ok && up.status !== 206) return res.status(up.status === 404 || up.status === 409 ? 404 : 502).end();
  res.status(up.status);
  res.set('Content-Type', mimeOf(file.ext));
  res.set('Content-Disposition', disposition(download ? 'attachment' : 'inline', file.name));
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Cache-Control', 'private, max-age=3600');
  if (file.ext === 'svg') res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox");
  for (const h of ['content-length', 'content-range', 'accept-ranges']) { const v = up.headers.get(h); if (v) res.set(h, v); }
  if (!up.body) return res.end();
  Readable.fromWeb(up.body).on('error', () => res.destroy()).pipe(res);
}

// ── Several files → one .zip ────────────────────────────────────────────────────────────────────────────────────────
const tickets = new Map();   // ticket → { brandId, ids, name, exp }

async function zipTicket(brandId, ids, name) {
  const want = [...new Set((Array.isArray(ids) ? ids : []).map(String))].slice(0, MAX_ZIP_FILES + 1);
  if (!want.length) throw Object.assign(new Error('Pick at least one file'), { status: 400 });
  if (want.length > MAX_ZIP_FILES) throw Object.assign(new Error(`Up to ${MAX_ZIP_FILES} files in one download`), { status: 400 });
  const idx = await loadIndex(brandId);
  let size = 0;
  const found = want.filter((id) => { const h = idx.byId.get(id); if (h) size += h.f.z || 0; return !!h; });
  if (!found.length) throw Object.assign(new Error('Those files are no longer in the kit — refresh the page'), { status: 404 });
  if (size > MAX_ZIP_BYTES) throw Object.assign(new Error('That’s more than 3.5 GB — pick fewer files'), { status: 400 });
  const ticket = crypto.randomBytes(18).toString('hex');
  const now = Date.now();
  for (const [k, t] of tickets) if (t.exp < now) tickets.delete(k);
  tickets.set(ticket, { brandId, ids: found, name: String(name || '').trim().slice(0, 60), exp: now + 15 * 60 * 1000 });
  return { url: `/api/studio/brand/zip/${ticket}`, count: found.length, size };
}

/** Names inside the zip: the files' folders under their link, minus the folders every file shares. Pure. */
function zipNames(entries) {
  const dirs = entries.map(e => `${e.title}${e.path}`.split('/').slice(0, -1));
  let common = dirs[0] ? dirs[0].length : 0;
  for (const d of dirs) {
    let i = 0;
    while (i < common && i < d.length && d[i] === dirs[0][i]) i++;
    common = i;
  }
  return entries.map(e => `${e.title}${e.path}`.split('/').slice(common).join('/'));
}

async function streamZip(ticket, req, res) {
  const t = tickets.get(String(ticket));
  if (!t || t.exp < Date.now()) return res.status(410).type('text/plain').send('This download link has expired — pick the files again.');
  const { ZipWriter } = require('./zipStream');
  const { Readable } = require('stream');
  const idx = await loadIndex(t.brandId);
  const titles = new Map((await require('./brandKit').get(t.brandId).catch(() => ({ kit: { sources: [] } }))).kit.sources.map(s => [sourceIdOf(s.url), s.title]));
  const entries = t.ids.map(id => idx.byId.get(id)).filter(Boolean).map(h => ({ ...h, title: (titles.get(h.sourceId) || 'Brand kit').replace(/[\\/:*?"<>|]+/g, ' ').trim(), path: h.f.p }));
  const names = zipNames(entries);
  const label = (t.name || (entries.length === 1 ? entries[0].path.split('/').pop().replace(/\.[^.]+$/, '') : 'Particle brand kit')).replace(/[\\/:*?"<>|]+/g, ' ').trim();
  res.status(200);
  res.set('Content-Type', 'application/zip');
  res.set('Content-Disposition', disposition('attachment', `${label} (${entries.length} file${entries.length === 1 ? '' : 's'}).zip`));
  res.set('Cache-Control', 'no-store');
  const ac = new AbortController();
  res.on('close', () => ac.abort());
  const zip = new ZipWriter(res);
  const missing = [];
  try {
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (ac.signal.aborted) return;
      const src = await dbx.sharedLinkFileUrl(e.url, e.path);
      const up = src ? await fetch(src, { signal: ac.signal }).catch(() => null) : null;
      if (!up?.ok || !up.body) { missing.push(names[i]); continue; }
      await zip.add(names[i], Readable.fromWeb(up.body), { modified: e.f.m });
    }
    if (missing.length) await zip.add('_could not be added.txt', [Buffer.from(`These files couldn't be read from Dropbox:\n\n${missing.join('\n')}\n`)]);
    await zip.finish();
    res.end();
  } catch (e) {
    if (!ac.signal.aborted) console.warn('[brand kit] zip failed', e.message);
    res.destroy();
  }
}

// ── The brand book's pages ──────────────────────────────────────────────────────────────────────────────────────────
async function setPages(brandId, images) {
  await ensure();
  const ok = (images || []).filter(i => i?.bytes?.length && /^image\/(jpeg|png|webp)$/.test(i.type)).slice(0, 60);
  if (!ok.length) throw Object.assign(new Error('Add the pages as JPG or PNG images'), { status: 400 });
  await db.query('DELETE FROM studio_brand_pages WHERE brand_id = $1', [brandId]);
  for (let n = 0; n < ok.length; n++) {
    await db.query('INSERT INTO studio_brand_pages (brand_id, n, content_type, bytes) VALUES ($1,$2,$3,$4)', [brandId, n + 1, ok[n].type, ok[n].bytes]);
  }
  return ok.length;
}
async function page(brandId, n) {
  await ensure();
  const { rows } = await db.query('SELECT content_type, bytes FROM studio_brand_pages WHERE brand_id = $1 AND n = $2', [brandId, Number(n)]);
  return rows[0] || null;
}

module.exports = {
  assets, reindex, maybeReindex, fileFor, thumb, pipe, zipTicket, streamZip, setPages, page, brandToken, verifyToken,
  classify, productOf, productIndex, fontInfo, fontNames, zipNames, cleanSourceUrl, sourceIdOf, fileIdOf, skipDir, skipFile, _mem: mem,
};
