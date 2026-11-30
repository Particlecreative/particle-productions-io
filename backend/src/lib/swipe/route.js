/**
 * SWIPE 🃏 — which Figma file and page a ticket goes to (pure, tested). The first rule that matches wins (spec §3.3):
 *   1 a pinned admin rule · 2 sale / holiday → Holidays file › the event's page · 3 bundle / set → its page under 📦 Bundles
 *   4 several products → Multiple Products · 5 one product → its page under 🧴 Single Products · 6 else → Swipe Inbox
 * Swipe never creates a page by itself: no confident page → the Inbox, and an admin decides.
 * Ticket text is data: it can only match against pages that exist and rules an admin wrote.
 */
const { fold, laneOfTitle } = require('./grammar');

// Sales and holidays → words that find the event's page in the Holidays file
const EVENTS = [
  { key: 'bfcm', words: ['bfcm', 'black friday', 'cyber monday', 'cyber week', 'bf sale', 'bf/cm'] },
  { key: 'easter', words: ['easter'] },
  { key: 'memorial', words: ['memorial day', 'memorial'] },
  { key: 'july4', words: ['4th of july', 'july 4th', 'july 4', 'fourth of july', 'independence day'] },
  { key: 'labor', words: ['labor day', 'labour day'] },
  { key: 'newyear', words: ["new year's", 'new years', 'new year'] },
  { key: 'valentine', words: ["valentine's", 'valentines', 'valentine'] },
  { key: 'fathers', words: ["father's day", 'fathers day', 'father’s day'] },
  { key: 'mothers', words: ["mother's day", 'mothers day'] },
  { key: 'christmas', words: ['christmas', 'xmas', 'holiday gift', 'gift guide'] },
  { key: 'prime', words: ['prime day'] },
  { key: 'halloween', words: ['halloween'] },
];

const has = (text, w) => {
  const t = ` ${fold(text).replace(/[^a-z0-9'’/ ]+/g, ' ')} `;
  return t.includes(` ${fold(w)} `);
};

/** The sale / holiday a ticket is for, if any (Holiday Campaign column, Campaign column, then the title). */
function eventOf(ticket) {
  const sources = [ticket.holiday, ...(ticket.campaigns || []), ticket.name].filter(Boolean);
  for (const s of sources) {
    if (/^(none|-)$/i.test(String(s).trim())) continue;
    const e = EVENTS.find(ev => ev.words.some(w => has(s, w)));
    if (e) return { ...e, from: s };
  }
  return null;
}

/** Normalise a product name for alias lookups. */
const pkey = (s) => fold(s).replace(/[^a-z0-9]+/g, ' ').trim();

/** Product names → canonical page labels through the alias table (then exact page labels, then a close match). */
function resolveProduct(name, aliases, pages) {
  const k = pkey(name);
  if (!k) return null;
  const a = aliases.find(x => pkey(x.alias) === k);
  if (a) {
    const page = pages.find(p => (a.page_id && p.page_id === a.page_id) || pkey(p.label) === pkey(a.canonical));
    if (page) return { page, how: 'alias', confidence: 0.98 };
  }
  const exact = pages.find(p => pkey(p.label) === k);
  if (exact) return { page: exact, how: 'page name', confidence: 0.97 };
  const close = pages.filter(p => { const pk = pkey(p.label); return pk.length > 2 && (pk.startsWith(k) || k.startsWith(pk)); });
  if (close.length === 1) return { page: close[0], how: 'close match', confidence: 0.85 };
  return null;
}

function matchesRule(rule, ticket) {
  const m = rule.match || {};
  const text = [ticket.name, ...(ticket.campaigns || []), ticket.holiday].filter(Boolean).join(' ');
  if (m.product && !(ticket.products || []).some(p => pkey(p) === pkey(m.product))) return false;
  if (m.campaign && !(ticket.campaigns || []).some(c => pkey(c) === pkey(m.campaign))) return false;
  if (m.text && !has(text, m.text)) return false;
  if (m.item_id && String(m.item_id) !== String(ticket.id)) return false;
  return !!(m.product || m.campaign || m.text || m.item_id);
}

/**
 * files: [{ file_key, name, role: 'products'|'holidays', pages: [{ page_id, label, group }] }]
 * ticket: { id, name, products[], campaigns[], holiday, brand }
 * → { rule, file_key, file_name, page_id, page_label, group, confidence, reason, inbox }
 */
function routeTicket(ticket, { files = [], aliases = [], rules = [], min = 0.8 } = {}) {
  // the lane picks the set of files: Particle → MEDIA-Products / MEDIA-Holidays, GT / SFY / WAC → that lane's MEDIA file
  const lane = ticket.lane || laneOfTitle(ticket.name);
  const mine = files.filter(f => (f.lane || 'Particle') === lane);
  const products = mine.filter(f => f.role === 'products');
  const holidays = mine.filter(f => f.role === 'holidays');
  const P = products[0] || null;
  const H = holidays[0] || null;
  const out = (rule, file, page, confidence, reason) => ({
    rule, file_key: file?.file_key || null, file_name: file?.name || null, page_id: page?.page_id || null, page_label: page?.label || null,
    group: page?.group || null, confidence, reason, inbox: !page, lane,
  });
  const inbox = (file, reason, rule = 6) => out(rule, file, null, 0, reason);

  if (ticket.brand && fold(ticket.brand) !== 'particle') return inbox(P, `${ticket.brand} isn't in the MEDIA files — Swipe places Particle ads for now`);
  if (!P && !H) return inbox(null, `No MEDIA file is registered for the ${lane} lane yet`);

  // 1 · pinned rules, in priority order
  for (const r of [...rules].sort((a, b) => (b.pinned - a.pinned) || (a.priority - b.priority))) {
    if (!matchesRule(r, ticket)) continue;
    const f = files.find(x => x.file_key === r.target_file);
    const page = f?.pages.find(p => p.page_id === r.target_page);
    if (f && page) return out(1, f, page, 1, `Pinned rule${r.note ? `: ${r.note}` : ''}`);
  }

  // 2 · sale or holiday → the event's page in the Holidays file
  const ev = eventOf(ticket);
  if (ev && H) {
    const pages = H?.pages || [];
    const page = pages.find(p => ev.words.some(w => has(p.label, w)) || has(p.label, ev.key));
    if (page) return out(2, H, page, 0.96, `Sale / holiday: “${ev.from}”`);
    return inbox(H || P, `“${ev.from}” is a sale or holiday, but the Holidays file has no page for it yet`);
  }

  const names = (ticket.products || []).filter(Boolean);
  const pages = P?.pages || [];
  const bundles = pages.filter(p => /bundle|set|kit/i.test(p.group || ''));
  // 3 · a bundle or set
  for (const n of names) {
    const named = /\b(bundle|set|kit)\b/i.test(n);
    const hit = resolveProduct(n, aliases, bundles);
    // "Gravite" mustn't land on "Gravite Bundle": a close match counts only when the ticket itself says bundle / set / kit
    if (hit && (hit.how !== 'close match' || named)) return out(3, P, hit.page, hit.confidence, `Bundle: “${n}” → ${hit.how}`);
  }
  // 4 · several products, no bundle
  if (names.length > 1) {
    const page = pages.find(p => pkey(p.label) === 'multiple products');
    if (page) return out(4, P, page, 0.92, `${names.length} products: ${names.join(', ')}`);
  }
  // 5 · one product
  if (names.length >= 1) {
    const singles = pages.filter(p => !/bundle|set|kit/i.test(p.group || ''));
    const hit = resolveProduct(names[0], aliases, singles) || resolveProduct(names[0], aliases, pages);
    if (hit && hit.confidence >= min) return out(5, P, hit.page, hit.confidence, `Product “${names[0]}” → ${hit.how}`);
    if (hit) return { ...inbox(P, `“${names[0]}” only loosely matches “${hit.page.label}” (${Math.round(hit.confidence * 100)}%)`), suggestion: hit.page };
    return inbox(P, `No page for “${names[0]}” in ${P?.name || 'the Products file'}`);
  }
  return inbox(P, 'The ticket has no product');
}

module.exports = { EVENTS, eventOf, resolveProduct, routeTicket, pkey, matchesRule };
