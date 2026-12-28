/**
 * SWIPE 🃏 — settings (one row, swipe_settings) and the Rehearsal / On Air switch.
 *
 * Rehearsal (the default): Figma writes go only to the Captain Caption test file, Monday is read-only, Higgsfield has a
 * hard cap per run. On Air: the real MEDIA files and Monday hand-off. Switching to On Air takes an admin typing ON AIR;
 * the kill switch flips back at once and asks running builds to stop at their next step. Every switch is logged.
 */
const db = require('../../db');
const { ensure } = require('./schema');

const MODES = ['rehearsal', 'on_air'];
const ACCESS = ['admin', 'editor', 'everyone'];

const DEFAULTS = {
  mode: 'rehearsal',
  access: 'admin',                                   // swipe.access — admin (pilot) · editor · everyone
  test_file_key: 'qTzVZh3p4cEXc6OiK24sUY',           // Captain Caption's test file (Rehearsal writes only here)
  design_board: '8036329818',                        // Design Projects 2.0
  trigger_statuses: ['Ready for Swipe'],             // the queue: Design items in these statuses (once the label exists)…
  queue_groups: ['Form Requests'],                   // …and in these groups (where CP's New ticket lands)…
  queue_statuses: ['Pending', 'Ready for Assignment', 'Ready For Assigment'],   // …and these statuses (Tomer, 30 Nov 2026)
  handoff_status: 'Draft Ready',                     // On Air: where a built ticket moves (must not trigger the Captain)
  sizes: { '1200x1200': true, '1080x1350': true, '900x1600': true },
  safe_zones: {                                      // px inside each frame Meta's UI may cover
    '900x1600': { top: 224, bottom: 560, left: 54, right: 54 },
    '1080x1350': { top: 0, bottom: 0, left: 0, right: 0 },
    '1200x1200': { top: 0, bottom: 0, left: 0, right: 0 },
  },
  grid: { padding: 100, pitch: 1300, rowGap: 100 }, // used when a page hasn't been measured yet
  layers: ['Background', 'Product', 'Headline', 'Subhead', 'Body', 'Callouts', 'Badge', 'CTA', 'Logo', 'Legal', 'Safe zone'],
  caps: { higgsfield_per_run: 40, higgsfield_per_day: 400, rehearsal_higgsfield_per_run: 20, claude_usd_per_day: 20 },
  crawl: { hour: 5, tz: 'Asia/Jerusalem', snapshot_scale: 0.25 },
  confidence_min: 0.8,
  creator_fallback: 'SWIPE',
  // Particle Life (Tomer, 28 Dec 2026: "yes build it into swipe"): the studio's own photo look, a Higgsfield Soul 2.0
  // style trained on 18 photos from our hand-made ads. Lifestyle photos use it; problem and product photos don't.
  particle_life: { on: true, name: 'Particle Life', style_id: '61fe879a-25d2-5e5a-9e05-5b975180c5d9' },
};

const merge = (a, b) => {
  const out = { ...a };
  for (const [k, v] of Object.entries(b || {})) out[k] = v && typeof v === 'object' && !Array.isArray(v) && a[k] && typeof a[k] === 'object' && !Array.isArray(a[k]) ? merge(a[k], v) : v;
  return out;
};

async function getConfig() {
  await ensure();
  const { rows } = await db.query('SELECT config, updated_at, updated_by FROM swipe_settings WHERE id = 1');
  return { ...merge(DEFAULTS, rows[0]?.config || {}), updated_at: rows[0]?.updated_at || null, updated_by: rows[0]?.updated_by || null };
}

// Mode changes go through setMode (logged, confirmed) — never through a plain settings save
const EDITABLE = ['access', 'test_file_key', 'trigger_statuses', 'queue_groups', 'queue_statuses', 'handoff_status', 'sizes', 'safe_zones', 'grid', 'layers', 'caps', 'crawl', 'confidence_min', 'creator_fallback', 'engine', 'clean_engine', 'product_sheets_url', 'particle_life'];

/** A picture-engine choice from the picker → { model, params } with only the settings the picker offers. (pure) */
function cleanChoice(v) {
  const model = String(v?.model || '').trim();
  if (!/^[a-z0-9][a-z0-9_.-]{1,60}$/i.test(model)) throw Object.assign(new Error('Pick a picture engine'), { status: 400 });
  const params = {};
  for (const k of ['resolution', 'quality', 'variant', 'mode']) if (v?.params?.[k] != null && String(v.params[k]).length <= 20) params[k] = String(v.params[k]);
  return { model, params };
}

function cleanPatch(patch) {
  const out = {};
  for (const k of EDITABLE) if (patch && k in patch) out[k] = patch[k];
  if ('access' in out && !ACCESS.includes(out.access)) throw Object.assign(new Error('access must be admin, editor or everyone'), { status: 400 });
  if ('test_file_key' in out && !/^[0-9a-zA-Z]{20,64}$/.test(String(out.test_file_key || ''))) throw Object.assign(new Error('That doesn’t look like a Figma file key'), { status: 400 });
  for (const k of ['trigger_statuses', 'queue_groups', 'queue_statuses', 'layers']) if (k in out) out[k] = (Array.isArray(out[k]) ? out[k] : []).map(s => String(s).trim()).filter(Boolean).slice(0, 30);
  if ('handoff_status' in out) out.handoff_status = String(out.handoff_status || '').trim().slice(0, 60);
  if ('confidence_min' in out) out.confidence_min = Math.min(Math.max(Number(out.confidence_min) || 0.8, 0.5), 0.99);
  for (const k of ['engine', 'clean_engine']) if (k in out) out[k] = cleanChoice(out[k]);
  if ('product_sheets_url' in out) {
    const url = out.product_sheets_url ? require('../studio/brandAssets').cleanSourceUrl(out.product_sheets_url) : '';
    if (out.product_sheets_url && !url) throw Object.assign(new Error('That isn’t a Dropbox shared-folder link (dropbox.com/scl/fo/…)'), { status: 400 });
    out.product_sheets_url = url;
  }
  if ('particle_life' in out) {
    const p = out.particle_life || {};
    const id = String(p.style_id ?? '').trim();
    if (id && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw Object.assign(new Error('That isn’t a Higgsfield style id'), { status: 400 });
    out.particle_life = { on: p.on !== false, name: String(p.name || 'Particle Life').trim().slice(0, 40) || 'Particle Life', style_id: id };
  }
  if ('sizes' in out) out.sizes = Object.fromEntries(Object.entries(out.sizes || {}).filter(([k]) => /^\d{3,4}x\d{3,4}$/.test(k)).map(([k, v]) => [k, !!v]));
  return out;
}

async function saveConfig(patch, user) {
  const cur = await getConfig();
  const next = merge(Object.fromEntries(Object.entries(cur).filter(([k]) => !['updated_at', 'updated_by'].includes(k))), cleanPatch(patch));
  next.mode = cur.mode;
  await db.query('UPDATE swipe_settings SET config = $1, updated_at = NOW(), updated_by = $2 WHERE id = 1', [JSON.stringify(next), user?.name || user?.email || null]);
  return getConfig();
}

/**
 * Rehearsal ⇄ On Air. To On Air: confirm must be "ON AIR". The kill switch = setMode('rehearsal', { kill: true }):
 * running builds are asked to stop at their next step.
 */
async function setMode(to, { user, confirm = '', reason = null, kill = false } = {}) {
  if (!MODES.includes(to)) throw Object.assign(new Error('mode must be rehearsal or on_air'), { status: 400 });
  const cur = await getConfig();
  if (to === 'on_air' && String(confirm).trim().toUpperCase() !== 'ON AIR') throw Object.assign(new Error('Type ON AIR to switch to live'), { status: 400 });
  if (cur.mode !== to) {
    const stored = Object.fromEntries(Object.entries(cur).filter(([k]) => !['updated_at', 'updated_by'].includes(k)));
    await db.query('UPDATE swipe_settings SET config = $1, updated_at = NOW(), updated_by = $2 WHERE id = 1', [JSON.stringify({ ...stored, mode: to }), user?.name || null]);
    await db.query('INSERT INTO swipe_switch_log (from_mode, to_mode, admin_id, admin_name, reason) VALUES ($1, $2, $3, $4, $5)',
      [cur.mode, to, user?.id ? String(user.id) : null, user?.name || user?.email || null, kill ? 'kill switch' : (reason || null)]);
  }
  if (kill) {
    await db.query(`UPDATE swipe_runs SET pause_requested = true WHERE status IN ('QUEUED', 'READING', 'DEALING', 'BUILDING', 'CHECKING') AND mode = 'on_air'`);
  }
  return getConfig();
}

async function switchLog(limit = 30) {
  await ensure();
  const { rows } = await db.query('SELECT * FROM swipe_switch_log ORDER BY at DESC LIMIT $1', [limit]);
  return rows;
}

/** Can this signed-in user use Swipe at the current access level? (Admin always.) */
function mayUse(user, cfg) {
  const role = user?.role;
  if (role === 'Admin' || user?.super_admin) return true;
  if (cfg.access === 'editor') return role === 'Editor';
  if (cfg.access === 'everyone') return !!role && role !== 'Accounting';
  return false;
}

module.exports = { DEFAULTS, MODES, ACCESS, getConfig, saveConfig, setMode, switchLog, mayUse, cleanPatch, cleanChoice };
