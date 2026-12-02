/**
 * Scripts — day-to-day use (Tomer, 1 Dec 2026: the module "looks a bit old" · "do all").
 *  - Home cards: one light row per script — first frame, status, product, production, owner, comments, length, Shoot
 *    Mode progress, results — without sending any script's scenes (45+ scripts).
 *  - On set: a tick per shot, kept in scripts.set_ticks ({ [shotId]: { done, at, by } }) — apart from scripts.shoot,
 *    so a save from the Shoot Mode board (which sends its whole shot list) can never wipe the crew's ticks. Ticks are
 *    last-write-wins by the time they were made on the phone, so a queued tick sent late never undoes a newer one.
 *  - Hand-off when approved: scripts.handoff ({ monday_item_id, monday_item_name, handed_off_at, by, log: [] }).
 *  - Results: scripts.ad_links — the script linked to Meta creatives (On Air · AfterLife) and TV spot codes (On Air ·
 *    TV), each with the last numbers seen, so a card still shows them after the creative leaves On Air's 14-day window.
 * Pure helpers are exported for backend/test/scriptsHome.test.js.
 */
const db = require('../db');

const STATUSES = ['draft', 'review', 'approved', 'production', 'archived'];
const SHOT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const URL_OK = /^(https?:\/\/|\/[^/])/;   // http(s) or a same-site path — never data: (a failed upload can leave one)

let ensured = null;
function ensure() {
  ensured ||= db.query(`ALTER TABLE scripts
      ADD COLUMN IF NOT EXISTS shoot JSONB,
      ADD COLUMN IF NOT EXISTS set_ticks JSONB,
      ADD COLUMN IF NOT EXISTS handoff JSONB,
      ADD COLUMN IF NOT EXISTS ad_links JSONB`).catch((e) => { ensured = null; throw e; });
  return ensured;
}

// ── the cards ───────────────────────────────────────────────────────────────
const ARR = (expr) => `CASE WHEN jsonb_typeof(${expr}) = 'array' THEN ${expr} ELSE '[]'::jsonb END`;
const VO_WORDS = `COALESCE(array_length(regexp_split_to_array(NULLIF(btrim(regexp_replace(COALESCE(sc->>'what_we_hear', ''), '<[^>]*>|\\[[^\\]]*\\]|\\([^)]*\\)|&nbsp;', ' ', 'g')), ''), '\\s+'), 1), 0)`;

/** One light row per script: no scenes, no shot list — counts, the first picture and the timing only. */
function listSql(where) {
  return `
SELECT s.id, s.title, s.status, s.production_id, s.created_by, s.created_by_name, s.created_at, s.updated_at,
       p.project_name, p.product_type,
       jsonb_array_length(${ARR('s.scenes')}) AS scene_count,
       (SELECT COUNT(*)::int FROM script_comments sc WHERE sc.script_id = s.id AND sc.status = 'open') AS open_comments,
       (SELECT img->>'url'
          FROM jsonb_array_elements(${ARR('s.scenes')}) WITH ORDINALITY AS t(sc, ord)
          CROSS JOIN LATERAL jsonb_array_elements(${ARR("sc->'images'")}) WITH ORDINALITY AS i(img, iord)
         WHERE COALESCE(img->>'url', '') ~ '^(https?://|/[^/])'
         ORDER BY ord, iord LIMIT 1) AS scene_frame,
       (SELECT COALESCE(jsonb_agg(jsonb_build_array(COALESCE(sc->>'duration', ''), ${VO_WORDS}) ORDER BY ord), '[]'::jsonb)
          FROM jsonb_array_elements(${ARR('s.scenes')}) WITH ORDINALITY AS t(sc, ord)) AS scene_timing,
       CASE WHEN jsonb_typeof(s.shoot->'shots') = 'array' THEN (
         SELECT jsonb_build_object(
           'shots', COUNT(*),
           'drawn', COUNT(*) FILTER (WHERE COALESCE(x->'frame'->>'url', '') <> ''),
           'done', COUNT(*) FILTER (WHERE s.set_ticks->(x->>'id')->'done' = 'true'::jsonb),
           'seconds', COALESCE(SUM(CASE WHEN x->>'duration' ~ '^[0-9]+(\\.[0-9]+)?$' THEN (x->>'duration')::numeric ELSE 0 END), 0),
           'frame', (array_agg(x->'frame'->>'url' ORDER BY ord) FILTER (WHERE COALESCE(x->'frame'->>'url', '') ~ '^(https?://|/[^/])'))[1])
           FROM jsonb_array_elements(s.shoot->'shots') WITH ORDINALITY AS t(x, ord) WHERE jsonb_typeof(x) = 'object') END AS shoot_counts,
       s.shoot->>'status' AS shoot_status, s.shoot->>'product' AS shoot_product, s.shoot->'enabled' AS shoot_enabled,
       jsonb_array_length(${ARR("s.shoot->'setups'")}) AS setup_count,
       s.handoff->>'handed_off_at' AS handed_off_at,
       s.ad_links
  FROM scripts s LEFT JOIN productions p ON p.id = s.production_id
  ${where}
 ORDER BY s.updated_at DESC NULLS LAST`;
}

/** A scene's seconds from [duration text, VO words] — the same rule as src/lib/sceneText.js sceneSeconds. (pure) */
function sceneSeconds([duration, words] = [], fallback = 4) {
  const d = String(duration || '').trim();
  let m;
  if ((m = d.match(/^(\d+):(\d{1,2})\s*[-–—to]+\s*(\d+):(\d{1,2})$/i))) {
    const s = (+m[3] * 60 + +m[4]) - (+m[1] * 60 + +m[2]);
    if (s > 0) return s;
  }
  if ((m = d.match(/^(\d+):(\d{2})$/))) return +m[1] * 60 + +m[2] || fallback;
  if ((m = d.match(/^(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds?)?$/i))) return +m[1] || fallback;
  const w = Number(words) || 0;
  return w ? Math.max(2, Math.round((w / 130) * 60)) : fallback;
}

const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const normStatus = (s) => (STATUSES.includes(s) ? s : 'draft');

/** The results line on a card: total spend, return and whether anything is still live. (pure) */
function summarizeResults(links) {
  const list = (Array.isArray(links) ? links : []).filter(l => l && l.kind && l.ref);
  if (!list.length) return null;
  let spend = 0, revenue = 0, orders = 0, have = false, live = false, at = null;
  for (const l of list) {
    const s = l.snapshot || {};
    if (num(s.spend) != null) { spend += num(s.spend); have = true; }
    if (num(s.revenue) != null) revenue += num(s.revenue);
    else if (num(s.spend) != null && num(s.roas) != null) revenue += num(s.spend) * num(s.roas);
    if (num(s.orders) != null) orders += num(s.orders);
    if (s.live) live = true;
    if (l.snapshot_at && (!at || l.snapshot_at > at)) at = l.snapshot_at;
  }
  const kinds = [...new Set(list.map(l => l.kind))].sort();
  return {
    count: list.length, kinds, live, at,
    spend: have ? Math.round(spend * 100) / 100 : null,
    revenue: have ? Math.round(revenue * 100) / 100 : null,
    roas: have && spend > 0 ? Math.round((revenue / spend) * 100) / 100 : null,
    cpo: orders > 0 && have ? Math.round((spend / orders) * 100) / 100 : null,
  };
}

/** A list row → what a card shows. (pure) */
function shapeCard(row, { userId = null } = {}) {
  const sc = row.shoot_counts || null;
  const sceneSecs = (Array.isArray(row.scene_timing) ? row.scene_timing : []).reduce((a, t) => a + sceneSeconds(t), 0);
  const shotSecs = sc ? Number(sc.seconds) || 0 : 0;
  const product = row.shoot_product || (Array.isArray(row.product_type) ? row.product_type.find(Boolean) : row.product_type) || null;
  const frame = [row.scene_frame, sc?.frame].find(u => u && URL_OK.test(u)) || null;
  return {
    id: row.id,
    title: row.title || 'Untitled Script',
    status: normStatus(row.status),
    production_id: row.production_id || null,
    project_name: row.project_name || null,
    product,
    owner: row.created_by_name || null,
    owner_id: row.created_by || null,
    mine: !!userId && !!row.created_by && String(row.created_by) === String(userId),
    created_at: row.created_at || null,
    updated_at: row.updated_at || row.created_at || null,
    open_comments: Number(row.open_comments) || 0,
    scene_count: Number(row.scene_count) || 0,
    seconds: Math.round(shotSecs > 0 ? shotSecs : sceneSecs),
    frame,
    shoot: sc && Number(sc.shots) > 0 ? {
      status: row.shoot_status || null,
      shots: Number(sc.shots) || 0,
      drawn: Number(sc.drawn) || 0,
      done: Number(sc.done) || 0,
      setups: Number(row.setup_count) || 0,
    } : (row.shoot_status ? { status: row.shoot_status, shots: 0, drawn: 0, done: 0, setups: 0 } : null),
    handed_off_at: row.handed_off_at || null,
    results: summarizeResults(row.ad_links),
  };
}

// ── on set ──────────────────────────────────────────────────────────────────
const iso = (v) => { const t = Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString() : null; };

/**
 * Ticks from a phone, merged into what's saved. Last write wins by the time the tick was made (`at`, the phone's clock,
 * never more than 2 minutes ahead of the server's), so a tick queued offline and sent late never undoes a newer one.
 * shotIds (a Set) drops ticks for shots that no longer exist. → { ticks, applied: [shotId] } (pure)
 */
function mergeTicks(current, incoming, { by = null, now = new Date().toISOString(), shotIds = null } = {}) {
  const out = current && typeof current === 'object' && !Array.isArray(current) ? { ...current } : {};
  const applied = [];
  const cap = Date.parse(now) + 2 * 60 * 1000;
  for (const t of (Array.isArray(incoming) ? incoming : []).slice(0, 300)) {
    const id = String(t?.shot_id ?? '');
    if (!SHOT_ID_RE.test(id)) continue;
    if (shotIds && !shotIds.has(id)) continue;
    let at = iso(t.at) || now;
    if (Date.parse(at) > cap) at = now;
    const have = out[id];
    if (have?.at && have.at > at) continue;
    out[id] = { done: !!t.done, at, ...(by ? { by: String(by).slice(0, 80) } : {}) };
    applied.push(id);
  }
  return { ticks: out, applied };
}

const SHOT_FIELDS = ['id', 'order', 'scene_id', 'code', 'size', 'angle', 'move', 'lens', 'action', 'audio', 'super', 'duration', 'cast', 'props', 'wardrobe', 'setup', 'product', 'notes'];

/** What the on-set page needs: the plan without the picture prompts, and the ticks. (pure) */
function setView(row) {
  const shoot = row.shoot && typeof row.shoot === 'object' ? row.shoot : {};
  const shots = (Array.isArray(shoot.shots) ? shoot.shots : []).filter(s => s && s.id).map((s, i) => {
    const o = {};
    for (const k of SHOT_FIELDS) if (s[k] !== undefined) o[k] = s[k];
    if (o.order == null) o.order = i;
    const url = s.frame?.url;
    o.frame = url && (URL_OK.test(url) || /^data:image\//.test(url)) ? { url } : null;
    return o;
  });
  return {
    script: { id: row.id, title: row.title, status: normStatus(row.status), production_id: row.production_id || null, project_name: row.project_name || null },
    shoot: {
      enabled: !!shots.length || shoot.enabled === true,
      status: shoot.status || null,
      style: shoot.style || null,
      aspect: shoot.aspect || null,
      product: shoot.product || null,
      cast: Array.isArray(shoot.cast) ? shoot.cast : [],
      setups: Array.isArray(shoot.setups) ? shoot.setups : [],
      shots,
    },
    ticks: row.set_ticks && typeof row.set_ticks === 'object' ? row.set_ticks : {},
  };
}

// ── hand-off ────────────────────────────────────────────────────────────────
/** A Monday item from a pasted link ("…/pulses/123…") or the bare id. (pure) */
function parseMondayItem(input) {
  const s = String(input ?? '').trim();
  let m;
  if ((m = s.match(/\/pulses\/(\d{5,15})(?:\D|$)/))) return m[1];
  if ((m = s.match(/[?&]itemId=(\d{5,15})(?:\D|$)/i))) return m[1];
  if ((m = s.match(/^#?(\d{5,15})$/))) return m[1];
  return null;
}

const fmtSecs = (s) => { s = Math.round(Number(s) || 0); const m = Math.floor(s / 60); return m ? `${m}:${String(s % 60).padStart(2, '0')}` : `${s}s`; };
const fmtMins = (m) => { m = Math.round(Number(m) || 0); const h = Math.floor(m / 60); return h ? `${h}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m}m`; };
const oneLine = (s, max = 120) => { const t = String(s || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t; };

/**
 * The hand-off text — the production note and the Monday update say the same thing. Plain text, under 4,500
 * characters (Monday takes 5,000). card = shapeCard(row); shoot = scripts.shoot. (pure)
 */
function handoffSummary({ card, shoot = null, origin = '', note = '' }) {
  const lines = [];
  lines.push(`Script approved → in production: "${oneLine(card.title, 140)}"`);
  if (card.project_name || card.production_id) lines.push(`Production: ${[card.project_name, card.production_id ? `(${card.production_id})` : ''].filter(Boolean).join(' ')}`);
  if (card.product) lines.push(`Product: ${card.product}`);
  lines.push(`Length: ~${fmtSecs(card.seconds)} · ${card.scene_count} scene${card.scene_count === 1 ? '' : 's'}`);
  const shots = Array.isArray(shoot?.shots) ? shoot.shots : [];
  const setups = Array.isArray(shoot?.setups) ? shoot.setups : [];
  if (shots.length) {
    const mins = setups.reduce((a, s) => a + (Number(s.minutes) || 0), 0);
    lines.push('', `Shoot plan: ${shots.length} shot${shots.length === 1 ? '' : 's'}${setups.length ? ` in ${setups.length} set-up${setups.length === 1 ? '' : 's'}` : ''}${mins ? ` (~${fmtMins(mins)})` : ''}`);
    for (const su of setups.slice(0, 12)) {
      const n = shots.filter(s => s.setup === su.id).length;
      lines.push(`  ${su.id} · ${oneLine(su.location, 60) || 'Set-up'} — ${n} shot${n === 1 ? '' : 's'}${su.minutes ? `, ~${fmtMins(su.minutes)}` : ''}`);
    }
    const cast = Array.isArray(shoot?.cast) ? shoot.cast : [];
    if (cast.length) lines.push(`Cast: ${cast.slice(0, 8).map(c => oneLine(c.name, 40)).filter(Boolean).join(', ')}`);
  }
  if (note && String(note).trim()) lines.push('', oneLine(note, 600));
  if (origin) {
    lines.push('', `Script: ${origin}/scripts?script_id=${card.id}`);
    if (shots.length) lines.push(`Shot list on set: ${origin}/scripts/${card.id}/set`);
  }
  const text = lines.join('\n');
  return text.length > 4500 ? `${text.slice(0, 4499)}…` : text;
}

/** One line in the hand-off log (newest first, at most 30). (pure) */
function logEntry(handoff, step, { by = null, detail = null, now = new Date().toISOString() } = {}) {
  const h = handoff && typeof handoff === 'object' ? { ...handoff } : {};
  h.log = [{ step, at: now, ...(by ? { by } : {}), ...(detail ? { detail: String(detail).slice(0, 300) } : {}) }, ...(Array.isArray(h.log) ? h.log : [])].slice(0, 30);
  return h;
}

// ── results ─────────────────────────────────────────────────────────────────
const r2 = (n) => (n == null ? null : Math.round(n * 100) / 100);

/** A Meta creative from On Air (AfterLife) → the numbers a script keeps. (pure) */
function metaSnapshot(c = {}) {
  const life = c.lifetime || {}, d7 = c.d7 || {}, d28 = c.d28 || {};
  const spend = num(life.spend) ?? num(d28.spend) ?? num(d7.spend);
  const roas = num(life.roas) ?? num(d28.roas) ?? num(d7.roas);
  const revenue = num(life.revenue) ?? (spend != null && roas != null ? spend * roas : null);
  return {
    label: c.label || null, product: c.product || null, campaign: c.campaign || null, format: c.format || null,
    live: !!c.live, spend: r2(spend), revenue: r2(revenue), roas: r2(roas),
    spend_7: r2(num(d7.spend)), roas_7: r2(num(d7.roas)), cpa: r2(num(d28.cpa)), purchases: num(d28.purchases) ?? num(d7.purchases),
    first_spend: c.first_spend || null, last_spend: c.last_spend || null,
  };
}

/** A TV code's totals (rows summed from Particle Brain / the agency's airings) → the numbers a script keeps. (pure) */
function tvSnapshot(r = {}, { today = new Date().toISOString().slice(0, 10) } = {}) {
  const spend = num(r.spend), orders = num(r.orders), revenue = num(r.revenue);
  const last = r.last ? String(r.last).slice(0, 10) : null;
  const cutoff = new Date(Date.parse(`${today}T12:00:00Z`) - 8 * 86400000).toISOString().slice(0, 10);
  return {
    label: r.name || null, product: r.product || null,
    spend: r2(spend), orders, revenue: r2(revenue),
    roas: spend ? r2(revenue / spend) : null,          // MER on On Air · TV (revenue ÷ spend)
    cpo: orders ? r2(spend / orders) : null,
    spend_7: r2(num(r.spend_7)), first: r.first ? String(r.first).slice(0, 10) : null, last,
    live: !!last && last >= cutoff,
  };
}

/** Meta creatives matching what was typed (every word somewhere in the label / product / campaign). (pure) */
function searchMeta(creatives, q, { limit = 20 } = {}) {
  const words = String(q || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/\s+/).filter(Boolean);
  const hay = (c) => `${c.label || ''} ${c.product || ''} ${c.campaign || ''} ${c.maker || ''}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  return (Array.isArray(creatives) ? creatives : [])
    .filter(c => (c.key || c.ad_id) && words.every(w => hay(c).includes(w)))
    .sort((a, b) => Number(!!b.live) - Number(!!a.live) || (num(b.d7?.spend) || 0) - (num(a.d7?.spend) || 0))
    .slice(0, limit)
    .map(c => ({ kind: 'meta', ref: String(c.key || c.ad_id), label: c.label || 'Creative', product: c.product || null, campaign: c.campaign || null, format: c.format || null, live: !!c.live, thumb: c.thumb || null, snapshot: metaSnapshot(c) }));
}

/** Add / replace a link (same kind + ref → one entry). (pure) */
function upsertLink(links, link) {
  const list = Array.isArray(links) ? links.filter(l => !(l.kind === link.kind && l.ref === link.ref)) : [];
  return [...list, link].slice(-40);
}

module.exports = {
  STATUSES, ensure, listSql, sceneSeconds, summarizeResults, shapeCard, mergeTicks, setView,
  parseMondayItem, handoffSummary, logEntry, metaSnapshot, tvSnapshot, searchMeta, upsertLink, normStatus,
};
