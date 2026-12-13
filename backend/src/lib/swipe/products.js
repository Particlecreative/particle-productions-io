/**
 * SWIPE 🃏 — how each product really looks (Tomer, 1 Dec 2026: "the FC doesn't look good — too thick and big, it looks like
 * an Ab Firming Cream bottle. Higgsfield has the elements for some products in it, also we have product sheets").
 *
 * Two sources, refreshed daily by the swipe-worker (and from Backpanel → Pictures → Refresh):
 *  · the product-sheets folder (a Dropbox shared link kept in the DB — never in the repo): one sheet per product, every
 *    angle on one image. Each picture engine gets it as a reference, first in line.
 *  · Higgsfield Elements: prop elements in the team's Higgsfield projects that show a product (e.g. "prop_iefc-cap-on-v2").
 *    Engines that take Elements get the chosen one in the prompt (<<<element_id>>>). Backpanel picks one per product,
 *    or none; by default the newest that says it's built from a product sheet.
 */
const { spawn } = require('child_process');
const db = require('../../db');
const { ensure } = require('./schema');

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/grey/g, 'gray').replace(/[^a-z0-9]+/g, '');
// Short names the team uses for products (file names, element names)
const SHORT = { iefc: 'Instant Eye Firming Cream', ags: 'Anti-Gray Serum', fc: 'Face Cream', box: 'Particle Box', abfc: 'Ab Firming Cream' };
const IMAGE = /\.(png|jpe?g|webp)$/i;

/** "Face Cream_Product Sheet.png" → "Face Cream"; "IEFC_product sheet.webp" → "Instant Eye Firming Cream". (pure) */
function labelOfSheet(name) {
  let s = String(name || '').replace(/\.[a-z0-9]+$/i, '').replace(/[_\s-]*product[_\s-]*sheets?/i, '').replace(/^particle\s+/i, '').replace(/[_]+/g, ' ').trim();
  if (SHORT[norm(s)]) return SHORT[norm(s)];
  s = s.replace(/\b\w/g, c => c.toUpperCase()).replace(/\bGel\b/, 'Gel');
  return s;
}

/** Which product row a ticket's product name means. rows: [{ key, label }]. (pure) */
function matchProduct(name, rows = []) {
  const n = norm(SHORT[norm(name)] || name);
  if (!n) return null;
  const exact = rows.find(r => r.key === n);
  if (exact) return exact;
  const inside = rows.filter(r => r.key.length >= 4 && (n.includes(r.key) || r.key.includes(n))).sort((a, b) => b.key.length - a.key.length);
  return inside[0] || null;
}

/** Elements (Higgsfield props) that show this product. (pure) */
function elementsFor(row, elements = []) {
  const shorts = Object.entries(SHORT).filter(([, v]) => norm(v) === row.key).map(([k]) => k);
  return elements.filter((e) => {
    if (!/prop/i.test(e.category || '') || e.status !== 'completed') return false;
    const text = norm(`${e.name} ${e.display_name || ''} ${e.description || ''}`);
    const tokens = String(`${e.name} ${e.display_name || ''}`).toLowerCase().split(/[^a-z0-9]+/);
    return text.includes(row.key) || shorts.some(s => tokens.includes(s));
  });
}

/** The element used when Backpanel hasn't picked one: built from a product sheet / v2, cap on, newest. (pure) */
function autoElement(list = []) {
  const score = (e) => (/product sheet|360/i.test(e.description || '') ? 4 : 0) + (/v\d/i.test(e.name) ? 2 : 0) + (/cap-on|cap on/i.test(`${e.name} ${e.description}`) ? 1 : 0);
  return [...list].sort((a, b) => score(b) - score(a) || (b.created_at || 0) - (a.created_at || 0))[0] || null;
}

/** Any picture → a JPEG no larger than maxSide px (what the engines get). */
function toJpeg(buffer, maxSide = 2048) {
  return new Promise((resolve) => {
    const vf = `scale='if(gt(iw,ih),min(${maxSide},iw),-2)':'if(gt(iw,ih),-2,min(${maxSide},ih))'`;
    const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-frames:v', '1', '-vf', vf, '-q:v', '3', '-f', 'image2pipe', '-c:v', 'mjpeg', 'pipe:1']);
    const chunks = [];
    ff.stdout.on('data', c => chunks.push(c));
    ff.on('error', () => resolve(null));
    ff.on('close', code => resolve(code === 0 && chunks.length ? Buffer.concat(chunks) : null));
    ff.stdin.on('error', () => {});
    ff.stdin.end(buffer);
  });
}

async function readSheets(url) {
  const dbx = require('../creative/providers/dropbox');
  const { files } = await dbx.walkSharedFolder(url, { maxDepth: 2, maxFiles: 400 });
  const out = [];
  for (const f of files.filter(x => IMAGE.test(x.name))) {
    const label = labelOfSheet(f.name);
    if (label) out.push({ key: norm(label), label, path: f.path, name: f.name, rev: f.rev || null, size: f.size || 0 });
  }
  return out;
}

async function allElements(hf, session) {
  const projects = [];
  let cursor;
  for (let i = 0; i < 10; i++) {
    const r = await hf.callTool(session, 'elements_search', { operation: 'projects', ...(cursor ? { cursor } : {}) });
    projects.push(...(r.projects || []));
    cursor = r.cursor;
    if (!r.has_more || !cursor) break;
  }
  const out = [];
  const scan = async (scope, project) => {
    let c;
    for (let i = 0; i < 3; i++) {
      const r = await hf.callTool(session, 'elements_search', { size: 100, ...(scope ? { scope } : {}), ...(c ? { cursor: c } : {}) }).catch(() => ({}));
      for (const e of r.items || []) out.push({ ...e, project: project || 'My Elements' });
      c = r.cursor;
      if (!r.has_more || !c) break;
    }
  };
  await scan(null, null);
  for (let i = 0; i < projects.length; i += 4) {
    await Promise.all(projects.slice(i, i + 4).map(p => scan({ kind: 'project', project_root_id: p.id }, p.name)));
  }
  const seen = new Set();
  return out.filter(e => (seen.has(e.id) ? false : seen.add(e.id)));
}

/** The daily read: sheets (new or changed ones re-downloaded) + Higgsfield prop elements → swipe_products. */
async function refresh(cfg) {
  await ensure();
  const notes = [];
  const url = cfg?.product_sheets_url;
  if (url) {
    const dbx = require('../creative/providers/dropbox');
    const sheets = await readSheets(url);
    const { rows: have } = await db.query('SELECT key, sheet, sheet_jpeg IS NOT NULL AS has_jpeg FROM swipe_products');
    for (const s of sheets) {
      const old = have.find(h => h.key === s.key);
      let jpeg = null;
      if (!old?.has_jpeg || old.sheet?.rev !== s.rev || old.sheet?.path !== s.path) {
        const src = await dbx.sharedLinkFileUrl(url, s.path);
        const res = src && await fetch(src, { signal: AbortSignal.timeout(60000) }).catch(() => null);
        if (res?.ok) jpeg = await toJpeg(Buffer.from(await res.arrayBuffer()));
        if (!jpeg) notes.push(`${s.name} couldn’t be read`);
      }
      await db.query(`INSERT INTO swipe_products (key, label, sheet, sheet_jpeg, updated_at) VALUES ($1, $2, $3, $4, NOW())
        ON CONFLICT (key) DO UPDATE SET label = EXCLUDED.label, sheet = EXCLUDED.sheet, sheet_jpeg = COALESCE($4, swipe_products.sheet_jpeg), updated_at = NOW()`,
      [s.key, s.label, JSON.stringify({ path: s.path, name: s.name, rev: s.rev, size: s.size }), jpeg]);
    }
    notes.push(`${sheets.length} product sheets`);
  } else notes.push('No product-sheets link yet (Backpanel → Pictures)');

  try {
    const hf = require('../higgsfield');
    const session = await hf.openSession();
    const elements = await allElements(hf, session);
    const { rows: products } = await db.query('SELECT key, label FROM swipe_products');
    let matched = 0;
    for (const p of products) {
      const list = elementsFor(p, elements).slice(0, 12).map(e => ({ id: e.id, name: e.display_name || e.name, description: String(e.description || '').slice(0, 400), image_url: e.image_url || null, project: e.project, created_at: e.created_at || null }));
      matched += list.length;
      await db.query('UPDATE swipe_products SET elements = $2, updated_at = NOW() WHERE key = $1', [p.key, JSON.stringify(list)]);
      for (const e of list) {
        const { rows: [t] } = await db.query('SELECT 1 FROM swipe_element_thumbs WHERE id = $1', [e.id]);
        if (t || !e.image_url || !/^https:\/\/[a-z0-9.-]+\.(cloudfront\.net|higgsfield\.ai)\//i.test(e.image_url)) continue;
        const res = await fetch(e.image_url, { signal: AbortSignal.timeout(20000) }).catch(() => null);
        if (!res?.ok) continue;
        const jpeg = await toJpeg(Buffer.from(await res.arrayBuffer()), 640);
        if (jpeg) await db.query('INSERT INTO swipe_element_thumbs (id, mime, bytes) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING', [e.id, 'image/jpeg', jpeg]);
      }
    }
    notes.push(`${elements.length} Higgsfield elements read, ${matched} show a product`);
  } catch (e) { notes.push(`Higgsfield elements skipped: ${e.message}`); }
  const meta = { refreshed_at: new Date().toISOString(), notes };
  await db.query(`UPDATE swipe_settings SET config = jsonb_set(config, '{products_meta}', $1::jsonb) WHERE id = 1`, [JSON.stringify(meta)]);
  return meta;
}

async function list() {
  await ensure();
  const { rows } = await db.query('SELECT key, label, sheet, sheet_jpeg IS NOT NULL AS has_sheet, elements, element_id, cutout_id, cutout_meta, updated_at FROM swipe_products ORDER BY label');
  return rows.map(r => ({ ...r, auto_element: autoElement(r.elements)?.id || null }));
}

async function pickElement(key, elementId) {
  await ensure();
  const v = elementId === undefined || elementId === 'auto' ? null : String(elementId || '');
  const { rowCount } = await db.query('UPDATE swipe_products SET element_id = $2 WHERE key = $1', [key, v]);
  if (!rowCount) throw Object.assign(new Error('No such product'), { status: 404 });
  return list();
}

/**
 * What the picture engines get for a ticket's products: the sheets as references, the chosen element (when the engine
 * takes Elements), and the words to say about it. → { refs: [{ base64, mimeType, name, from }], elements: [{ id, name, description }], labels }
 */
async function look(productNames = [], { elements: engineTakesElements = false } = {}) {
  await ensure();
  const { rows } = await db.query('SELECT key, label, sheet_jpeg, elements, element_id FROM swipe_products');
  const out = { refs: [], elements: [], labels: [] };
  for (const name of (productNames || []).slice(0, 2)) {
    const row = matchProduct(name, rows);
    if (!row) continue;
    out.labels.push(row.label);
    if (row.sheet_jpeg) out.refs.push({ base64: Buffer.from(row.sheet_jpeg).toString('base64'), mimeType: 'image/jpeg', name: `${row.label} product sheet`, from: 'sheet' });
    if (engineTakesElements && row.element_id !== '') {
      const e = row.element_id ? (row.elements || []).find(x => x.id === row.element_id) : autoElement(row.elements || []);
      if (e) out.elements.push({ id: e.id, name: e.name, description: e.description, label: row.label });
    }
  }
  return out;
}

async function sheetJpeg(key) {
  const { rows: [r] } = await db.query('SELECT sheet_jpeg FROM swipe_products WHERE key = $1', [String(key)]);
  return r?.sheet_jpeg || null;
}
async function elementThumb(id) {
  const { rows: [r] } = await db.query('SELECT mime, bytes FROM swipe_element_thumbs WHERE id = $1', [String(id)]);
  return r || null;
}

module.exports = { labelOfSheet, matchProduct, elementsFor, autoElement, refresh, list, pickElement, look, sheetJpeg, elementThumb, toJpeg, norm };
