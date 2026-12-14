/**
 * SWIPE 🃏 — the design engine (Tomer, 13 Dec 2026: "SWIPE works really bad… design with typography, hierarchy, sense,
 * beautifully" → "build the new swipe for real").
 *
 * An ad is a small web page at its real size (900×1600, 1080×1350, 1200×1200…). The browser sets the type; this file:
 *   1. builds the page from a layout (layouts.js) + the draft's words + its photo (the product kept clear),
 *   2. fits the type until every line fits its box in the allowed number of lines,
 *   3. measures every line on the page and checks: it fits, nothing overlaps (words, button, product), it's inside
 *      Meta's safe zones, it's big enough to read on a phone, it stands out from the real pixels behind it, the
 *      headline leads, the words are exactly the brief's, the photo has no words of its own,
 *   4. fixes what it can by itself (smaller type, a soft veil behind the words, words moved off a busy patch, light ↔
 *      dark type) and says what it did,
 *   5. hands back the measured layers — exactly what the Figma plugin draws, line for line.
 * Nothing is guessed from a picture: Figma gets the same boxes, fonts, sizes and line breaks you see.
 */
import { buildLayout, clip, hit, safeArea, MIN_U, PALETTES } from './layouts';

// ── pixels (for contrast on the real photo) ─────────────────────────────────
const PIX = new Map();
export function loadPixels(src) {
  if (!src) return Promise.resolve(null);
  if (PIX.has(src)) return PIX.get(src);
  const p = new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const max = 900;   // enough for sampling
        const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
        const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, c.width, c.height);
        resolve({ w: c.width, h: c.height, nw: img.naturalWidth, nh: img.naturalHeight, data: g.getImageData(0, 0, c.width, c.height).data });
      } catch { resolve(null); }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
  PIX.set(src, p);
  return p;
}
const hexRgb = (s) => { const n = parseInt(String(s || '#000000').slice(1, 7), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const rgbHex = (c) => `#${c.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
const cssRgb = (s) => (String(s).match(/[\d.]+/g) || [0, 0, 0]).slice(0, 4).map(Number);
const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

function sample(d, fx, fy) {   // fx, fy: 0–1 of the image
  if (!d) return null;
  const ix = Math.max(0, Math.min(d.w - 1, Math.floor(fx * d.w))); const iy = Math.max(0, Math.min(d.h - 1, Math.floor(fy * d.h)));
  const i = (iy * d.w + ix) * 4;
  return [d.data[i], d.data[i + 1], d.data[i + 2], d.data[i + 3]];
}
/** The opaque part of a cut-out (its transparent margin trimmed), in the cut-out's own pixels. */
function trimOf(d) {
  if (!d) return null;
  let x0 = d.w; let y0 = d.h; let x1 = -1; let y1 = -1;
  for (let y = 0; y < d.h; y++) for (let x = 0; x < d.w; x++) {
    if (d.data[(y * d.w + x) * 4 + 3] > 12) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) return null;
  const k = d.nw / d.w;
  return { x: x0 * k, y: y0 * k, w: (x1 - x0 + 1) * k, h: (y1 - y0 + 1) * k, nw: d.nw, nh: d.nh };
}
/** A cut layer's full image inside its box: the opaque part fills the box exactly. */
function cutDraw(L) {
  const t = L.trim;
  if (!t) return { ox: 0, oy: 0, dw: L.w, dh: L.h };
  const s = L.w / t.w;
  return { ox: -t.x * s, oy: -t.y * s, dw: t.nw * s, dh: t.nh * s };
}
/** The colour the frame shows at (x, y), all layers composited (text excluded). */
function paintAt(spec, x, y) {
  let c = [255, 255, 255];
  for (const L of spec.layers) {
    if (x < L.x || y < L.y || x >= L.x + L.w || y >= L.y + L.h) continue;
    if (L.t === 'fill') c = hexRgb(L.color);
    else if (L.t === 'photo') {
      const p = sample(spec.pix.photo, (x - L.x - L.ox) / L.dw, (y - L.y - L.oy) / L.dh);
      if (p) c = p.slice(0, 3);
    } else if (L.t === 'grad') {
      const t = L.dir === 'down' ? (y - L.y) / L.h : L.dir === 'up' ? 1 - (y - L.y) / L.h : L.dir === 'right' ? (x - L.x) / L.w : 1 - (x - L.x) / L.w;
      const a = alphaAt(L.stops, t); const g = hexRgb(L.color);
      c = [0, 1, 2].map(k => g[k] * a + c[k] * (1 - a));
    } else if (L.t === 'cut') {
      const D = cutDraw(L);
      const p = sample(spec.pix.cutout, (x - L.x - D.ox) / D.dw, (y - L.y - D.oy) / D.dh);
      if (p) { const a = p[3] / 255; c = [0, 1, 2].map(k => p[k] * a + c[k] * (1 - a)); }
    }
  }
  return c;
}
function alphaAt(stops, t) {
  const s = stops || [[0, 1], [1, 0]];
  if (t <= s[0][0]) return s[0][1];
  for (let i = 1; i < s.length; i++) if (t <= s[i][0]) { const [p0, a0] = s[i - 1]; const [p1, a1] = s[i]; return a0 + (a1 - a0) * ((t - p0) / Math.max(1e-6, p1 - p0)); }
  return s[s.length - 1][1];
}

/** The photo's top-edge colour (the wall a "words on top" layout carries up) and how light the picture is overall. */
export async function photoFacts(src) {
  const d = await loadPixels(src);
  if (!d) return { wall: null, light: null };
  const acc = [0, 0, 0]; let n = 0;
  for (let y = 0; y < Math.max(1, Math.round(d.h * 0.04)); y++) for (let x = 0; x < d.w; x += 3) { const i = (y * d.w + x) * 4; acc[0] += d.data[i]; acc[1] += d.data[i + 1]; acc[2] += d.data[i + 2]; n++; }
  let L = 0; let m = 0;
  for (let y = 0; y < d.h; y += 8) for (let x = 0; x < d.w; x += 8) { const i = (y * d.w + x) * 4; L += lum([d.data[i], d.data[i + 1], d.data[i + 2]]); m++; }
  return { wall: rgbHex(acc.map(v => v / n)), light: L / m > 0.42, w: d.nw, h: d.nh };
}

// ── the page ────────────────────────────────────────────────────────────────
let styled = false;
function ensureStyle() {
  if (styled || typeof document === 'undefined') return;
  styled = true;
  const st = document.createElement('style');
  st.textContent = `
.swd-ad{position:absolute;left:0;top:0;transform-origin:0 0;overflow:hidden;-webkit-font-smoothing:antialiased;text-rendering:geometricPrecision;text-align:left;white-space:normal;letter-spacing:normal;line-height:normal;font-weight:normal;text-transform:none}
.swd-ad .ly{position:absolute;display:block;margin:0}
.swd-ad .ly img{position:absolute;max-width:none}
.swd-ad .shadow{background:radial-gradient(closest-side,rgba(3,11,46,.28),rgba(3,11,46,0))}
.swd-ad .region{position:absolute;display:flex;flex-direction:column;align-items:flex-start;overflow:hidden}
.swd-ad .region.center{align-items:center;text-align:center}
.swd-ad .badge{flex:none;line-height:1;border-radius:999px}
.swd-ad .eyebrow{flex:none;text-transform:uppercase;line-height:1.15;max-width:100%}
.swd-ad .hl{margin:0;text-wrap:balance;max-width:100%;overflow-wrap:normal}
.swd-ad .rule{flex:none}
.swd-ad .sub{margin:0;text-wrap:balance;max-width:100%}
.swd-ad .cta{flex:none;line-height:1;border-radius:999px;white-space:nowrap}
.swd-ad .trust{display:flex;align-items:center;white-space:nowrap;line-height:1.2;max-width:100%}
.swd-ad .trust .tt{white-space:inherit}
.swd-ad .trust svg.stars{flex:none}
.swd-ad .bandrow{position:absolute;left:0;right:0;display:flex;align-items:center;justify-content:center}
.swd-ad .qa{position:absolute;left:0;top:0;pointer-events:none;display:none}
.swd-show-checks .swd-ad .qa{display:block}
.swd-ad .qa rect{fill:none;stroke-width:4}
.swd-ad .qa .safe{stroke:#F5B800;stroke-dasharray:18 12}
.swd-ad .qa .keep{stroke:#E2483D;stroke-dasharray:10 8;fill:rgba(226,72,61,.08)}
.swd-ad .qa .ink{stroke:#0808F8;fill:rgba(8,8,248,.08);stroke-width:3}`;
  document.head.appendChild(st);
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** Words as spans, so the lines the browser makes can be read back word by word. */
const spans = (s) => String(s ?? '').split(/(\s+)/).map(p => (/^\s+$/.test(p) ? ' ' : p ? `<span class="w">${esc(p)}</span>` : '')).join('');
/** The headline's words; a brief's " / " is where it breaks the line, so it breaks there instead of printing the slash. */
const hlSpans = (s) => String(s ?? '').split(/\s+\/\s+/).map(spans).join(' <br>');
const RATING = /\b(rated|stars?|reviews?)\b|★/i;
const starSvg = (n, size, color) => `<svg class="stars" width="${n * size + (n - 1) * size * 0.18}" height="${size}" viewBox="0 0 ${n * 100 + (n - 1) * 18} 100" aria-hidden="true">${
  Array.from({ length: n }, (_, i) => `<polygon fill="${color}" transform="translate(${i * 118},0)" points="${STAR}"/>`).join('')}</svg>`;
const STAR = (() => { const pts = []; for (let i = 0; i < 10; i++) { const r = i % 2 ? 19 : 50; const a = -Math.PI / 2 + (i * Math.PI) / 5; pts.push(`${(50 + r * Math.cos(a)).toFixed(2)},${(52 + r * Math.sin(a)).toFixed(2)}`); } return pts.join(' '); })();

function colorsFor(on, P) {
  return on === 'dark'
    ? { eyebrow: P.pop, hl: P.white, sub: P.white, rule: P.pop, ctaBg: P.white, ctaFg: P.ink, trust: P.white, star: P.pop, badgeBg: P.pop, badgeFg: P.ink }
    : { eyebrow: P.accent, hl: P.ink, sub: P.ink, rule: P.accent, ctaBg: P.accent, ctaFg: P.white, trust: P.ink, star: P.accent, badgeBg: P.pop, badgeFg: P.ink };
}

function adHTML(spec, words, F, P, u) {
  const { w, h } = spec;
  const r = spec.region;
  const C = colorsFor(spec.on, P);
  const layers = spec.layers.map((L) => {
    const box = `left:${L.x}px;top:${L.y}px;width:${L.w}px;height:${L.h}px`;
    if (L.t === 'fill') return `<div class="ly" style="${box};background:${L.color}"></div>`;
    if (L.t === 'photo') return `<div class="ly" style="${box};overflow:hidden">${spec.photoSrc ? `<img src="${spec.photoSrc}" alt="" style="left:${L.ox}px;top:${L.oy}px;width:${L.dw}px;height:${L.dh}px">` : ''}</div>`;
    if (L.t === 'grad') {
      const [cr, cg, cb] = hexRgb(L.color);
      const dir = { down: 'to bottom', up: 'to top', right: 'to right', left: 'to left' }[L.dir] || 'to bottom';
      return `<div class="ly" style="${box};background:linear-gradient(${dir}, ${(L.stops || [[0, 1], [1, 0]]).map(([p, a]) => `rgba(${cr},${cg},${cb},${a}) ${Math.round(p * 100)}%`).join(', ')})"></div>`;
    }
    if (L.t === 'shadow') return `<div class="ly shadow" style="${box}"></div>`;
    if (L.t === 'cut') { const D = cutDraw(L); return `<div class="ly" style="${box};overflow:hidden"><img src="${L.src}" alt="" style="left:${D.ox}px;top:${D.oy}px;width:${D.dw}px;height:${D.dh}px"></div>`; }
    return '';
  }).join('');
  const font = (f) => `font-family:${f.css};font-weight:${f.weight};font-style:${f.italic ? 'italic' : 'normal'}`;
  const stars = RATING.test(words.trust || '') ? starSvg(5, Math.round(24 * u), spec.band ? P.pop : C.star) : '';
  const trustInner = `${stars}<span class="tt" data-text>${spans(words.trust)}</span>`;
  const trustCss = `${font(F.body)};font-size:${Math.round(26 * u)}px;gap:${Math.round(14 * u)}px`;
  const g = (n) => Math.round(n * u * (spec.compact ? 0.72 : 1));
  const parts = [];
  if (words.offer) parts.push(`<div class="badge" data-role="badge" style="${font(F.cta)};font-size:${Math.round(32 * u)}px;padding:${Math.round(16 * u)}px ${Math.round(30 * u)}px;margin-bottom:${g(26)}px;background:${C.badgeBg};--c:${C.badgeFg};color:var(--c)">${spans(words.offer)}</div>`);
  if (words.eyebrow) parts.push(`<div class="eyebrow" data-role="eyebrow" style="${font(F.cta)};font-size:${Math.round(28 * u)}px;letter-spacing:0.18em;margin-bottom:${g(22)}px;--c:${C.eyebrow};color:var(--c)">${spans(words.eyebrow)}</div>`);
  parts.push(`<h2 class="hl" data-role="hl" style="${font(F.headline)};line-height:0.88;letter-spacing:${(F.headline.tracking || 0) / 100 || -0.005}em;${F.headline.upper ? 'text-transform:uppercase;' : ''}--c:${C.hl};color:var(--c)">${hlSpans(words.hl)}</h2>`);
  parts.push(`<div class="rule" data-role="rule" style="width:${Math.round(120 * u)}px;height:${Math.max(6, Math.round(10 * u))}px;margin:${g(28)}px 0 ${g(24)}px;background:${C.rule}"></div>`);
  if (words.sub) parts.push(`<p class="sub" data-role="sub" style="${font(F.body)};line-height:1.2;margin-bottom:${g(34)}px;--c:${C.sub};color:var(--c)">${spans(words.sub)}</p>`);
  if (words.cta) parts.push(`<div class="cta" data-role="cta" style="${font(F.cta)};font-size:${Math.round(34 * u)}px;padding:${g(26)}px ${Math.round(58 * u)}px;background:${C.ctaBg};--c:${C.ctaFg};color:var(--c)${F.cta.upper ? ';text-transform:uppercase;letter-spacing:0.06em' : ''}">${spans(words.cta)}</div>`);
  if (words.trust && !spec.band) parts.push(`<div class="trust" data-role="trust" style="${trustCss};margin-top:${g(30)}px;--c:${C.trust};color:var(--c)">${trustInner}</div>`);
  const band = words.trust && spec.band
    ? `<div class="bandrow" style="top:${spec.band.y}px;height:${spec.band.h}px"><div class="trust" data-role="trust" style="${trustCss};--c:${P.white};color:var(--c)">${trustInner}</div></div>` : '';
  return `<div class="swd-ad" style="width:${w}px;height:${h}px;background:#fff">${layers}
    <div class="region${r.align === 'center' ? ' center' : ''}" style="left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px;justify-content:${{ center: 'center', end: 'flex-end' }[r.justify] || 'flex-start'}">${parts.join('')}</div>
    ${band}<svg class="qa" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"></svg></div>`;
}

// ── measuring ───────────────────────────────────────────────────────────────
function frameRect(el, R, k) { const b = el.getBoundingClientRect(); return { x: (b.left - R.left) / k, y: (b.top - R.top) / k, w: b.width / k, h: b.height / k }; }
/** The lines the browser made, as text (word spans grouped by their row). */
function linesOf(el) {
  const ws = [...el.querySelectorAll('.w')];
  const rows = [];
  for (const s of ws) {
    const top = s.getBoundingClientRect().top;
    const row = rows.find(r => Math.abs(r.top - top) < 2);
    if (row) row.words.push(s.textContent); else rows.push({ top, words: [s.textContent] });
  }
  return rows.sort((a, b) => a.top - b.top).map(r => r.words.join(' '));
}
/** The boxes the words really take, line by line (clamped to the element: tight leading overhangs). */
function inkRects(el, R, k) {
  const solid = el.classList.contains('cta') || el.classList.contains('badge') || el.classList.contains('rule');
  if (solid) return [frameRect(el, R, k)];
  const b = el.getBoundingClientRect();
  const rg = document.createRange(); rg.selectNodeContents(el);
  return [...rg.getClientRects()].filter(r => r.width > 0.5).map((r) => {
    const y = Math.max(b.top, r.top); const y2 = Math.min(b.bottom, r.bottom);
    return { x: (r.left - R.left) / k, y: (y - R.top) / k, w: r.width / k, h: Math.max(1, (y2 - y) / k) };
  });
}
const nLines = (el) => linesOf(el).length;

function fitType(ad, spec, log) {
  const region = ad.querySelector('.region'); const hl = ad.querySelector('.hl'); const sub = ad.querySelector('.sub');
  const T = spec.type;
  let hs = T.hlMax; let ss = T.subMax;
  const apply = () => { hl.style.fontSize = `${hs}px`; if (sub) sub.style.fontSize = `${ss}px`; };
  const wide = () => [...region.children].some(c => c.offsetLeft + c.scrollWidth > region.clientWidth + 1);
  const bad = () => region.scrollHeight > region.clientHeight + 1 || wide() || nLines(hl) > T.hlLines || (sub && nLines(sub) > T.subLines)
    || hl.scrollWidth > hl.clientWidth + 1 || (sub && sub.scrollWidth > sub.clientWidth + 1);
  // the trust line: a little smaller first, then onto two lines
  for (const trust of ad.querySelectorAll('.trust')) {
    const box = trust.parentElement;
    let tp = parseFloat(trust.style.fontSize); const t0 = tp; const min = Math.round(MIN_U.trust * spec.u);
    const inBand = box.classList.contains('bandrow');
    const over = () => trust.scrollWidth > (inBand ? box.clientWidth * 0.9 : box.clientWidth - trust.offsetLeft) + 1;
    while (over() && tp > min) { tp -= 1; trust.style.fontSize = `${tp}px`; }
    if (over()) { trust.style.whiteSpace = 'normal'; log.push('the trust line on two lines'); } else if (tp !== t0) log.push(`the trust line ${t0}→${tp}px`);
  }
  apply();
  let n = 0;
  while (bad() && n++ < 600) {
    if (sub && ss > Math.max(T.subMin, T.subMax - Math.round(6 * spec.u))) ss -= 1;
    else if (hs > T.hlMin && (!sub || hs / ss > 2.6)) hs -= 2;
    else if (sub && ss > T.subMin) ss -= 1;
    else if (hs > T.hlMin) hs -= 2;
    else break;
    apply();
  }
  const fits = !bad();
  if (hs !== T.hlMax && fits) log.push(`headline ${T.hlMax}→${hs}px to fit ${nLines(hl)} line${nLines(hl) === 1 ? '' : 's'}`);
  if (sub && ss !== T.subMax && fits) log.push(`subtitle ${T.subMax}→${ss}px`);
  return { hs, ss: sub ? ss : null, fits };
}

const norm = (s) => String(s || '').replace(/\s+\/\s+/g, ' ').replace(/\s+/g, ' ').trim(); // a brief's " / " is a line break, not a word

function check(ad, spec, words, type, k) {
  const R = ad.getBoundingClientRect();
  const S = safeArea(spec.w, spec.h, spec.zones);
  const els = [...ad.querySelectorAll('[data-role]')].filter(el => el.dataset.role !== 'rule');
  const rects = Object.fromEntries(els.map(el => [el.dataset.role, inkRects(el.querySelector('[data-text]') || el, R, k)]));
  const out = [];
  out.push({ key: 'fits', ok: type.fits, text: type.fits ? 'Everything fits' : 'The words don’t fit this layout — shorter words, or another layout' });
  const clashes = [];
  for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
    const a = els[i].dataset.role; const b = els[j].dataset.role;
    if (rects[a].some(x => rects[b].some(y => hit(x, y, 1)))) clashes.push(`${LABEL[a]} × ${LABEL[b]}`);
  }
  for (const el of els) if (rects[el.dataset.role].some(x => spec.keep.some(kp => hit(x, kp, 2)))) clashes.push(`${LABEL[el.dataset.role]} × product`);
  out.push({ key: 'overlap', ok: !clashes.length, text: clashes.length ? `Overlaps: ${clashes.join(', ')}` : 'Nothing overlaps (words, button, product)' });
  const inside = (r) => r.x >= S.x - 0.5 && r.y >= S.y - 0.5 && r.x + r.w <= S.r + 0.5 && r.y + r.h <= S.b + 0.5;
  const outside = els.filter(el => !(el.dataset.role === 'trust' && spec.band) && rects[el.dataset.role].some(r => !inside(r))).map(el => LABEL[el.dataset.role]);
  out.push({ key: 'safe', ok: !outside.length, text: outside.length ? `Outside the safe zone: ${outside.join(', ')}` : `Inside Meta’s safe zones${spec.zones?.bottom ? ' (top and bottom kept clear for the app)' : ''}` });
  const sizes = els.map(el => [el.dataset.role, parseFloat(getComputedStyle(el.querySelector('[data-text]') || el).fontSize)]);
  const tooSmall = sizes.filter(([r, px]) => px < (MIN_U[r] || 24) * spec.u - 0.5);
  out.push({ key: 'size', ok: !tooSmall.length, text: tooSmall.length ? `Too small to read on a phone: ${tooSmall.map(x => LABEL[x[0]]).join(', ')}` : `Readable on a phone (smallest ${Math.round(Math.min(...sizes.map(x => x[1])) / spec.u)}px at 1080 wide)` });
  let worst = 99; let worstRole = '';
  for (const el of els) {
    const t = el.querySelector('[data-text]') || el;
    const px = parseFloat(getComputedStyle(t).fontSize); const need = px >= 54 * spec.u ? 3 : 4.5;
    const c = contrastOf(t, el, ad, spec, R, k);
    if (c / need < worst) { worst = c / need; worstRole = `${LABEL[el.dataset.role]} ${c.toFixed(1)}:1`; }
  }
  out.push({ key: 'contrast', ok: worst >= 1, text: worst >= 1 ? `Stands out from the photo (lowest: ${worstRole})` : `Hard to read on the photo: ${worstRole}` });
  const hier = type.ss ? type.hs / type.ss : 9;
  out.push({ key: 'hierarchy', ok: hier >= 2, text: hier >= 2 ? `Clear hierarchy (headline ${type.ss ? `${hier.toFixed(1)}×` : 'leads'})` : 'Headline and subtitle too close in size' });
  const off = els.filter((el) => { const t = el.querySelector('[data-text]') || el; return norm(t.textContent) !== norm(words[WORD[el.dataset.role] || el.dataset.role]); }).map(el => LABEL[el.dataset.role]);
  out.push({ key: 'copy', ok: !off.length, text: off.length ? `Words differ from the brief: ${off.join(', ')}` : 'Words exactly as written' });
  return { checks: out, rects };
}
const WORD = { badge: 'offer' };
const LABEL = { badge: 'offer', eyebrow: 'eyebrow', hl: 'headline', sub: 'subtitle', cta: 'button', trust: 'trust line' };

function contrastOf(t, el, ad, spec, R, k) {
  const fg = cssRgb(getComputedStyle(t).color);
  for (let n = t; n && n !== ad; n = n.parentElement) {   // a solid pill / band behind the words
    const c = cssRgb(getComputedStyle(n).backgroundColor);
    if (c.length >= 3 && (c.length < 4 || c[3] > 0.9) && !/rgba\(0, 0, 0, 0\)/.test(getComputedStyle(n).backgroundColor)) return ratio(fg, c);
  }
  const vals = [];
  for (const r of inkRects(t, R, k)) for (let i = 0; i < 16; i++) for (let j = 0; j < 5; j++) vals.push(ratio(fg, paintAt(spec, r.x + (i + 0.5) * r.w / 16, r.y + (j + 0.5) * r.h / 5)));
  vals.sort((a, b) => a - b);
  return vals.length ? vals[Math.floor(vals.length * 0.1)] : 21;
}

function overlay(ad, spec, rects) {
  const S = safeArea(spec.w, spec.h, spec.zones); const svg = ad.querySelector('.qa');
  const box = (r, cls) => `<rect class="${cls}" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}"/>`;
  svg.innerHTML = box({ x: S.x, y: S.y, w: S.r - S.x, h: S.b - S.y }, 'safe') + spec.keep.map(kp => box(kp, 'keep')).join('') + Object.values(rects).flat().map(r => box(r, 'ink')).join('');
}

// ── the measured layers for Figma ────────────────────────────────────────────
function toFigma(ad, spec, F, k, names = {}) {
  const R = ad.getBoundingClientRect();
  const out = [];
  for (const L of spec.layers) {
    const box = { x: Math.round(L.x * 100) / 100, y: Math.round(L.y * 100) / 100, w: Math.round(L.w * 100) / 100, h: Math.round(L.h * 100) / 100 };
    if (L.t === 'fill') out.push({ kind: 'fill', name: L.name || 'Background', ...box, color: L.color });
    else if (L.t === 'photo' && spec.photoId) out.push({ kind: 'image', name: L.name || 'Photo', image: spec.photoId, ...box, crop: { ox: L.ox, oy: L.oy, dw: L.dw, dh: L.dh } });
    else if (L.t === 'grad') out.push({ kind: 'gradient', name: L.name || 'Fade', ...box, color: L.color, dir: L.dir, stops: L.stops });
    else if (L.t === 'shadow') out.push({ kind: 'shadow', name: L.name || 'Shadow', ...box });
    else if (L.t === 'cut' && L.image) { const D = cutDraw(L); out.push({ kind: 'image', name: L.name || 'Product', image: L.image, ...box, crop: D }); }
  }
  const fontOf = { badge: F.cta, eyebrow: F.cta, hl: F.headline, sub: F.body, cta: F.cta, trust: F.body };
  const nameOf = { badge: names.badge || 'Badge', eyebrow: 'Eyebrow', hl: names.headline || 'Headline', sub: names.subhead || 'Subhead', cta: names.cta || 'CTA', trust: names.legal || 'Trust' };
  const text = (t, role) => {
    const cs = getComputedStyle(t);
    const size = parseFloat(cs.fontSize);
    const lh = cs.lineHeight === 'normal' ? size * 1.2 : parseFloat(cs.lineHeight);
    const f = fontOf[role];
    return {
      lines: linesOf(t), size: Math.round(size * 100) / 100, lineHeight: Math.round(lh * 100) / 100,
      tracking: cs.letterSpacing === 'normal' ? 0 : Math.round(parseFloat(cs.letterSpacing) * 100) / 100,
      font: { family: f.family, style: f.style, weight: f.weight }, color: rgbHex(cssRgb(cs.color)),
      upper: cs.textTransform === 'uppercase', align: cs.textAlign === 'center' ? 'CENTER' : 'LEFT',
    };
  };
  for (const el of ad.querySelectorAll('[data-role]')) {
    const role = el.dataset.role;
    const b = frameRect(el, R, k);
    if (role === 'rule') { out.push({ kind: 'fill', name: 'Accent', ...b, color: rgbHex(cssRgb(getComputedStyle(el).backgroundColor)) }); continue; }
    if (role === 'cta' || role === 'badge') {
      out.push({ kind: 'pill', name: nameOf[role], role, ...b, radius: b.h / 2, fill: rgbHex(cssRgb(getComputedStyle(el).backgroundColor)), text: text(el, role) });
      continue;
    }
    if (role === 'trust') {
      const svg = el.querySelector('svg.stars');
      if (svg) { const sb = frameRect(svg, R, k); const color = svg.querySelector('polygon')?.getAttribute('fill'); out.push({ kind: 'stars', name: 'Stars', ...sb, n: 5, color }); }
      const t = el.querySelector('[data-text]');
      out.push({ kind: 'text', name: nameOf.trust, role, ...frameRect(t, R, k), ...text(t, role) });
      continue;
    }
    out.push({ kind: 'text', name: nameOf[role], role, ...b, ...text(el, role) });
  }
  out.push({ kind: 'safe', name: 'Safe zone', x: 0, y: 0, w: spec.w, h: spec.h, safe: spec.zones || {} });
  return out;
}

// ── one draft at one size ───────────────────────────────────────────────────
/**
 * Keep the words' box off the product and people. For each one it touches, the box is cut on the side that leaves the
 * most room — above, left of, right of or below it — but never below a usable size and never off the frame. If no cut
 * leaves enough room the box stays, and the overlap check says so.
 */
export function capRegion(r, spec) {
  let out = { ...r };
  const gap = Math.round(28 * spec.u);
  const minW = 360 * spec.u; const minH = 150 * spec.u;
  for (const kp of spec.keep) {
    if (!hit(out, kp)) continue;
    const cuts = [
      { ...out, h: kp.y - gap - out.y },                                                     // 0 end above it
      { ...out, w: kp.x - gap - out.x },                                                     // 1 stop left of it
      { ...out, x: kp.x + kp.w + gap, w: out.x + out.w - (kp.x + kp.w + gap) },              // 2 start right of it
      { ...out, y: kp.y + kp.h + gap, h: out.y + out.h - (kp.y + kp.h + gap) },              // 3 start below it
    ];
    // the layout's own direction first (words on top stay on top…), unless another side has far more room
    const order = r.justify === 'end' ? [3, 0, 1, 2] : r.justify === 'start' ? [0, 1, 2, 3] : [1, 2, 0, 3];
    const ok = order.map(i => cuts[i]).filter(o => o.w >= minW && o.h >= minH);
    if (ok.length) { const best = Math.max(...ok.map(o => o.w * o.h)); out = ok.find(o => o.w * o.h >= best * 0.6); }
  }
  if (spec.band) out.h = Math.min(out.h, spec.band.y - gap - out.y);
  out.x = Math.max(0, out.x); out.w = Math.min(out.w, spec.w - out.x);
  out = { ...out, h: Math.max(120 * spec.u, Math.min(out.h, spec.h - out.y)) };
  return out;
}

function addVeil(spec, P) {
  const v = spec.veil; if (!v) return spec;
  const color = spec.on === 'dark' ? P.ink : P.paper;
  const r = spec.region;
  let L;
  if (v.dir === 'right') L = { t: 'grad', name: 'Veil', x: 0, y: 0, w: Math.min(spec.w, r.x + r.w + 160 * spec.u), h: spec.h, color, dir: 'right', stops: [[0, 0.9], [0.6, 0.78], [1, 0]] };
  else if (v.dir === 'left') { const x = Math.max(0, r.x - 160 * spec.u); L = { t: 'grad', name: 'Veil', x, y: 0, w: spec.w - x, h: spec.h, color, dir: 'left', stops: [[0, 0.9], [0.6, 0.78], [1, 0]] }; } else L = { t: 'grad', name: 'Veil', x: 0, y: 0, w: spec.w, h: Math.min(spec.h, r.y + r.h + 140 * spec.u), color, dir: 'down', stops: [[0, 0.88], [0.62, 0.72], [1, 0]] };
  const at = spec.layers.findIndex(l => l.name === 'Band');
  const layers = [...spec.layers]; layers.splice(at < 0 ? layers.length : at, 0, L);
  return { ...spec, layers };
}

/** "auto" type colour: dark type on a light patch, white type on a dark one (measured under the words' box). */
function autoOn(spec) {
  const r = spec.region; let L = 0; let n = 0;
  for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) { L += lum(paintAt(spec, r.x + (i + 0.5) * r.w / 12, r.y + (j + 0.5) * r.h / 12)); n++; }
  return L / n > 0.36 ? 'light' : 'dark';
}

/**
 * Lay out one draft at one size into `host` (shown `width` px wide), fit, check, fix, measure.
 * opts: { size: '900x1600', zones, layout, words, photo: { src, id, w, h, subject, keep, wall, text_found }, cutout,
 *         fonts (fonts.js), lane, names (the team's layer names), extraChecks: [{ key, ok, text }] }
 * → { ok, checks, fixes, figma (measured layers), on, layout }
 */
export async function renderDraft(host, opts) {
  ensureStyle();
  const [w, h] = String(opts.size).split('x').map(Number);
  const u = w / 1080;
  const P = PALETTES[opts.lane] || PALETTES.Particle;
  const F = opts.fonts;
  const photo = opts.photo || null;
  const [pixPhoto, pixCut] = await Promise.all([loadPixels(photo?.src), loadPixels(opts.cutout?.src)]);
  const ph = photo && (photo.w || pixPhoto) ? { ...photo, w: photo.w || pixPhoto.nw, h: photo.h || pixPhoto.nh } : { w: 900, h: 1600, subject: { x: 0.55, y: 0.35, w: 0.3, h: 0.4 }, keep: [] };
  const trim = opts.cutout ? trimOf(pixCut) : null;
  const cut = opts.cutout && trim ? { ...opts.cutout, w: trim.w, h: trim.h, trim } : null;   // no readable cut-out → the layout goes without it
  const base = buildLayout(opts.layout, { w, h, zones: opts.zones, photo: ph, cutout: cut, words: opts.words, palette: P });
  const k = opts.width / w;
  host.style.width = `${opts.width}px`; host.style.height = `${Math.round(h * k)}px`;
  const spec0 = { ...base, w, h, u, zones: opts.zones, photoSrc: photo?.src || null, photoId: photo?.id || null, pix: { photo: pixPhoto, cutout: pixCut } };

  // the tries, cheapest first: as laid out → with a veil → words moved down → white/dark type flipped
  const autoType = spec0.on === 'auto';
  const tries = [];
  const steps = spec0.slide ? Math.floor(spec0.slide.max / spec0.slide.step) + 1 : 1;
  for (let s = 0; s < steps; s++) tries.push({ dy: s * (spec0.slide?.step || 0), veil: false, flip: false });
  if (spec0.veil) for (let s = 0; s < Math.min(steps, 6); s++) tries.push({ dy: s * (spec0.slide?.step || 0), veil: true, flip: false });
  if (autoType) { tries.push({ dy: 0, veil: false, flip: true }); if (spec0.veil) tries.push({ dy: 0, veil: true, flip: true }); }

  const run = (t) => {
    let spec = { ...spec0, region: capRegion({ ...spec0.region, y: spec0.region.y + t.dy, h: spec0.region.h - (spec0.slide ? t.dy : 0) }, spec0) };
    if (autoType) spec.on = autoOn(spec);
    if (t.flip) spec.on = spec.on === 'light' ? 'dark' : 'light';
    if (t.veil) spec = addVeil(spec, P);
    host.innerHTML = adHTML(spec, opts.words, F, P, u);
    const ad = host.firstElementChild; ad.style.transform = `scale(${k})`;
    const log = [];
    const type = fitType(ad, spec, log);
    const res = check(ad, spec, opts.words, type, k);
    const fails = res.checks.filter(c => !c.ok).length;
    return { spec, ad, type, res, log, fails, t };
  };
  let best = null;
  for (const t of tries) {
    const r = run(t);
    if (!best || r.fails < best.fails) best = r;
    if (!r.fails) break;
  }
  if (best.ad !== host.firstElementChild) best = run(best.t);   // keep the best try on screen
  const fixes = [...best.log];
  if (best.t.dy) fixes.push(`words moved ${Math.round(best.t.dy / u)}px down, off a busy patch`);
  if (best.t.veil) fixes.push('a soft veil behind the words so they read');
  if (best.t.flip) fixes.push(`${best.spec.on === 'dark' ? 'white' : 'dark'} type for contrast`);
  const checks = [...best.res.checks];
  if (photo) checks.push(photo.text_found
    ? { key: 'photo', ok: false, text: 'The photo has words of its own — make a new photo' }
    : { key: 'photo', ok: true, text: photo.id ? 'Photo has no words of its own' : 'Photo' });
  else checks.push({ key: 'photo', ok: false, text: 'No photo yet' });
  for (const c of opts.extraChecks || []) checks.push(c);
  overlay(best.ad, best.spec, best.res.rects);
  return {
    ok: checks.every(c => c.ok), checks, fixes, on: best.spec.on, layout: opts.layout,
    figma: toFigma(best.ad, best.spec, F, k, opts.names || {}),
  };
}

/** One list for several sizes: a check passes only if it passes on every size. */
export function mergeChecks(results) {   // results: [{ size, checks }]
  const keys = [...new Set(results.flatMap(r => r.checks.map(c => c.key)))];
  return keys.map((key) => {
    const cs = results.map(r => ({ size: r.size, c: r.checks.find(c => c.key === key) })).filter(x => x.c);
    const bad = cs.filter(x => !x.c.ok);
    if (!bad.length) return cs[0].c;
    return { key, ok: false, text: `${bad[0].c.text} (${bad.map(b => sizeLabel(b.size)).join(', ')})` };
  });
}
export const sizeLabel = (s) => ({ '900x1600': '9:16', '1080x1920': '9:16', '1080x1350': '4:5', '1200x1200': '1:1', '1080x1080': '1:1', '1200x628': '1.91:1' }[s] || s);
