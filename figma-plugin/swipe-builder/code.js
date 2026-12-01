// SWIPE 🃏 builder — draws CP Panel's build plans in this Figma file (Tomer's spec, 30 Nov 2026).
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

function checkFile(p) {
  if (figma.fileKey && figma.fileKey !== p.file_key) throw new Error(`This plan is for “${p.file_name}”, not this file`);
  if (!figma.fileKey && figma.root.name !== p.file_name) throw new Error(`This plan is for “${p.file_name}” — open that file and run the plugin there`);
}

async function build(plan, bytes) {
  checkFile(plan);
  for (const [k, b] of Object.entries(bytes)) images.set(k, figma.createImage(new Uint8Array(b)).hash);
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
    for (const l of f.layers) await draw(fr, l);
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
