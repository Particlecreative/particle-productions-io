/**
 * SWIPE 🃏 — picture engines (Tomer, 1 Dec 2026: "pictures engine should be able to choose, and refresh from Higgsfield
 * every day … choose which engine and how many credits it will cost, with Higgsfield's UX/UI, embedded live").
 *
 * The list is Higgsfield's own image-model catalog (models_explore), read once a day by the swipe-worker (and from
 * Backpanel → Pictures → Refresh), filtered to the engines that can draw a 9:16 ad from reference pictures. Each engine
 * carries its price per picture from Higgsfield's estimate (estimate_image_cost — free, nothing is generated); the picker
 * asks for a live price whenever the settings change. New engines show up by themselves, gone ones drop out.
 */
const db = require('../../db');
const { ensure } = require('./schema');

// Engines that accept Higgsfield Elements (<<<element_id>>> in the prompt) — Higgsfield's own list (elements_search docs)
const ELEMENT_MODELS = new Set(['gpt_image_2_6', 'gpt_image_2_6_flare', 'nano_banana_pro', 'nano_banana_2', 'gpt_image_2', 'seedream_v4_5', 'seedream_v5_lite', 'cinematic_studio_2_5']);
// Tools in the catalog that aren't picture engines (upscalers, cut-outs, outpainting, studio-only flows …)
const NOT_ENGINES = /outpaint|topaz|upscale|background_remover|decompose|image_command|realtor|precise_edit|vector|recraft|3d_jutsu|soul_cast|soul_location|_shots$|^image_auto$|^ms_image$|^marketing_studio/;
// The settings the picker offers (the rest keep the engine's default)
const CHOICES = ['resolution', 'quality', 'variant', 'mode'];
const DEFAULT_CHOICE = { model: 'nano_banana_pro', params: { resolution: '2k' } };

const maxRefsOf = (m) => {
  const n = Number(m?.max) || Number(String(m?.description || '').match(/(?:max|at most)\s*(\d{1,2})/i)?.[1]);
  return n > 0 ? Math.min(n, 16) : 14;
};

/** Higgsfield's catalog → the engines Swipe offers. (pure) */
function fromCatalog(items = []) {
  const out = [];
  const names = new Set();
  for (const m of items) {
    if (!m?.id || m.output_type !== 'image' || NOT_ENGINES.test(m.id)) continue;
    if (!m.name || !m.provider_name) continue;                                  // internal entries have neither
    if (!(m.aspect_ratios || []).includes('9:16')) continue;
    if ((m.parameters || []).some(p => p.required === 'required')) continue;    // needs a style / camera id we don't have
    const media = (m.medias || []).find(x => (x.roles || []).some(r => r === 'image_references' || r === 'image'));
    if (!media) continue;                                                       // can't take the product sheet
    if (names.has(m.name)) continue;                                            // the catalog lists a few twice
    names.add(m.name);
    const params = (m.parameters || []).filter(p => CHOICES.includes(p.name) && Array.isArray(p.options) && p.options.length)
      .map(p => ({ name: p.name, options: p.options.map(String), default: p.default != null ? String(p.default) : String(p.options[0]) }));
    const tags = (m.tags || []).filter(t => t !== 'unlim');
    out.push({
      id: m.id, name: m.name, provider: m.provider_name,
      info: {
        description: m.description || '', purpose: m.purpose || '', tags, params,
        ref_role: (media.roles || []).includes('image_references') ? 'image_references' : 'image', max_refs: maxRefsOf(media),
        elements: ELEMENT_MODELS.has(m.id),
        good_text: tags.some(t => /text-rendering|typography/.test(t)),
      },
    });
  }
  return out;
}

/** The settings Swipe sends for an engine: its defaults, 2k when it has it, then the person's picks. (pure) */
function paramsFor(engine, picked = {}) {
  const out = {};
  for (const p of engine?.info?.params || []) {
    let v = p.default;
    if (p.name === 'resolution' && p.options.includes('2k')) v = '2k';
    if (picked[p.name] != null && p.options.includes(String(picked[p.name]))) v = String(picked[p.name]);
    out[p.name] = v;
  }
  return out;
}

/** A saved / sent choice → { model, params } that exists today (falls back to Nano Banana Pro). */
async function resolveChoice(choice) {
  const list = await rows();
  const want = choice?.model || DEFAULT_CHOICE.model;
  const engine = list.find(e => e.id === want && e.available) || list.find(e => e.id === DEFAULT_CHOICE.model);
  if (!engine) return { model: want, params: { ...DEFAULT_CHOICE.params, ...(choice?.params || {}) }, engine: null };
  return { model: engine.id, params: paramsFor(engine, choice?.params || {}), engine };
}

async function rows() {
  await ensure();
  const { rows: r } = await db.query('SELECT * FROM swipe_engines ORDER BY available DESC, name');
  return r.map(e => ({ ...e, credits: e.credits != null ? Number(e.credits) : null }));
}

// ── live prices (Higgsfield's estimate is free; cached a few hours) ──
const quotes = new Map();
async function quote(model, params = {}, { session } = {}) {
  const key = JSON.stringify([model, params]);
  const hit = quotes.get(key);
  if (hit && Date.now() - hit.at < 6 * 3600 * 1000) return hit.credits;
  const hf = require('../higgsfield');
  const s = session || await hf.openSession();
  const r = await hf.callTool(s, 'estimate_image_cost', { params: { model, aspect_ratio: '9:16', ...params, use_unlim: false } });
  const credits = r?.cost?.credits_exact ?? r?.cost?.credits ?? null;
  if (credits != null) {
    quotes.set(key, { at: Date.now(), credits: Number(credits) });
    if (quotes.size > 500) quotes.delete(quotes.keys().next().value);
  }
  return credits != null ? Number(credits) : null;
}

async function setMeta(meta) {
  await ensure();
  await db.query(`UPDATE swipe_settings SET config = jsonb_set(config, '{engines_meta}', $1::jsonb) WHERE id = 1`, [JSON.stringify(meta)]);
}

/** The daily read: catalog → engines (with prices) → swipe_engines; the plan's balance too. */
async function refresh({ by = 'nightly' } = {}) {
  await ensure();
  const hf = require('../higgsfield');
  const session = await hf.openSession();
  const items = [];
  let after;
  for (let page = 0; page < 5; page++) {
    const r = await hf.callTool(session, 'models_explore', { action: 'list', type: 'image', limit: 100, ...(after ? { after } : {}) });
    items.push(...(r.items || []));
    after = r.next_page_token;
    if (!r.has_more || !after) break;
  }
  const engines = fromCatalog(items);
  if (!engines.length) throw new Error('Higgsfield’s catalog came back empty — kept yesterday’s engines');
  // prices, four at a time
  for (let i = 0; i < engines.length; i += 4) {
    await Promise.all(engines.slice(i, i + 4).map(async (e) => {
      e.credits = await quote(e.id, paramsFor(e), { session }).catch(() => null);
    }));
  }
  const { rows: before } = await db.query('SELECT id, available FROM swipe_engines');
  const had = new Set(before.filter(b => b.available).map(b => b.id));
  for (const e of engines) {
    await db.query(`INSERT INTO swipe_engines (id, name, provider, info, credits, available, last_seen) VALUES ($1, $2, $3, $4, $5, TRUE, NOW())
      ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, provider = EXCLUDED.provider, info = EXCLUDED.info, credits = EXCLUDED.credits, available = TRUE, last_seen = NOW()`,
    [e.id, e.name, e.provider, JSON.stringify(e.info), e.credits]);
  }
  const ids = engines.map(e => e.id);
  await db.query('UPDATE swipe_engines SET available = FALSE WHERE NOT (id = ANY($1::text[]))', [ids]);
  let balance = null;
  try { const b = await hf.callTool(session, 'balance', {}); balance = { credits: b.credits ?? null, plan: b.subscription_plan_type || null }; } catch { /* the list still counts */ }
  const meta = {
    refreshed_at: new Date().toISOString(), by, count: engines.length, balance,
    added: before.length ? ids.filter(id => !had.has(id)) : [], gone: [...had].filter(id => !ids.includes(id)),
  };
  await setMeta(meta);
  return meta;
}

/** What the picker shows: the engines (new ones flagged), the default choice, the plan's credits. */
async function list(cfg) {
  const all = await rows();
  const fortnight = Date.now() - 14 * 24 * 3600 * 1000;
  const { rows: [{ oldest } = {}] } = await db.query('SELECT MIN(first_seen) AS oldest FROM swipe_engines').catch(() => ({ rows: [{}] }));
  const firstRead = oldest ? new Date(oldest).getTime() : Date.now();
  return {
    engines: all.filter(e => e.available).map(e => ({
      id: e.id, name: e.name, provider: e.provider, credits: e.credits, ...e.info,
      new: new Date(e.first_seen).getTime() > Math.max(fortnight, firstRead + 3600 * 1000),
    })),
    choice: cfg?.engine?.model ? cfg.engine : DEFAULT_CHOICE,
    clean_choice: cfg?.clean_engine?.model ? cfg.clean_engine : DEFAULT_CHOICE,
    meta: cfg?.engines_meta || null,
  };
}

module.exports = { fromCatalog, paramsFor, resolveChoice, quote, refresh, list, rows, ELEMENT_MODELS, DEFAULT_CHOICE, NOT_ENGINES };
