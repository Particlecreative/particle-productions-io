/**
 * Brand kit (Tomer, 29 Nov 2026: "designers hunt for these every day"): per product — packshots, logos, fonts, colour codes
 * and notes — plus the copy rules Captain Caption checks (approved spellings, house rules, the brands). The studio
 * (Editor / Admin) fills in the links; the creative team reads them. Products and their colours come from Monday's
 * product labels, so a new product shows up by itself.
 */
const db = require('../../db');
const monday = require('../monday');
const { getCreativeConfig } = require('../creative/config');

let ready = null;
function ensure() {
  if (!ready) {
    ready = db.query(`CREATE TABLE IF NOT EXISTS studio_brand_kit (brand_id TEXT PRIMARY KEY, kit JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_by TEXT, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`).catch(e => { ready = null; throw e; });
  }
  return ready;
}

const LINK_KEYS = ['packshots', 'logos', 'fonts_link', 'figma', 'guide'];
const clip = (s, n) => String(s ?? '').trim().slice(0, n);
const HEX = /^#[0-9a-f]{6}$/i;
function cleanUrl(u) {
  const s = clip(u, 600);
  if (!s) return '';
  try { const x = new URL(s); return /^https?:$/.test(x.protocol) ? x.toString() : ''; } catch { return ''; }
}
/** One product / the general section, cleaned: links (https only), fonts, colours (#hex), notes. Pure. */
function cleanEntry(e = {}) {
  const links = {};
  for (const k of LINK_KEYS) { const u = cleanUrl(e.links?.[k]); if (u) links[k] = u; }
  const colors = (Array.isArray(e.colors) ? e.colors : []).slice(0, 12)
    .map(c => ({ name: clip(c?.name, 40), hex: HEX.test(String(c?.hex || '').trim()) ? String(c.hex).trim().toLowerCase() : '' }))
    .filter(c => c.hex);
  return { links, fonts: clip(e.fonts, 240), colors, notes: clip(e.notes, 1500) };
}
// ── The assets' Dropbox links and the brand book's guidelines (29 Nov 2026) ────────────────────────────────────────
const SECTIONS = ['logos', 'products', 'motion', 'backgrounds', 'social', 'fonts', 'photos', 'other'];
function cleanSources(list) {
  const { cleanSourceUrl } = require('./brandAssets');
  const seen = new Set();
  const out = [];
  for (const s of (Array.isArray(list) ? list : []).slice(0, 30)) {
    const url = cleanSourceUrl(s?.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push({ url, title: clip(s.title, 80) || 'Dropbox folder', section: SECTIONS.includes(s.section) ? s.section : 'other' });
  }
  return out;
}
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Palette, typefaces, logo rules, taglines, the brand book link. Pure. */
function cleanGuide(g = {}) {
  const palette = (Array.isArray(g.palette) ? g.palette : []).slice(0, 16)
    .map(c => ({ name: clip(c?.name, 40), hex: HEX.test(String(c?.hex || '').trim()) ? String(c.hex).trim().toLowerCase() : '', role: ['primary', 'secondary', 'accent'].includes(c?.role) ? c.role : 'secondary', pantone: clip(c?.pantone, 40), cmyk: clip(c?.cmyk, 30) }))
    .filter(c => c.hex);
  const typefaces = (Array.isArray(g.typefaces) ? g.typefaces : []).slice(0, 6)
    .map(t => ({ name: clip(t?.name, 60), role: clip(t?.role, 40), usage: clip(t?.usage, 160), weights: (Array.isArray(t?.weights) ? t.weights : []).slice(0, 10).map(w => clip(w, 20)).filter(Boolean), link: cleanUrl(t?.link) }))
    .filter(t => t.name);
  const rules = (Array.isArray(g.rules) ? g.rules : []).slice(0, 16).map(r => ({ title: clip(r?.title, 60), text: clip(r?.text, 400) })).filter(r => r.title || r.text);
  const taglines = (Array.isArray(g.taglines) ? g.taglines : []).slice(0, 8).map(t => clip(t, 120)).filter(Boolean);
  const bb = g.brandbook || {};
  const brandbook = { url: cleanUrl(bb.url), title: clip(bb.title, 80), updated: DATE_RE.test(String(bb.updated || '')) ? bb.updated : '' };
  return { palette, typefaces, rules, taglines, brandbook };
}
/** The brand book's essentials (Particle Brand Guidelines, Sep 2025) — what the kit shows until the studio edits it. */
const DEFAULT_GUIDE = cleanGuide({
  palette: [
    { name: 'Dark Blue', hex: '#030b2e', role: 'primary', pantone: 'PANTONE 296 C', cmyk: '100 93 47 68' },
    { name: 'Soft Blue', hex: '#0808f8', role: 'primary', pantone: 'PANTONE 2728 C', cmyk: '93 75 0 0' },
    { name: 'Gray', hex: '#b7b7b7', role: 'primary', pantone: 'PANTONE Cool Gray 4 C', cmyk: '31 23 24 4' },
    { name: 'Light Blue', hex: '#6fcfeb', role: 'secondary', pantone: 'PANTONE 0821 C', cmyk: '55 0 8 0' },
    { name: 'Orange Radiant', hex: '#ff5100', role: 'secondary', pantone: 'PANTONE Orange 021 C', cmyk: '0 78 94 0' },
    { name: 'Soft Purple', hex: '#c19ade', role: 'secondary', pantone: 'PANTONE Violet 0631 C', cmyk: '31 45 0 0' },
  ],
  typefaces: [
    { name: 'Neue Haas Grotesk Display', role: 'Typeface 01 · brand', usage: 'Boxes, branding, marketing, products and print.', weights: ['Thin', 'Light', 'Roman', 'Medium', 'Bold', 'Black'] },
    { name: 'Roboto', role: 'Typeface 02 · digital', usage: 'The website and emails.', weights: ['Thin', 'Light', 'Regular', 'Medium', 'Bold', 'Black'], link: 'https://fonts.google.com/specimen/Roboto' },
  ],
  rules: [
    { title: 'Clear space', text: 'Keep a clear space of X on every side of the logo — X is the height of the “P” in PARTICLE, so it scales with the logo.' },
    { title: 'Minimum size', text: 'Never smaller than 215 px wide on screen or 45 mm in print.' },
    { title: 'Logo variations', text: 'Positive (Dark Blue on white), negative (white on Dark Blue), and white on Soft Blue. Nothing else.' },
    { title: 'Reduced logo', text: 'The “P” — alone or in a circle — is for small spaces: social avatars, favicons, app icons.' },
    { title: 'Graphic element', text: 'The atom shape (two circles and a ring) is the secondary identifier — across social, print and packaging.' },
    { title: 'Visual world', text: '3D shapes and science-led photography — bubbles, glass, liquid — in the brand blues.' },
  ],
  taglines: ['Science-Driven. Effortlessly Refined.', 'Empathise, restore, optimise, harmonise your skin.'],
  brandbook: { title: 'Particle Brand Guidelines', updated: '2025-09-09' },
});

/** The whole kit, cleaned. Pure. */
function cleanKit(kit = {}) {
  const products = {};
  for (const [name, e] of Object.entries(kit.products || {}).slice(0, 80)) {
    const n = clip(name, 80);
    if (n) products[n] = cleanEntry(e);
  }
  return { general: cleanEntry(kit.general || {}), products, sources: cleanSources(kit.sources), guide: kit.guide ? cleanGuide(kit.guide) : null };
}

/** Product labels + colours from the boards' product columns (both boards, deduped). */
async function productsFromMonday(brandId) {
  const config = await getCreativeConfig(brandId);
  const out = new Map();
  for (const b of Object.values(config.boards)) {
    const col = b.columns?.product;
    if (!col) continue;
    const meta = await monday.boardMeta(b.board_id).catch(() => null);
    for (const v of Object.values(meta?.statusMaps?.[col]?.byIndex || {})) {
      const label = String(v?.label || '').trim();
      if (!label || label === '-' || v.deactivated || out.has(label.toLowerCase())) continue;
      out.set(label.toLowerCase(), { name: label, color: v.color || null });
    }
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** What Captain Caption checks copy against — approved spellings, house rules, and the brands he knows. */
async function copyRules() {
  const out = { terms: [], rules: [], brands: [] };
  try {
    const { rows } = await db.query(`SELECT type, title, content, scope FROM captain_brain
      WHERE active AND status = 'approved' AND type IN ('term', 'rule', 'learned') ORDER BY type, id LIMIT 400`);
    for (const r of rows) {
      const brand = r.scope?.brand || null;
      if (r.type === 'term') out.terms.push({ text: clip(r.title, 120), brand });
      else out.rules.push({ text: clip(r.content || r.title, 400), brand });
    }
  } catch { /* no Captain tables yet */ }
  try {
    const cfg = await require('../captain/config').getConfig();
    out.brands = (cfg.brands || []).map(b => ({ name: b.name, about: clip(b.about, 300), site: b.site || null, products: b.products || [] }));
  } catch { /* fine */ }
  return out;
}

async function get(brandId = 'particle') {
  await ensure();
  const [{ rows }, products, copy] = await Promise.all([
    db.query('SELECT kit, updated_by, updated_at FROM studio_brand_kit WHERE brand_id = $1', [brandId]),
    monday.cached(`brandkit:products:${brandId}`, 10 * 60 * 1000, () => productsFromMonday(brandId)).catch(() => []),
    copyRules(),
  ]);
  const kit = cleanKit(rows[0]?.kit || {});
  const guideDefault = !kit.guide;
  if (guideDefault) kit.guide = DEFAULT_GUIDE;
  return { kit, guide_default: guideDefault, updated_by: rows[0]?.updated_by || null, updated_at: rows[0]?.updated_at || null, products, copy };
}

async function save(brandId = 'particle', kit, user) {
  await ensure();
  const clean = cleanKit(kit);
  // A new or changed Dropbox link → index it now (in the background)
  const { rows: prev } = await db.query('SELECT kit FROM studio_brand_kit WHERE brand_id = $1', [brandId]);
  const before = cleanSources(prev[0]?.kit?.sources).map(s => s.url).sort().join('|');
  if (clean.sources.map(s => s.url).sort().join('|') !== before) {
    setImmediate(() => require('./brandAssets').reindex(brandId, clean.sources).catch(e => console.warn('[brand kit] reindex', e.message)));
  }
  await db.query(`INSERT INTO studio_brand_kit (brand_id, kit, updated_by, updated_at) VALUES ($1, $2, $3, NOW())
    ON CONFLICT (brand_id) DO UPDATE SET kit = EXCLUDED.kit, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
  [brandId, JSON.stringify(clean), user?.name || user?.email || null]);
  return get(brandId);
}

module.exports = { get, save, cleanKit, cleanEntry, cleanSources, cleanGuide, DEFAULT_GUIDE, SECTIONS, LINK_KEYS };
