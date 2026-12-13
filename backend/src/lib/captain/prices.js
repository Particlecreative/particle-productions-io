/**
 * Captain Caption — prices on sale ads, judged by code against Particle's price sheet (Tomer, 13 Dec 2026: "for any
 * sales campaign, based on the % of sale, check the prices" · the strike-through campaigns: "the prices should be aligned").
 *
 * The sheet: a link-shared Google Sheet whose URL lives in captain_config.price_list.url (the repo is public — never here).
 *   Category, Product, Price, 25% Off, Original Price, Subscription, Notes
 * For one product at P% off:
 *   was  (struck through, or the higher price of a pair): Price, or Original Price (a bundle's compare-at)
 *   now  Price × (1 − P%) in exact cents ($51.75) or whole dollars rounded the normal way ($52) — both pass (Tomer,
 *        13 Dec 2026: the briefs round, the sheet has cents) — or the Subscription price
 *   save "Save $17" / "$17 off": Price − sale, exact or whole dollars
 *   a struck-through price that's the sale price, any other amount, or a % that isn't the sale's ("30% OFF" in a 25%
 *   sale, when the brief names the %) → must fix.
 * Everything here is pure except loadPriceList (the sheet, cached; last good copy in the DB).
 */
const db = require('../../db');

// ── the sheet ────────────────────────────────────────────────────────────────
/** CSV text → rows of cells (quotes, "" escapes, CRLF). Pure. */
function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  const s = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => String(x).trim()));
}

const money = (v) => { const n = Number(String(v ?? '').replace(/[$,\s]/g, '')); return String(v ?? '').trim() && Number.isFinite(n) && n > 0 ? n : null; };

/** The price sheet (CSV) → [{ name, category, price, sale25, original, subscription, notes }]. Columns found by header. Pure. */
function parseSheet(csv) {
  const rows = parseCsv(csv);
  const head = (rows[0] || []).map(h => String(h).trim().toLowerCase());
  const col = (re) => head.findIndex(h => re.test(h));
  const c = { cat: col(/^category/), name: col(/^product/), price: col(/^price$|^price\b/), sale: col(/%\s*off/), orig: col(/original|compare/), sub: col(/subscri/), notes: col(/^notes?/) };
  if (c.name < 0 || c.price < 0) return [];
  return rows.slice(1).map(r => ({
    name: String(r[c.name] || '').trim(), category: c.cat >= 0 ? String(r[c.cat] || '').trim() || null : null,
    price: money(r[c.price]), sale25: c.sale >= 0 ? money(r[c.sale]) : null, original: c.orig >= 0 ? money(r[c.orig]) : null,
    subscription: c.sub >= 0 ? money(r[c.sub]) : null, notes: c.notes >= 0 ? String(r[c.notes] || '').trim() || null : null,
  })).filter(p => p.name && p.price);
}

// ── product names ────────────────────────────────────────────────────────────
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const compact = (s) => norm(s).replace(/ /g, '');

// Monday's product names (and what the team writes) → the sheet's product names
const ALIASES = {
  shampoo: 'Hair Thickening Shampoo', thickeningshampoo: 'Hair Thickening Shampoo',
  antigrayserum: 'Anti-Gray Serum', antigreyserum: 'Anti-Gray Serum', grayserum: 'Anti-Gray Serum',
  shavinggel: 'Anti-Aging Shaving Gel', antiagingshavinggel: 'Anti-Aging Shaving Gel',
  deodorant: 'Gravité Deodorant', gravite: 'Gravité Cologne', cologne: 'Gravité Cologne', gravitecologne: 'Gravité Cologne',
  eyebagkillerset: 'Eyebag-Killer Set', eyebagkiller: 'Eyebag-Killer Set',
  neoroot: 'NeoRoot Hair Renewal System', neoroothairrenewal: 'NeoRoot Hair Renewal System',
  sunscreen: 'Invisible Sunscreen', eyecream: 'Instant Eye Firming Cream', eyefirmingcream: 'Instant Eye Firming Cream',
  abcream: 'Ab Firming Cream', scargel: 'Scar Gel', facecream: 'Face Cream', handcream: 'Hand Cream', neckcream: 'Neck Cream',
};
const NOT_A_PRODUCT = new Set(['', 'multipleproducts', 'notaproducttask', 'testproduct', 'other', 'none']);

/** A product name (Monday's dropdown, a ticket name's first part) → its sheet row, or null when unknown / ambiguous. Pure. */
function productFor(name, list) {
  const k = compact(name);
  if (!k || NOT_A_PRODUCT.has(k) || !list?.length) return null;
  const exact = list.find(p => compact(p.name) === k);
  if (exact) return exact;
  if (ALIASES[k]) return list.find(p => compact(p.name) === compact(ALIASES[k])) || null;
  if (k.length < 5) return null;
  const hits = list.filter(p => compact(p.name).includes(k) || k.includes(compact(p.name)));
  if (hits.length === 1) return hits[0];
  // "Gravite Bundle Holiday" → the longest sheet name inside it
  const inside = hits.filter(p => k.includes(compact(p.name))).sort((a, b) => compact(b.name).length - compact(a.name).length);
  return inside.length && (inside.length === 1 || compact(inside[0].name).length > compact(inside[1].name).length) ? inside[0] : null;
}

// the short names the team writes in an ad ("the shampoo", "Gravité") → the sheet's product
const ALIAS_WORDS = {
  shampoo: 'Hair Thickening Shampoo', 'anti gray serum': 'Anti-Gray Serum', 'anti grey serum': 'Anti-Gray Serum', 'shaving gel': 'Anti-Aging Shaving Gel',
  deodorant: 'Gravité Deodorant', gravite: 'Gravité Cologne', cologne: 'Gravité Cologne', 'eye bag killer set': 'Eyebag-Killer Set', 'eyebag killer': 'Eyebag-Killer Set',
  neoroot: 'NeoRoot Hair Renewal System', sunscreen: 'Invisible Sunscreen', 'eye cream': 'Instant Eye Firming Cream',
};

/** The sheet products named in a piece of text (longest names first, each span used once). Pure. */
function productsNamedIn(text, list) {
  let hay = ` ${norm(text)} `;
  const byName = (n) => (list || []).find(x => compact(x.name) === compact(n));
  const cands = [
    ...(list || []).map(p => ({ p, n: norm(p.name) })),
    ...Object.entries(ALIAS_WORDS).map(([n, target]) => ({ p: byName(target), n })),
  ].filter(c => c.p && c.n).sort((a, b) => b.n.length - a.n.length);
  const out = [];
  for (const c of cands) {
    if (!hay.includes(` ${c.n} `)) continue;
    hay = hay.split(` ${c.n} `).join(' · ');
    if (!out.includes(c.p)) out.push(c.p);
  }
  return out;
}

// ── amounts and the sale % ───────────────────────────────────────────────────
const NOT_A_PRICE_RE = /\b(?:over|above|orders? (?:of|over)|free shipping|minimum|min\.?|worth|value[ds]?|up to)\s*$/i;
const SAVE_BEFORE_RE = /\b(?:save|saving|savings|you save|get)\s*(?:an?\s+)?(?:extra\s+)?$/i;
const OFF_AFTER_RE = /^\s*(?:off|discount|savings?)\b/i;

/** Money in a text → [{ raw, value, at, cents, save }]; "Free shipping over $50" is not a price. Pure. */
function amounts(text) {
  const s = String(text || '');
  const out = [];
  for (const m of s.matchAll(/\$\s?(\d{1,5}(?:,\d{3})*(?:\.\d{1,2})?)(?![\d.])/g)) {
    const before = s.slice(Math.max(0, m.index - 24), m.index), after = s.slice(m.index + m[0].length, m.index + m[0].length + 14);
    if (NOT_A_PRICE_RE.test(before)) continue;
    out.push({ raw: m[0], value: Number(m[1].replace(/,/g, '')), at: m.index, cents: /\.\d/.test(m[1]), save: SAVE_BEFORE_RE.test(before) || OFF_AFTER_RE.test(after) });
  }
  return out;
}

/** "25% OFF", "save 25%", "Saving 25%", "25% sitewide" → [{ raw, value }] — a discount, not "97% of men". Pure. */
function discounts(text) {
  const s = String(text || '');
  const out = [];
  const add = (raw, v) => { const n = Number(v); if (n > 0 && n < 100 && !out.some(x => x.value === n && x.raw === raw)) out.push({ raw, value: n }); };
  for (const m of s.matchAll(/(\d{1,2})\s?%\s*(?:off|discount|sitewide|site-wide|everything)\b/gi)) add(m[0], m[1]);
  for (const m of s.matchAll(/\b(?:save|saving|savings of|get|take|extra)\s+(?:an?\s+)?(?:extra\s+)?(?:up to\s+)?(\d{1,2})\s?%/gi)) add(m[0], m[1]);
  return out;
}

/** The sale % of a ticket: the % its brief names most often; else a sale code's number (NEWYEAR25 → 25). Pure. */
function saleOf(texts) {
  const counts = new Map();
  for (const t of texts || []) for (const d of discounts(t)) counts.set(d.value, (counts.get(d.value) || 0) + 1);
  if (counts.size) return [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
  for (const t of texts || []) {
    const m = String(t || '').match(/\b(?:code\s+)?[A-Z]{4,}(\d{2})\b/);
    if (m && /\bcode\b/i.test(t) && Number(m[1]) > 0 && Number(m[1]) < 90) return Number(m[1]);
  }
  return null;
}

const fmt = (n) => (Math.round(n * 100) % 100 === 0 ? `$${Math.round(n)}` : `$${n.toFixed(2)}`);
const near = (a, b) => Math.abs(a - b) < 0.005;
const round2 = (n) => Math.round(n * 100) / 100;

/** One product at pct% off → the prices that pass, by role. Pure. */
function allowedFor(p, pct) {
  const was = [p.price, p.original].filter(Boolean);
  const now = [], save = [];
  if (pct) {
    const exact = p.sale25 && pct === 25 ? p.sale25 : round2(p.price * (100 - pct) / 100);
    now.push(exact, Math.round(exact));
    const off = round2(p.price - exact);
    save.push(off, Math.round(off), Math.round(p.price) - Math.round(exact));
  }
  if (p.subscription) now.push(p.subscription);
  return { was, now, save, exact_sale: pct ? now[0] : null };
}

/** How a product's prices read in a note: "Face Cream: $69 · 25% off = $51.75 ($52)". Pure. */
function ruleText(p, pct) {
  const a = allowedFor(p, pct);
  const parts = [`${p.name}: ${fmt(p.price)}${p.original ? ` (compare-at ${fmt(p.original)})` : ''}`];
  if (pct) parts.push(`${pct}% off = ${fmt(a.exact_sale)}${near(a.exact_sale, Math.round(a.exact_sale)) ? '' : ` (${fmt(Math.round(a.exact_sale))})`}`);
  if (p.subscription) parts.push(`subscription ${fmt(p.subscription)}`);
  return parts.join(' · ');
}

/**
 * Judge the prices in one group of text (a Figma frame, or what's on screen at the same moment of a video).
 *   pieces: [{ id, text, struck: [crossed-out text] }] · products: the sheet rows this group is about
 *   struckKnown: false when the reading can't tell crossed-out text (an older video read) — then the higher price of a
 *   pair is taken as the "was" price
 *   pctFromBrief: the % came from the brief (so a different % in the ad is wrong)
 * → issues [{ piece_id, found, fix, type: 'price', severity, note, rule }]. Pure.
 */
function judge({ pieces, products, pct = null, struckKnown = true, pctFromBrief = false }) {
  const issues = [];
  if (!products?.length) return issues;
  const sets = products.map(p => ({ p, a: allowedFor(p, pct) }));
  const isWas = (v) => sets.some(s => s.a.was.some(x => near(x, v)));
  const isNow = (v) => sets.some(s => s.a.now.some(x => near(x, v)));
  const isSave = (v) => sets.some(s => s.a.save.some(x => near(x, v)));
  const one = products.length === 1 ? products[0] : null;
  const rule = products.map(p => ruleText(p, pct)).join(' | ');
  const found = [];
  for (const piece of pieces || []) {
    const struckText = (piece.struck || []).join(' ');
    for (const a of amounts(piece.text)) {
      const digits = a.raw.replace(/[$\s]/g, '');
      found.push({ ...a, piece, struck: struckKnown ? struckText.replace(/[$\s]/g, '').includes(digits) : null });
    }
  }
  const prices = found.filter(a => !a.save);
  const anyStruck = prices.some(a => a.struck);
  const values = [...new Set(prices.map(a => a.value))];
  const highest = values.length > 1 ? Math.max(...values) : null;
  const saleFix = (a) => (one && pct ? fmt(a.cents ? allowedFor(one, pct).exact_sale : Math.round(allowedFor(one, pct).exact_sale)) : null);
  const push = (a, fix, note, severity = 'must_fix') => {
    if (issues.some(i => i.piece_id === a.piece.id && i.found === a.raw)) return;
    issues.push({ piece_id: a.piece.id, found: a.raw, fix, type: 'price', severity: fix ? severity : 'check', note, rule });
  };
  for (const a of found) {
    if (a.save) {
      if (!isSave(a.value) && !isNow(a.value) && !isWas(a.value)) {
        const s = one && pct ? allowedFor(one, pct).save : [];
        push(a, s.length ? fmt(a.cents ? s[0] : s[1]) : null, `the saving at ${pct ? `${pct}% off` : 'this sale'} doesn't match the price sheet`);
      }
      continue;
    }
    const wasRole = a.struck === true || (!anyStruck && highest !== null && a.value === highest);   // no crossed-out text found → the higher of a pair is the old price
    if (wasRole) {
      if (!isWas(a.value)) push(a, one ? fmt(one.price) : null, isNow(a.value) ? 'the struck-through price should be the full price, not the sale price' : 'the full (struck-through) price doesn’t match the price sheet');
      continue;
    }
    if (isNow(a.value) || isWas(a.value)) continue;
    push(a, saleFix(a) || (one && !pct ? fmt(one.price) : null), pct ? `doesn’t match ${pct}% off the price sheet` : 'doesn’t match the price sheet');
  }
  // a different % than the sale's — only when the brief says what the sale is
  if (pct && pctFromBrief) {
    for (const piece of pieces || []) {
      for (const d of discounts(piece.text)) {
        if (d.value !== pct && !issues.some(i => i.piece_id === piece.id && i.found === d.raw)) {
          issues.push({ piece_id: piece.id, found: d.raw, fix: d.raw.replace(String(d.value), String(pct)), type: 'price', severity: 'must_fix', note: `this sale is ${pct}% off`, rule });
        }
      }
    }
  }
  return issues;
}

// ── a ticket → what to judge ─────────────────────────────────────────────────
/** The ticket's own texts that can name the sale % (name, brief, request update). Pure. */
function briefTexts(item) {
  const b = item?.brief || {};
  return [item?.name, item?.campaign, b.hook, b.concept, b.supporting_text, b.script, b.request_update].filter(Boolean).map(String);
}

/** The ticket's product as a sheet row: Monday's Product column, else the first part of its name. Pure. */
function ticketProduct(item, list) {
  return productFor(item?.product, list) || productFor(String(item?.name || '').split('|')[0], list) || null;
}

/** Which products a group of text is about: the ticket's, else the ones the group names. Pure. */
function productsForGroup(item, list, text) {
  const own = ticketProduct(item, list);
  return own ? [own] : productsNamedIn(text, list);
}

/** The frame shows the product's full price, but no sale price and no "% off" → that amount, else null. Pure. */
function loneFullPrice(texts, p, pct) {
  const a = allowedFor(p, pct);
  const all = (texts || []).flatMap(t => amounts(t.text).filter(x => !x.save).map(x => ({ ...x, piece: t })));
  if (!all.length || (texts || []).some(t => discounts(t.text).length)) return null;
  if (all.some(x => a.now.some(v => near(v, x.value)))) return null;
  return all.find(x => a.was.some(v => near(v, x.value))) || null;
}

/**
 * Design: Figma frames (texts with struck runs) → price issues per layer. Pure.
 * → { issues: [{ node_id, frame_node_id, found, fix, type, severity, note, rule }], pct, products: [names], note }
 */
function forDesign({ frames, item, list }) {
  if (!list?.length) return { issues: [], pct: null, products: [], note: 'No price list' };
  const fromBrief = saleOf(briefTexts(item));
  const pct = fromBrief ?? saleOf((frames || []).flatMap(f => f.texts.map(t => t.text)));
  const issues = [], named = new Set();
  for (const f of frames || []) {
    if (!f.texts.some(t => amounts(t.text).length || discounts(t.text).length)) continue;
    const products = productsForGroup(item, list, f.texts.map(t => t.text).join(' \n '));
    products.forEach(p => named.add(p.name));
    const judged = judge({ pieces: f.texts, products, pct, struckKnown: true, pctFromBrief: fromBrief != null });
    for (const i of judged) issues.push({ node_id: i.piece_id, frame_node_id: f.id, found: i.found, fix: i.fix, type: 'price', severity: i.severity, note: i.note, rule: i.rule });
    // a sale ad frame with only the full price — no sale price, no "% off" (the sale price may be in the picture → please check)
    const lone = !judged.length && pct && products.length === 1 && loneFullPrice(f.texts, products[0], pct);
    if (lone) issues.push({ node_id: lone.piece.id, frame_node_id: f.id, found: lone.raw, fix: null, type: 'price', severity: 'check', note: `only the full price is shown — at ${pct}% off it’s ${fmt(allowedFor(products[0], pct).exact_sale)}${near(allowedFor(products[0], pct).exact_sale, Math.round(allowedFor(products[0], pct).exact_sale)) ? '' : ` (${fmt(Math.round(allowedFor(products[0], pct).exact_sale))})`}`, rule: ruleText(products[0], pct) });
  }
  return { issues, pct, pct_from: fromBrief != null ? 'brief' : pct != null ? 'ad' : null, products: [...named] };
}

/** Video: what's on screen at overlapping times is one group (a "$69" and a "$52" shown together). Pure. */
function timeGroups(onScreen) {
  const xs = (onScreen || []).map((t, n) => ({ ...t, id: `t${n}`, start: Number(t.start) || 0, end: Math.max(Number(t.end) || 0, Number(t.start) || 0) })).sort((a, b) => a.start - b.start);
  const groups = [];
  for (const t of xs) {
    const g = groups[groups.length - 1];
    if (g && t.start <= g.end + 0.25) { g.pieces.push(t); g.end = Math.max(g.end, t.end); } else groups.push({ start: t.start, end: t.end, pieces: [t] });
  }
  return groups;
}

/**
 * Video: on-screen text ([{ start, end, text, struck? }]) and voiceover → price issues with times. Pure.
 * struckKnown: the read reported crossed-out text (reads from 13 Dec 2026 on).
 */
function forVideo({ onScreen, voiceover, item, list, struckKnown = false }) {
  if (!list?.length) return { issues: [], pct: null, products: [], note: 'No price list' };
  const fromBrief = saleOf(briefTexts(item));
  const pct = fromBrief ?? saleOf([...(onScreen || []), ...(voiceover || [])].map(t => t.text));
  const issues = [], named = new Set();
  const norm1 = (t) => ({ ...t, struck: Array.isArray(t.struck) ? t.struck : t.struck ? [String(t.struck)] : [] });
  for (const g of timeGroups((onScreen || []).map(norm1))) {
    if (!g.pieces.some(t => amounts(t.text).length || discounts(t.text).length)) continue;
    const products = productsForGroup(item, list, g.pieces.map(t => t.text).join(' \n '));
    products.forEach(p => named.add(p.name));
    for (const i of judge({ pieces: g.pieces, products, pct, struckKnown, pctFromBrief: fromBrief != null })) {
      const t = g.pieces.find(x => x.id === i.piece_id);
      issues.push({ start: t.start, end: t.end, found: i.found, fix: i.fix, type: 'price', severity: i.severity, note: i.note, rule: i.rule });
    }
  }
  for (const [n, v] of (voiceover || []).entries()) {
    if (!amounts(v.text).length) continue;
    const products = productsForGroup(item, list, v.text);
    for (const i of judge({ pieces: [{ id: `v${n}`, text: v.text, struck: [] }], products, pct, struckKnown: false, pctFromBrief: false })) {
      issues.push({ start: Number(v.start) || 0, end: Number(v.end) || Number(v.start) || 0, found: i.found, fix: i.fix, type: 'price', severity: i.severity, note: `voiceover: ${i.note}`, rule: i.rule });
    }
  }
  return { issues, pct, pct_from: fromBrief != null ? 'brief' : pct != null ? 'ad' : null, products: [...named] };
}

/** The prices a group of text shows, crossed-out ones marked: ["~$69~", "$52"] — for the sweep's report. Pure. */
function pricesSeen(pieces) {
  const out = [];
  for (const t of pieces || []) {
    const struck = (Array.isArray(t.struck) ? t.struck : t.struck ? [String(t.struck)] : []).join(' ').replace(/[$\s]/g, '');
    for (const a of amounts(t.text)) {
      const s = a.save ? `save ${a.raw}` : struck.includes(a.raw.replace(/[$\s]/g, '')) ? `~${a.raw}~` : a.raw;
      if (!out.includes(s)) out.push(s);
    }
  }
  return out;
}

/** AI notes about a price this check already judged are dropped — one note per wrong price, from the sheet. Pure. */
function dropAiPriceNotes(aiIssues, priceIssues) {
  const flagged = new Set(priceIssues.map(i => String(i.found).replace(/\s/g, '')));
  if (!flagged.size) return aiIssues;
  return aiIssues.filter(i => {
    const am = amounts(`${i.found || ''}`).map(a => a.raw.replace(/\s/g, ''));
    return !(am.length && am.every(a => flagged.has(a)));
  });
}

// ── Figma: crossed-out text ──────────────────────────────────────────────────
/** The crossed-out runs of a Figma TEXT node (its style, or per-character overrides). Pure. */
function struckRuns(node) {
  const chars = String(node?.characters || '');
  const base = node?.style?.textDecoration === 'STRIKETHROUGH';
  const ov = node?.characterStyleOverrides || [];
  const table = node?.styleOverrideTable || {};
  if (!ov.length) return base && chars.trim() ? [chars.trim()] : [];
  const runs = [];
  let cur = '';
  for (let i = 0; i < chars.length; i++) {
    const t = ov[i] ? table[ov[i]]?.textDecoration : undefined;
    const s = t !== undefined ? t === 'STRIKETHROUGH' : base;
    if (s) cur += chars[i]; else if (cur) { runs.push(cur); cur = ''; }
  }
  if (cur) runs.push(cur);
  return runs.map(r => r.trim()).filter(Boolean);
}

/**
 * Prices crossed out with a drawn line instead of the strikethrough style: a thin line / rectangle lying across a
 * one-line text layer → the characters under it. texts: [{ id, text, box }], shapes: [{ type, box }]. Pure.
 */
function drawnStrikes(texts, shapes) {
  const out = new Map();
  for (const s of shapes || []) {
    const b = s.box;
    if (!b || b.width < 8) continue;
    const thin = s.type === 'LINE' || b.height <= Math.max(6, b.width * 0.12);
    if (!thin) continue;
    for (const t of texts || []) {
      const tb = t.box;
      if (!tb || /\n/.test(String(t.text).trim())) continue;
      const cy = b.y + b.height / 2;
      if (cy < tb.y + tb.height * 0.2 || cy > tb.y + tb.height * 0.85) continue;   // across the middle of the letters
      const x0 = Math.max(b.x, tb.x), x1 = Math.min(b.x + b.width, tb.x + tb.width);
      if (x1 - x0 < Math.min(tb.width, b.width) * 0.5) continue;
      const chars = String(t.text);
      const fa = (x0 - tb.x) / tb.width, fb = (x1 - tb.x) / tb.width;
      const run = [...chars].filter((_, i) => { const m = (i + 0.5) / chars.length; return m >= fa - 0.04 && m <= fb + 0.04; }).join('').trim();
      if (run) out.set(t.id, [...(out.get(t.id) || []), run]);
    }
  }
  return out;
}

// ── the sheet, read live (cached 10 minutes; the last good copy kept in the DB) ─
let cache = { at: 0, url: null, list: null };
let ready = null;
function ensureTable() {
  if (!ready) {
    ready = db.query(`CREATE TABLE IF NOT EXISTS captain_price_list (id INT PRIMARY KEY DEFAULT 1, url TEXT, products JSONB NOT NULL, fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`)
      .catch(e => { ready = null; throw e; });
  }
  return ready;
}

function sheetCsvUrl(url) {
  const m = String(url || '').match(/docs\.google\.com\/spreadsheets\/d\/([\w-]{20,})/);
  if (!m) return null;
  const gid = String(url).match(/[#&?]gid=(\d+)/)?.[1];
  return `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=csv${gid ? `&gid=${gid}` : ''}`;
}

/** cfg.price_list.url → { list, fetched_at, from: 'sheet' | 'saved' | null, error? } */
async function loadPriceList(cfg, { fresh = false } = {}) {
  const url = cfg?.price_list?.url || null;
  if (!url || cfg?.price_list?.enabled === false) return { list: [], from: null, note: url ? 'Price check is off' : 'No price sheet set (HQ → Settings → Price list)' };
  if (!fresh && cache.list && cache.url === url && Date.now() - cache.at < 600000) return { list: cache.list, fetched_at: new Date(cache.at).toISOString(), from: 'sheet' };
  const csvUrl = sheetCsvUrl(url);
  let error = null;
  if (csvUrl) {
    try {
      const res = await fetch(csvUrl, { redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15000) });
      const type = res.headers.get('content-type') || '';
      if (!res.ok || !/text\/csv|text\/plain/.test(type)) throw new Error(res.ok ? 'The sheet isn’t shared as “Anyone with the link can view”' : `Google answered ${res.status}`);
      const list = parseSheet(await res.text());
      if (list.length < 3) throw new Error('No products found in the sheet (needs “Product” and “Price” columns)');
      cache = { at: Date.now(), url, list };
      await ensureTable().then(() => db.query(`INSERT INTO captain_price_list (id, url, products, fetched_at) VALUES (1, $1, $2, NOW())
        ON CONFLICT (id) DO UPDATE SET url = EXCLUDED.url, products = EXCLUDED.products, fetched_at = NOW()`, [url, JSON.stringify(list)])).catch(() => {});
      return { list, fetched_at: new Date().toISOString(), from: 'sheet' };
    } catch (e) { error = e.message; }
  } else error = 'That isn’t a Google Sheets link';
  // the sheet can't be read right now → the last good copy
  try {
    await ensureTable();
    const { rows } = await db.query('SELECT products, fetched_at FROM captain_price_list WHERE id = 1 AND url = $1', [url]);
    if (rows[0]) { const list = rows[0].products; cache = { at: Date.now() - 300000, url, list }; return { list, fetched_at: rows[0].fetched_at, from: 'saved', error }; }
  } catch { /* no table yet */ }
  return { list: [], from: null, error };
}

module.exports = {
  parseCsv, parseSheet, productFor, productsNamedIn, amounts, discounts, saleOf, allowedFor, ruleText, judge, briefTexts, ticketProduct,
  forDesign, forVideo, timeGroups, dropAiPriceNotes, pricesSeen, struckRuns, drawnStrikes, loadPriceList, sheetCsvUrl, fmt,
};
