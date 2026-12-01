/**
 * SWIPE 🃏 — where a new section goes on a Figma page, and how big it is (pure, tested).
 *
 * What the 2026 pages look like (audit 30 Nov 2026): a wide month header frame ("1" … "12", the month written inside),
 * then one row of sections under it, left to right with a 500 px gap; the next month starts a new header below. Inside a
 * section: 100 px padding, one 1300 px column per copy variant, rows of sizes (1200×1200 on top, 900×1600 below).
 * Swipe never moves anything: it finds the next free slot in the newest row and checks it against every node's bounds.
 */
const { idKey } = require('./grammar');

const SIZE_ORDER = ['1200x1200', '1080x1350', '900x1600'];
const DEFAULT_GRID = { padding: 100, pitch: 1300, rowGap: 100, gap: 500, headerGap: 500 };

const dims = (s) => { const [w, h] = String(s).split('x').map(Number); return { w, h }; };
const median = (xs) => { const a = xs.filter(Number.isFinite).sort((p, q) => p - q); return a.length ? a[Math.floor(a.length / 2)] : null; };

/** Sizes switched on, in the team's row order. */
function rowsFor(sizes) {
  const on = Array.isArray(sizes) ? sizes : Object.keys(sizes || {}).filter(k => sizes[k]);
  return SIZE_ORDER.filter(s => on.includes(s)).concat(on.filter(s => !SIZE_ORDER.includes(s)));
}

const TICKET_SIZE = { '1x1': '1200x1200', '4x5': '1080x1350', '9x16': '900x1600' };
/**
 * Which frame sizes a draft gets (Tomer, 1 Dec 2026: the ticket asked 1x1 + 9x16 and Swipe planned three sizes):
 * the sizes this page's own newest sections use (what its designers actually make), else the ticket's Sizes column,
 * else the backpanel's. (pure)
 */
function pickSizes({ page = null, ticket = null, cfg = null } = {}) {
  const fromPage = (page || []).map(String).filter(s => /^\d{3,4}x\d{3,4}$/.test(s));
  if (fromPage.length) return rowsFor([...new Set(fromPage)]);
  const fromTicket = (ticket || []).map(s => TICKET_SIZE[String(s).trim().toLowerCase()]).filter(Boolean);
  if (fromTicket.length) return rowsFor([...new Set(fromTicket)]);
  return rowsFor(cfg || {});
}

/**
 * The section and its frames, in section coordinates. variants ≥ 1.
 * 3 sizes → 100 + 1200 + 100 + 1350 + 100 + 1600 + 100 = 4550 tall; without 4:5 → 3100 (the team's layout).
 */
function sectionLayout(variants, sizes, grid = {}) {
  const g = { ...DEFAULT_GRID, ...grid };
  const rows = rowsFor(sizes);
  const n = Math.max(1, Math.min(Number(variants) || 1, 12));
  const widest = Math.max(...rows.map(r => dims(r).w), 0);
  const pitch = Math.max(g.pitch, widest + g.padding);
  const frames = [];
  let y = g.padding;
  for (const r of rows) {
    const { w, h } = dims(r);
    for (let v = 0; v < n; v++) frames.push({ size: r, w, h, v: v + 1, x: g.padding + v * pitch, y });
    y += h + g.rowGap;
  }
  const height = rows.length ? y - g.rowGap + g.padding : 2 * g.padding;
  const width = g.padding + pitch * n;
  return { width, height, frames, rows, pitch };
}

const overlaps = (a, b, pad = 0) => a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;

/** A month header: a very wide top-level frame named with a number ("1"…"12"). */
function isBand(n) { return n.type !== 'SECTION' && /^\s*\d{1,2}\s*$/.test(String(n.name || '')) && n.w >= 3000; }

/** Measured habits of a page: the gap between neighbouring sections, the header-to-row gap. */
function measure(nodes) {
  const sections = nodes.filter(n => n.type === 'SECTION');
  const byRow = new Map();
  for (const s of sections) { const k = Math.round(s.y / 50); byRow.set(k, [...(byRow.get(k) || []), s]); }
  const gaps = [];
  for (const row of byRow.values()) {
    const xs = [...row].sort((a, b) => a.x - b.x);
    for (let i = 1; i < xs.length; i++) { const d = xs[i].x - (xs[i - 1].x + xs[i - 1].w); if (d > 0 && d < 5000) gaps.push(d); }
  }
  const bands = nodes.filter(isBand);
  const headerGaps = [];
  for (const b of bands) {
    const below = sections.filter(s => s.y >= b.y + b.h).sort((p, q) => p.y - q.y)[0];
    if (below) headerGaps.push(below.y - (b.y + b.h));
  }
  return { gap: median(gaps) ?? DEFAULT_GRID.gap, headerGap: median(headerGaps.filter(d => d >= 0 && d < 3000)) ?? DEFAULT_GRID.headerGap, rows: byRow.size, bands: bands.length };
}

/** Cluster sections into rows (a row's tops can differ by a few hundred px). (pure) */
function rowsOf(sections) {
  const rows = [];
  for (const s of [...sections].sort((p, q) => p.y - q.y || p.x - q.x)) {
    const row = rows[rows.length - 1];
    if (row && s.y - row.top < 1200) { row.items.push(s); row.bottom = Math.max(row.bottom, s.y + s.h); }
    else rows.push({ top: s.y, bottom: s.y + s.h, items: [s] });
  }
  for (const r of rows) { r.left = Math.min(...r.items.map(s => s.x)); r.right = Math.max(...r.items.map(s => s.x + s.w)); }
  return rows;
}

/**
 * Next free slot for a section of size {w, h} on a page whose top-level nodes are given (absolute x/y/w/h, type, id).
 * Reads the arrangement around the newest sections (highest ids), the way the team works:
 *   · the month header the newest section sits under — or a newer, still empty header after it (next month started)
 *   · one row under that header → the row grows to the right (lane files, most product pages)
 *   · several rows under it → rows are filled up to the widest row, then a new row starts below (holiday pages)
 * Then nudged right past anything it would touch. existing = Swipe's own earlier spot for this ticket (re-runs reuse it).
 */
function nextSlot(nodes, size, { existing = null } = {}) {
  if (existing && existing.w != null) return { x: existing.x, y: existing.y, w: size.w, h: size.h, reason: 'rebuild', row: null };
  const m = measure(nodes);
  const sections = nodes.filter(n => n.type === 'SECTION');
  const bands = nodes.filter(isBand);
  const label = (b) => `month header “${String(b.name).trim()}”`;

  const finish = (start, why, row = null) => {
    const slot = { x: Math.round(start.x), y: Math.round(start.y), w: size.w, h: size.h };
    let moved = 0;
    for (let i = 0; i < 80; i++) {
      const hit = nodes.find(n => overlaps(slot, n, m.gap / 2 - 1));
      if (!hit) break;
      slot.x = Math.round(hit.x + hit.w + m.gap);
      moved++;
    }
    return { ...slot, reason: moved ? `${why} (moved past ${moved} node${moved === 1 ? '' : 's'} in the way)` : why, gap: m.gap, row };
  };

  if (!sections.length && !bands.length) return finish({ x: 0, y: 0 }, 'empty page');
  const newest = sections.length ? [...sections].sort((a, b) => idKey(b.id) - idKey(a.id))[0] : null;
  const covers = (b, s) => b.y <= s.y && b.x <= s.x + s.w / 2 && s.x + s.w / 2 <= b.x + b.w;
  // the header over the newest section (lowest one above it that spans it)
  let band = newest ? bands.filter(b => covers(b, newest)).sort((a, b) => b.y - a.y)[0] || null : null;
  // a header after it with nothing under it yet = the team already opened the next month
  const later = bands.filter(b => !band || b.y > band.y + 50 || (Math.abs(b.y - band.y) <= 50 && b.x > band.x))
    .filter(b => !sections.some(s => covers(b, s) && s.y >= b.y + b.h))
    .sort((a, b) => (b.y - a.y) || (b.x - a.x))[0];
  if (later && (!newest || later.y > newest.y || later.x > newest.x)) return finish({ x: later.x, y: later.y + later.h + m.headerGap }, `first section under ${label(later)}`, null);
  if (!newest) { const b = bands.sort((p, q) => (q.y - p.y) || (q.x - p.x))[0]; return finish({ x: b.x, y: b.y + b.h + m.headerGap }, `first section under ${label(b)}`); }

  // the sections in that header's area (to the next header below it), else the newest section's own row neighbours
  let area;
  if (band) {
    const below = bands.filter(b => b.y > band.y + band.h && b.x < band.x + band.w && b.x + b.w > band.x).sort((p, q) => p.y - q.y)[0];
    area = sections.filter(s => covers(band, s) && s.y >= band.y + band.h && (!below || s.y < below.y));
  } else area = sections;
  const rows = rowsOf(area.length ? area : [newest]);
  const row = rows.find(r => r.items.includes(newest)) || rows[rows.length - 1];
  const where = band ? `under ${label(band)}` : 'on the page';
  const widest = Math.max(...rows.map(r => r.right));
  let x = row.right + m.gap;
  let y = row.top;
  let why = `after the newest section ${where}`;
  if (rows.length > 1 && x + size.w > widest + m.gap) {
    // this page fills rows up to its widest one, then starts a new row below
    const gaps = rows.slice(1).map((r, i) => r.top - rows[i].bottom).filter(d => d > 0 && d < 3000);
    const rowGap = gaps.length ? gaps.sort((p, q) => p - q)[Math.floor(gaps.length / 2)] : m.gap;
    const last = rows[rows.length - 1];
    x = Math.min(...rows.map(r => r.left));
    y = last.bottom + rowGap;
    why = `new row ${where} — this page wraps its rows`;
  }
  return finish({ x, y }, why, { y: row.top, left: row.left });
}

/** After writing: the new section touches nothing and sits where planned (±2 px). */
function verify(nodes, placed, planned) {
  const others = nodes.filter(n => n.id !== placed.id);
  const hit = others.find(n => overlaps(placed, n));
  if (hit) return { ok: false, reason: `overlaps “${hit.name}”` };
  if (planned && (Math.abs(placed.x - planned.x) > 2 || Math.abs(placed.y - planned.y) > 2)) return { ok: false, reason: 'not where it was planned' };
  return { ok: true };
}

module.exports = { SIZE_ORDER, DEFAULT_GRID, rowsFor, rowsOf, pickSizes, sectionLayout, nextSlot, measure, verify, overlaps, isBand, dims };
