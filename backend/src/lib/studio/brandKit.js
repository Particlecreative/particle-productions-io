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
/** The whole kit, cleaned. Pure. */
function cleanKit(kit = {}) {
  const products = {};
  for (const [name, e] of Object.entries(kit.products || {}).slice(0, 80)) {
    const n = clip(name, 80);
    if (n) products[n] = cleanEntry(e);
  }
  return { general: cleanEntry(kit.general || {}), products };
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
  return { kit: cleanKit(rows[0]?.kit || {}), updated_by: rows[0]?.updated_by || null, updated_at: rows[0]?.updated_at || null, products, copy };
}

async function save(brandId = 'particle', kit, user) {
  await ensure();
  const clean = cleanKit(kit);
  await db.query(`INSERT INTO studio_brand_kit (brand_id, kit, updated_by, updated_at) VALUES ($1, $2, $3, NOW())
    ON CONFLICT (brand_id) DO UPDATE SET kit = EXCLUDED.kit, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
  [brandId, JSON.stringify(clean), user?.name || user?.email || null]);
  return get(brandId);
}

module.exports = { get, save, cleanKit, cleanEntry, LINK_KEYS };
