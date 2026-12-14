// SWIPE 🃏 builder — draws CP Panel's build plans in this Figma file (Tomer's spec, 30 Nov 2026).
// 13 Dec 2026: drafts from the new Swipe arrive as measured layers (kind 'design') and are drawn exactly as measured.
// It only ever draws the list of layers in a plan; nothing from the model runs as code. It refuses a plan for another
// file, only removes nodes it made itself (plugin data "swipe"), and locks the snapshots of the real page.
figma.showUI(__html__, { width: 380, height: 460, themeColors: true });
const send = (m) => figma.ui.postMessage(m);

const hex = (h) => { const n = parseInt(String(h || '#000000').slice(1), 16); return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 }; };
const solid = (h, opacity) => [{ type: 'SOLID', color: hex(h), opacity: opacity == null ? 1 : opacity }];
const fonts = new Map();
async function font(want) {
  const key = `${want.family}/${want.style}`;
  if (fonts.has(key)) return fonts.get(key);
  const tries = [want, { family: want.family, style: 'Black' }, { family: want.family, style: 'ExtraBold Italic' }, { family: want.family, style: 'Bold' }, want.fallback || { family: 'Inter', style: 'Bold' }, { family: 'Inter', style: 'Regular' }];
  for (const f of tries) {
    try { await figma.loadFontAsync({ family: f.family, style: f.style }); fonts.set(key, { family: f.family, style: f.style }); return fonts.get(key); } catch (e) { /* next */ }
  }
  throw new Error('No usable font');
}
const images = new Map();   // image id / snapshot index → Figma image hash

async function draw(frame, l) {
  let node;
  if (l.kind === 'rect' || l.kind === 'ellipse') {
    node = l.kind === 'rect' ? figma.createRectangle() : figma.createEllipse();
    node.resize(Math.max(1, l.w), Math.max(1, l.h));
    if (l.image != null && images.has(`img:${l.image}`)) {
      node.fills = [{ type: 'IMAGE', scaleMode: 'FILL', imageHash: images.get(`img:${l.image}`) }];
      node.setPluginData('swipe-role', l.role || 'bg-image');
    } else node.fills = solid(l.fill, l.opacity);
    if (l.radius && l.kind === 'rect') node.cornerRadius = l.radius;
    // frosted panels: blur what's behind them (the picture-to-layers rebuild, 1 Dec 2026)
    if (Array.isArray(l.effects)) node.effects = l.effects.filter(e => e && /^(BACKGROUND|LAYER)_BLUR$/.test(e.type)).map(e => ({ type: e.type, radius: Math.max(0, Math.min(250, Number(e.radius) || 0)), visible: true, blurType: 'NORMAL' }));
  } else if (l.kind === 'scrim') {
    node = figma.createRectangle();
    node.resize(l.w, l.h);
    const c = hex(l.color);
    node.fills = [{ type: 'GRADIENT_LINEAR', gradientTransform: [[0, 1, 0], [-1, 0, 1]], gradientStops: l.stops.map(([p, a]) => ({ position: p, color: Object.assign({}, c, { a }) })) }];
  } else if (l.kind === 'text') {
    node = figma.createText();
    node.fontName = await font(l.font || { family: 'Inter', style: 'Bold' });
    node.characters = String(l.text || '');
    node.fontSize = Math.max(8, l.size || 24);
    node.fills = solid(l.color || '#FFFFFF');
    node.textAlignHorizontal = l.align || 'LEFT';
    if (l.tracking) node.letterSpacing = { unit: 'PERCENT', value: l.tracking };
    node.lineHeight = { unit: 'PERCENT', value: l.lineHeight || (l.font && /Condensed/.test(l.font.family) ? 92 : 125) };
    if (l.textCase === 'UPPER') node.textCase = 'UPPER';
    node.textAutoResize = 'HEIGHT';
    node.resize(Math.max(20, l.w), node.height);
    if (l.opacity != null) node.opacity = l.opacity;
  } else if (l.kind === 'safe') {
    node = figma.createFrame();
    node.resize(l.w, l.h); node.fills = []; node.clipsContent = true;
    const s = l.safe || {};
    const band = (x, y, w, h) => { if (w <= 0 || h <= 0) return; const r = figma.createRectangle(); node.appendChild(r); r.x = x; r.y = y; r.resize(w, h); r.fills = solid('#F5EDA0', 0.55); r.name = 'Safe zone'; };
    band(0, 0, l.w, s.top || 0); band(0, l.h - (s.bottom || 0), l.w, s.bottom || 0); band(0, 0, s.left || 0, l.h); band(l.w - (s.right || 0), 0, s.right || 0, l.h);
    node.locked = true; node.visible = false;
  }
  if (!node) return null;
  node.name = l.name;
  frame.appendChild(node);
  node.x = l.x; node.y = l.y;
  if (l.kind !== 'safe') {
    if (l.visible === false) node.visible = false;
    if (l.locked) node.locked = true;
  }
  if (l.label && l.kind === 'rect') {
    const t = figma.createText();
    t.fontName = await font({ family: 'Inter', style: 'Medium' });
    t.characters = l.label; t.fontSize = Math.max(14, Math.round(l.w * 0.06)); t.fills = solid('#9AA0B4');
    t.textAlignHorizontal = 'CENTER'; t.textAutoResize = 'HEIGHT'; t.resize(l.w, t.height); t.name = l.name;
    frame.appendChild(t); t.x = l.x; t.y = l.y + Math.round(l.h / 2 - t.height / 2);
  }
  return node;
}

// ── copied hand-made ads: the designer's frame redrawn from CP's spec (Tomer, 1 Dec 2026) ──
let fontList = null;
let svgText = new Map();
const WEIGHTS = { 100: ['Thin', 'Hairline'], 200: ['ExtraLight', 'UltraLight'], 300: ['Light'], 400: ['Regular', 'Book', 'Normal', 'Roman'], 500: ['Medium'], 600: ['SemiBold', 'DemiBold'], 700: ['Bold'], 800: ['ExtraBold', 'Heavy'], 900: ['Black', 'Heavy', 'Ultra'] };
const squash = (s) => String(s || '').replace(/[\s-]/g, '').toLowerCase();
async function resolveFont(st) {
  const fam = st.family || 'Inter';
  const key = `R|${fam}|${st.style || ''}|${st.weight || ''}|${st.italic ? 1 : 0}`;
  if (fonts.has(key)) return fonts.get(key);
  if (!fontList) fontList = await figma.listAvailableFontsAsync();
  const styles = fontList.filter(f => f.fontName.family === fam).map(f => f.fontName.style);
  let style = st.style && styles.includes(st.style) ? st.style : null;
  if (!style && styles.length) {
    const names = WEIGHTS[Math.round((st.weight || 400) / 100) * 100] || ['Regular'];
    const italic = !!st.italic || /italic/i.test(st.style || '');
    style = styles.find(s => names.some(n => squash(s).startsWith(squash(n))) && /italic/i.test(s) === italic) || styles.find(s => /regular/i.test(s)) || styles[0];
  }
  let out = null;
  if (style) { try { await figma.loadFontAsync({ family: fam, style }); out = { family: fam, style }; } catch (e) { out = null; } }
  if (!out) out = await font({ family: fam, style: st.style || 'Regular', fallback: { family: 'Inter', style: (st.weight || 400) >= 600 ? 'Bold' : 'Regular' } });
  fonts.set(key, out);
  return out;
}
function gradT(h) {
  if (!h || h.length < 3) return [[1, 0, 0], [0, 1, 0]];
  const a = h[1].x - h[0].x, b = h[2].x - h[0].x, c = h[0].x, d = h[1].y - h[0].y, e = h[2].y - h[0].y, f = h[0].y;
  const det = a * e - b * d || 1;
  return [[e / det, -b / det, (b * f - e * c) / det], [-d / det, a / det, (d * c - a * f) / det]];
}
function toPaint(p) {
  const op = p.opacity == null ? 1 : p.opacity;
  if (p.type === 'SOLID') return { type: 'SOLID', color: p.color, opacity: op };
  if (/^GRADIENT_/.test(p.type)) return { type: p.type, gradientTransform: gradT(p.handles), gradientStops: (p.stops || []).map(s => ({ position: s.position, color: s.color })), opacity: op };
  if (p.type === 'IMAGE') {
    const k = p.image != null ? `img:${p.image}` : `ref:${p.ref}`;
    if (!images.has(k)) return null;
    if (p.scaleMode === 'CROP' && p.transform) return { type: 'IMAGE', scaleMode: 'CROP', imageTransform: p.transform, imageHash: images.get(k), opacity: op };
    return { type: 'IMAGE', scaleMode: p.scaleMode === 'CROP' ? 'FILL' : (p.scaleMode || 'FILL'), imageHash: images.get(k), opacity: op };
  }
  return null;
}
const toPaints = (l) => (l || []).map(toPaint).filter(Boolean);
const toEffects = (l) => (l || []).map(e => (/SHADOW/.test(e.type)
  ? { type: e.type, color: e.color, offset: e.offset || { x: 0, y: 0 }, radius: e.radius || 0, spread: e.spread || 0, visible: true, blendMode: 'NORMAL' }
  : { type: e.type, radius: e.radius || 0, visible: true, blurType: 'NORMAL' }));
async function styleRange(t, a, b, s) {
  if (b <= a) return;
  try {
    if (s.family || s.style || s.weight) t.setRangeFontName(a, b, await resolveFont({ family: s.family || t.fontName.family, style: s.style, weight: s.weight, italic: s.italic }));
    if (s.size) t.setRangeFontSize(a, b, s.size);
    const f = toPaints(s.fills); if (f.length) t.setRangeFills(a, b, f);
    if (s.textCase) t.setRangeTextCase(a, b, s.textCase);
    if (s.decoration) t.setRangeTextDecoration(a, b, s.decoration);
    if (s.tracking != null) t.setRangeLetterSpacing(a, b, { unit: 'PIXELS', value: s.tracking });
    if (s.lineHeight) t.setRangeLineHeight(a, b, s.lineHeight);
  } catch (e) { /* keep the base style */ }
}
function shrinkToFit(t, n, st) {
  let lh = st.lineHeight && st.lineHeight.unit === 'PIXELS' ? st.lineHeight.value : null;
  let tr = st.tracking != null ? st.tracking : null;
  for (let g = 0; g < 30 && t.height > n.h * 1.04 && t.fontSize > 8; g++) {
    t.fontSize = Math.max(8, t.fontSize * 0.95);
    if (lh) { lh *= 0.95; t.lineHeight = { unit: 'PIXELS', value: lh }; }
    if (tr) { tr *= 0.95; t.letterSpacing = { unit: 'PIXELS', value: tr }; }
  }
}
async function drawText(parent, n) {
  const t = figma.createText();
  parent.appendChild(t);
  const st = n.style || {};
  t.fontName = await resolveFont(st);
  const raw = String(n.chars || '');
  const accents = []; let plain = raw;
  if (n.replaced && raw.indexOf('**') >= 0) { plain = ''; raw.split('**').forEach((p, i) => { if (i % 2 === 1) accents.push([plain.length, plain.length + p.length]); plain += p; }); }
  t.characters = plain || ' ';
  if (st.size) t.fontSize = st.size;
  if (st.align) t.textAlignHorizontal = st.align;
  if (st.valign) t.textAlignVertical = st.valign;
  if (st.tracking != null) t.letterSpacing = { unit: 'PIXELS', value: st.tracking };
  if (st.lineHeight) t.lineHeight = st.lineHeight;
  if (st.textCase && st.textCase !== 'ORIGINAL') { try { t.textCase = st.textCase; } catch (e) { /* not in this font */ } }
  if (st.decoration) { try { t.textDecoration = st.decoration; } catch (e) { /* */ } }
  const fills = toPaints(n.fills && n.fills.length ? n.fills : st.fills);
  t.fills = fills;
  if (n.overrides && n.table) {
    if (!n.replaced) {
      for (let i = 0; i < n.overrides.length;) { const id = n.overrides[i]; let j = i; while (j < n.overrides.length && n.overrides[j] === id) j++; if (id && n.table[id]) await styleRange(t, i, Math.min(j, plain.length), n.table[id]); i = j; }
    } else if (accents.length) {
      const count = {}; for (const id of n.overrides) if (id) count[id] = (count[id] || 0) + 1;
      const top = Object.keys(count).sort((x, y) => count[y] - count[x])[0];
      if (top && n.table[top]) for (const [a, b] of accents) await styleRange(t, a, b, n.table[top]);
    }
  }
  t.x = n.x; t.y = n.y;
  const ar = st.autoResize;
  if (ar === 'WIDTH_AND_HEIGHT') {
    t.textAutoResize = 'WIDTH_AND_HEIGHT';
    if (n.replaced) {
      if (t.width > n.w * 1.05) { t.textAutoResize = 'HEIGHT'; t.resize(Math.max(1, n.w), t.height); shrinkToFit(t, n, st); }
      else if (st.align === 'CENTER') t.x = n.x + (n.w - t.width) / 2;
      else if (st.align === 'RIGHT') t.x = n.x + n.w - t.width;
    }
  } else {
    t.textAutoResize = 'HEIGHT'; t.resize(Math.max(1, n.w), t.height);
    if (n.replaced) shrinkToFit(t, n, st);
    if (ar !== 'HEIGHT') { t.textAutoResize = 'NONE'; t.resize(Math.max(1, n.w), Math.max(1, n.h)); }
  }
  return t;
}
async function drawNode(parent, n) {
  let node = null;
  if (n.type === 'FRAME') {
    node = figma.createFrame(); parent.appendChild(node);
    node.resize(Math.max(0.01, n.w), Math.max(0.01, n.h));
    node.fills = toPaints(n.fills); node.clipsContent = !!n.clips;
    for (const c of n.children || []) await drawNode(node, c);
  } else if (n.type === 'RECTANGLE' || n.type === 'ELLIPSE') {
    node = n.type === 'RECTANGLE' ? figma.createRectangle() : figma.createEllipse(); parent.appendChild(node);
    node.resize(Math.max(0.01, n.w), Math.max(0.01, n.h));
    node.fills = toPaints(n.fills);
  } else if (n.type === 'TEXT') {
    node = await drawText(parent, n);
  } else if (n.type === 'SVG') {
    const svg = svgText.get(n.id);
    if (!svg) return null;
    try { node = figma.createNodeFromSvg(svg); parent.appendChild(node); node.fills = []; node.clipsContent = false; } catch (e) { return null; }
  }
  if (!node) return null;
  node.name = n.name || node.name;
  if (n.type !== 'TEXT') { node.x = n.x; node.y = n.y; }
  if (n.strokes && 'strokes' in node && n.type !== 'SVG') { node.strokes = toPaints(n.strokes); node.strokeWeight = n.strokeWeight || 1; try { node.strokeAlign = n.strokeAlign || 'INSIDE'; } catch (e) { /* */ } }
  if ('cornerRadius' in node && n.type !== 'SVG') {
    if (n.radii) { node.topLeftRadius = n.radii[0]; node.topRightRadius = n.radii[1]; node.bottomRightRadius = n.radii[2]; node.bottomLeftRadius = n.radii[3]; }
    else if (n.radius) node.cornerRadius = n.radius;
  }
  if (n.effects && 'effects' in node) { try { node.effects = toEffects(n.effects); } catch (e) { /* */ } }
  if (n.opacity != null) node.opacity = n.opacity;
  if (n.blend) { try { node.blendMode = n.blend; } catch (e) { /* */ } }
  if ((n.fills || []).some(p => p.type === 'IMAGE' && p.image != null)) node.setPluginData('swipe-role', 'bg-image');
  return node;
}
/** A copied hand-made ad into a Swipe frame: same size → drawn straight in; another size → drawn at its size and scaled. */
async function drawClone(fr, f) {
  const spec = f.clone;
  const same = !f.clone_size || (Math.abs(f.clone_size.w - f.w) <= 1 && Math.abs(f.clone_size.h - f.h) <= 1);
  if (same) {
    fr.fills = toPaints(spec.fills);
    for (const c of spec.children || []) await drawNode(fr, c);
    return;
  }
  const inner = await drawNode(fr, Object.assign({}, spec, { x: 0, y: 0 }));
  if (inner) { inner.name = 'Design'; inner.rescale(f.w / f.clone_size.w); }
}

// ── the new Swipe's drafts (13 Dec 2026): the layers the ticket screen measured, drawn 1:1 ──
const rgba = (h, a) => Object.assign({}, hex(h), { a: a });
const GRAD = { down: [[0, 1, 0], [-1, 0, 1]], up: [[0, -1, 1], [1, 0, 0]], right: [[1, 0, 0], [0, 1, 0]], left: [[-1, 0, 1], [0, 1, 0]] };
/** Text set line by line, as measured. The real font can be a touch wider than the browser's stand-in: then it shrinks
 *  to the measured width — it never wraps into new lines. */
async function drawLines(parent, l) {
  const t = figma.createText();
  parent.appendChild(t);
  t.fontName = await resolveFont({ family: l.font && l.font.family, style: l.font && l.font.style, weight: l.font && l.font.weight });
  t.characters = (l.lines || []).join('\n') || ' ';
  let size = Math.max(4, l.size || 24); let lh = Math.max(4, l.lineHeight || size * 1.2); let tr = l.tracking || 0;
  const apply = () => { t.fontSize = size; t.lineHeight = { unit: 'PIXELS', value: lh }; t.letterSpacing = { unit: 'PIXELS', value: tr }; };
  apply();
  if (l.upper) { try { t.textCase = 'UPPER'; } catch (e) { /* */ } }
  t.fills = solid(l.color || '#000000');
  t.textAlignHorizontal = l.align === 'CENTER' ? 'CENTER' : 'LEFT';
  t.textAutoResize = 'WIDTH_AND_HEIGHT';
  for (let n = 0; n < 40 && l.w && t.width > l.w * 1.02 + 1 && size > 6; n++) { size *= 0.97; lh *= 0.97; tr *= 0.97; apply(); }
  t.x = l.align === 'CENTER' ? l.x + (l.w - t.width) / 2 : l.x; t.y = l.y;
  t.name = l.name || 'Text';
  return t;
}
async function drawDesign(fr, layers) {
  fr.fills = [];
  for (const l of layers || []) {
    let node = null;
    const w = Math.max(1, l.w || 1); const h = Math.max(1, l.h || 1);
    if (l.kind === 'fill' || l.kind === 'image' || l.kind === 'gradient') {
      node = figma.createRectangle(); fr.appendChild(node); node.resize(w, h);
      if (l.kind === 'fill') node.fills = solid(l.color);
      else if (l.kind === 'gradient') {
        const c = l.color || '#000000';
        node.fills = [{ type: 'GRADIENT_LINEAR', gradientTransform: GRAD[l.dir] || GRAD.down, gradientStops: (l.stops || [[0, 1], [1, 0]]).map(s => ({ position: Math.max(0, Math.min(1, s[0])), color: rgba(c, Math.max(0, Math.min(1, s[1]))) })) }];
      } else {
        const hash = images.get('img:' + l.image);
        if (!hash) node.fills = solid('#D9D9D9');
        else if (l.crop && l.crop.dw && l.crop.dh) node.fills = [{ type: 'IMAGE', scaleMode: 'CROP', imageHash: hash, imageTransform: [[w / l.crop.dw, 0, -l.crop.ox / l.crop.dw], [0, h / l.crop.dh, -l.crop.oy / l.crop.dh]] }];
        else node.fills = [{ type: 'IMAGE', scaleMode: 'FIT', imageHash: hash }];
        node.setPluginData('swipe-role', l.name === 'Product' ? 'product' : 'bg-image');
      }
    } else if (l.kind === 'shadow') {
      node = figma.createEllipse(); fr.appendChild(node); node.resize(w, h);
      node.fills = [{ type: 'GRADIENT_RADIAL', gradientTransform: [[1, 0, 0], [0, 1, 0]], gradientStops: [{ position: 0, color: rgba('#030B2E', 0.28) }, { position: 1, color: rgba('#030B2E', 0) }] }];
    } else if (l.kind === 'text') {
      await drawLines(fr, l);
      continue;
    } else if (l.kind === 'pill') {
      const r = figma.createRectangle(); fr.appendChild(r); r.resize(w, h); r.cornerRadius = l.radius || h / 2; r.fills = solid(l.fill); r.x = l.x; r.y = l.y; r.name = 'Button';
      const t = await drawLines(fr, Object.assign({}, l.text, { x: 0, y: 0, w: w * 0.9, name: (l.name || 'CTA') + ' text', align: 'LEFT' }));
      t.x = l.x + (w - t.width) / 2; t.y = l.y + (h - t.height) / 2;
      const g = figma.group([r, t], fr); g.name = l.name || 'CTA';
      continue;
    } else if (l.kind === 'stars') {
      // the stars fit the measured box: never wider than it (they ran into the words when the browser had squeezed them)
      const kids = []; const n = l.n || 5; const s = Math.max(1, Math.min(h, w / (n + (n - 1) * 0.18))); const gap = s * 0.18;
      for (let i = 0; i < n; i++) {
        const st = figma.createStar(); fr.appendChild(st); st.pointCount = 5; st.innerRadius = 0.38; st.resize(s, s);
        st.x = l.x + i * (s + gap); st.y = l.y + (h - s) / 2; st.fills = solid(l.color || '#F5EDA0'); st.name = 'Star'; kids.push(st);
      }
      const g = figma.group(kids, fr); g.name = l.name || 'Stars';
      continue;
    } else if (l.kind === 'safe') {
      await draw(fr, { kind: 'safe', name: 'Safe zone', x: 0, y: 0, w: l.w, h: l.h, safe: l.safe });
      continue;
    }
    if (!node) continue;
    node.name = l.name || 'Layer'; node.x = l.x; node.y = l.y;
  }
}

function checkFile(p) {
  if (figma.fileKey && figma.fileKey !== p.file_key) throw new Error(`This plan is for “${p.file_name}”, not this file`);
  if (!figma.fileKey && figma.root.name !== p.file_name) throw new Error(`This plan is for “${p.file_name}” — open that file and run the plugin there`);
}

async function build(plan, bytes) {
  checkFile(plan);
  for (const [k, b] of Object.entries(bytes)) { try { images.set(k, figma.createImage(new Uint8Array(b)).hash); } catch (e) { /* too big for Figma (over 4096 px) — that layer keeps no picture */ } }
  svgText = new Map(Object.entries(plan.svgs || {}));
  let page = figma.root.children.find(p => p.name === plan.page_name);
  if (!page) { page = figma.createPage(); page.name = plan.page_name; }
  await page.loadAsync();
  // fresh snapshots of the real page (only Swipe's own snapshot nodes are replaced)
  for (const n of page.children.filter(n => n.getPluginData('swipe') === 'snapshot')) n.remove();
  for (const [i, s] of plan.snapshot.entries()) {
    const holder = s.kind === 'section' ? figma.createSection() : figma.createFrame();
    page.appendChild(holder);
    holder.name = s.name; holder.x = s.x; holder.y = s.y;
    if (s.kind === 'section') holder.resizeWithoutConstraints(s.w, s.h); else { holder.resize(s.w, s.h); holder.fills = []; }
    if (s.img != null && images.has(`snap:${i}`)) {
      const r = figma.createRectangle(); holder.appendChild(r); r.x = 0; r.y = 0; r.resize(s.w, s.h);
      r.fills = [{ type: 'IMAGE', scaleMode: 'FILL', imageHash: images.get(`snap:${i}`) }]; r.name = 'Snapshot';
    }
    holder.setPluginData('swipe', 'snapshot'); holder.locked = true;
  }
  // a re-run rebuilds Swipe's own section for this ticket, never a duplicate
  for (const n of page.children.filter(n => n.getPluginData('swipe') === 'section' && n.getPluginData('item') === String(plan.item_id))) n.remove();
  if (plan.replace_node_id) { const old = await figma.getNodeByIdAsync(plan.replace_node_id); if (old && old.getPluginData('swipe') === 'section') old.remove(); }
  const section = figma.createSection();
  page.appendChild(section);
  section.name = plan.section.name; section.x = plan.section.x; section.y = plan.section.y;
  section.resizeWithoutConstraints(plan.section.w, plan.section.h);
  section.setPluginData('swipe', 'section'); section.setPluginData('item', String(plan.item_id)); section.setPluginData('run', String(plan.run_id));
  const out = [];
  for (const [i, f] of plan.frames.entries()) {
    const fr = figma.createFrame();
    section.appendChild(fr);
    fr.name = f.name; fr.resize(f.w, f.h); fr.x = f.x; fr.y = f.y; fr.clipsContent = true; fr.fills = [];
    fr.setPluginData('swipe', 'frame'); fr.setPluginData('v', String(f.v));
    if (f.clone) { fr.setPluginData('swipe-kind', 'house'); await drawClone(fr, f); }
    else if (f.kind === 'design') { fr.setPluginData('swipe-kind', 'design'); await drawDesign(fr, f.layers); }
    else for (const l of f.layers) await draw(fr, l);
    out.push({ id: fr.id, v: f.v, size: f.size });
    send({ type: 'progress', run_id: plan.run_id, done: i + 1, total: plan.frames.length });
  }
  await figma.setCurrentPageAsync(page);
  figma.viewport.scrollAndZoomIntoView([section]);
  return { page_id: page.id, section_id: section.id, frame_ids: out.map(o => o.id), frames: out, bounds: { x: section.x, y: section.y, w: section.width, h: section.height } };
}

/** A new image for one variation: swap the fill of its Background image layers, nothing else. */
async function swapImage(op, bytes) {
  checkFile(op);
  const hash = figma.createImage(new Uint8Array(bytes)).hash;
  let n = 0;
  for (const id of op.frame_ids) {
    const fr = await figma.getNodeByIdAsync(id);
    if (!fr || fr.getPluginData('swipe') !== 'frame') continue;
    let bg = fr.findOne(x => x.getPluginData('swipe-role') === 'bg-image');
    if (!bg) {   // built before it had an image: turn its Background into the image layer
      bg = fr.findOne(x => x.name === 'Background' && x.type === 'RECTANGLE');
      if (bg) bg.setPluginData('swipe-role', 'bg-image');
    }
    if (bg) { bg.fills = [{ type: 'IMAGE', scaleMode: 'FILL', imageHash: hash }]; n++; }
  }
  return n;
}

figma.ui.onmessage = async (msg) => {
  if (msg.type === 'hello') {
    send({ type: 'init', key: (await figma.clientStorage.getAsync('swipe_key')) || '', fileKey: figma.fileKey || null, fileName: figma.root.name });
  } else if (msg.type === 'save-key') {
    await figma.clientStorage.setAsync('swipe_key', msg.key || '');
  } else if (msg.type === 'build') {
    try { send({ type: 'built', run_id: msg.plan.run_id, result: await build(msg.plan, msg.bytes) }); }
    catch (e) { send({ type: 'build-failed', run_id: msg.plan.run_id, error: String((e && e.message) || e) }); }
  } else if (msg.type === 'op') {
    try { const n = await swapImage(msg.op, msg.bytes); send({ type: 'op-done', op: msg.op, ok: n > 0, error: n ? null : 'no frames found' }); }
    catch (e) { send({ type: 'op-done', op: msg.op, ok: false, error: String((e && e.message) || e) }); }
  }
};
