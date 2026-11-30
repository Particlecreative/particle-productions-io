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

/**
 * Next free slot for a section of size {w, h} on a page whose top-level nodes are given (absolute x/y/w/h, type, id).
 * 1. The newest row: the band (month header) lowest on the page, else the row holding the newest sections (highest ids).
 * 2. Right of the rightmost node in that row, with the page's own gap.
 * 3. Nudged right past anything it would touch.
 * existing = Swipe's own earlier section for this ticket → reused in place (re-runs never add a duplicate).
 */
function nextSlot(nodes, size, { existing = null } = {}) {
  if (existing && existing.w != null) return { x: existing.x, y: existing.y, w: size.w, h: size.h, reason: 'rebuild', row: null };
  const m = measure(nodes);
  const sections = nodes.filter(n => n.type === 'SECTION');
  // lowest band row first, then the rightmost header in it (lane files put month headers side by side)
  const bands = nodes.filter(isBand).sort((a, b) => (Math.round(a.y / 50) - Math.round(b.y / 50)) || (a.x - b.x));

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
  const newest = [...sections].sort((a, b) => idKey(b.id) - idKey(a.id))[0];
  const lastBand = bands[bands.length - 1];
  let rowNodes; let why;
  if (lastBand && (!newest || newest.y >= lastBand.y)) {
    const top = lastBand.y + lastBand.h;
    const label = String(lastBand.name).trim();
    rowNodes = sections.filter(s => s.y >= top);
    if (!rowNodes.length) return finish({ x: lastBand.x, y: top + m.headerGap }, `first section under month header “${label}”`, { y: top + m.headerGap, left: lastBand.x });
    why = `after the newest section under month header “${label}”`;
  } else {
    const k = Math.round(newest.y / 50);
    rowNodes = sections.filter(s => Math.round(s.y / 50) === k);
    why = 'after the newest section on the page';
  }
  const y = Math.min(...rowNodes.map(s => s.y));
  const left = Math.min(...rowNodes.map(s => s.x));
  const right = Math.max(...rowNodes.map(s => s.x + s.w));
  return finish({ x: right + m.gap, y }, why, { y, left });
}

/** After writing: the new section touches nothing and sits where planned (±2 px). */
function verify(nodes, placed, planned) {
  const others = nodes.filter(n => n.id !== placed.id);
  const hit = others.find(n => overlaps(placed, n));
  if (hit) return { ok: false, reason: `overlaps “${hit.name}”` };
  if (planned && (Math.abs(placed.x - planned.x) > 2 || Math.abs(placed.y - planned.y) > 2)) return { ok: false, reason: 'not where it was planned' };
  return { ok: true };
}

module.exports = { SIZE_ORDER, DEFAULT_GRID, rowsFor, sectionLayout, nextSlot, measure, verify, overlaps, isBand, dims };
