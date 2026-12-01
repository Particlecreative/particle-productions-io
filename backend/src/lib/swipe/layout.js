/**
 * SWIPE 🃏 — layout templates (pure, tested): a concept card + a frame size → the layers of one frame, with the fixed
 * vocabulary (Background, Product, Headline, Subhead, Callouts, Badge, CTA, Logo, Legal, Safe zone). Coordinates are
 * frame-relative. Text stays inside the safe area; every frame carries a locked, hidden "Safe zone" layer.
 * The Figma plugin draws exactly this list — no code from the model ever runs.
 */
const HEAD_FONT = { family: 'Sofia Sans Extra Condensed', style: 'Black Italic', fallback: { family: 'Inter', style: 'Bold' } };
const BODY_FONT = { family: 'Inter', style: 'Medium', fallback: { family: 'Inter', style: 'Regular' } };
const FONT = HEAD_FONT;
const BODY = BODY_FONT;

const TEMPLATES = {
  bold: 'Bold statement — big headline, product beside it',
  comparison: 'Comparison — two halves, theirs vs ours',
  quote: 'Quote card — a big quote and who said it',
  sale: 'Sale hero — the offer huge, product hero',
  model_slogan: 'Model + slogan — image area with a slogan band',
  before_after: 'Before & after — two panels, labels',
  reference: 'Reference mesh — the reference’s structure (layout_spec) in Particle’s fonts and colours',
};

const LOGOS = { Particle: 'PARTICLE', GT: 'GENTLEMAN TODAY', SFY: 'SCIENCE FOR YOU', WAC: 'WE ARE COLOGNES' };
const CTA_DEFAULT = { Particle: 'Shop Now', SFY: 'Read More', GT: 'See the List', WAC: 'See the List' };

/** Headline size that fits: shrinks with length and width. */
function fitSize(text, width, { max, min = 40 }) {
  const chars = Math.max(String(text || '').length, 6);
  const perLine = Math.max(8, Math.min(18, Math.round(chars / 2.4)));
  return Math.round(Math.max(min, Math.min(max, (width / perLine) * 1.9)));
}

const lum = (hex) => { const n = parseInt(String(hex).slice(1), 16); const r = (n >> 16) & 255; const g = (n >> 8) & 255; const b = n & 255; return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };

/**
 * One frame's layers. size: { w, h }. safe: { top, bottom, left, right } (px Meta may cover). lane: Particle | GT | SFY | WAC.
 * Returns [{ kind: 'rect'|'text'|'ellipse'|'safe', name, x, y, w, h, fill, radius?, text?, font?, size?, align?, color?, opacity? }]
 */
function frameLayers(card, { w, h }, { safe = {}, lane = 'Particle', house = null } = {}) {
  // the team's own fonts when the page's ads have been read (house style), else Swipe's defaults
  const { fontFor } = require('./house');
  const FONT = fontFor(house, 'headline', HEAD_FONT);
  const BODY = fontFor(house, 'body', BODY_FONT);
  const tall = h / w > 1.4;
  const wide = w / h >= 1;
  const pad = Math.round(w * 0.07);
  const top = Math.max(pad, (safe.top || 0) + Math.round(pad * 0.6));
  const bottom = h - Math.max(pad, (safe.bottom || 0) + Math.round(pad * 0.6));
  const left = Math.max(pad, (safe.left || 0) + Math.round(pad * 0.4));
  const right = w - Math.max(pad, (safe.right || 0) + Math.round(pad * 0.4));
  const bg = card.background || '#030B2E';
  const accent = card.accent || '#0808F8';
  const ink = card.text_color || (lum(bg) > 0.55 ? '#030B2E' : '#FFFFFF');
  const soft = lum(bg) > 0.55 ? '#030B2E' : '#FFFFFF';
  const L = [];
  const tpl = card.template || 'bold';
  L.push({ kind: 'rect', name: 'Background', x: 0, y: 0, w, h, fill: bg, ...(card.image_id ? { image: card.image_id, role: 'bg-image' } : {}) });
  // a generated scene behind the copy gets a scrim in the background colour, so the text stays readable
  if (card.image_id) L.push({ kind: 'scrim', name: 'Background', x: 0, y: 0, w, h, color: bg, stops: [[0, 0.62], [0.42, 0.08], [0.7, 0.12], [1, 0.66]] });

  const logoText = lane === 'SFY' ? LOGOS.SFY : LOGOS[lane] || LOGOS.Particle;
  const logoSize = Math.round(w * 0.032);
  L.push({ kind: 'text', name: 'Logo', x: left, y: top, w: right - left, text: logoText, font: BODY, size: logoSize, color: soft, align: 'LEFT', opacity: 0.85, tracking: 12 });

  const textW = right - left;
  const headTop = top + logoSize * 2.2;
  const productBox = (pos) => {
    const pw = Math.round(w * (tall ? 0.5 : 0.36));
    const ph = Math.round(pw * 1.25);
    const y = Math.round(bottom - ph - (card.cta ? w * 0.12 : 0));
    const x = pos === 'left' ? left : pos === 'center' || pos === 'bottom' ? Math.round((w - pw) / 2) : right - pw;
    return { kind: 'rect', name: 'Product', x, y, w: pw, h: ph, fill: soft, opacity: 0.12, radius: Math.round(pw * 0.06), label: 'Product cutout' };
  };

  if (tpl === 'reference') {
    // the reference's structure, rebuilt with our type and colours (Tomer: "stick more to the reference … a mesh")
    const sp = { text_pos: 'top', align: 'left', headline_size: 'l', product_pos: 'right', product_size: 'medium', band: 'none', band_text: '', ...(card.layout_spec || {}) };
    const align = sp.align === 'center' ? 'CENTER' : sp.align === 'right' ? 'RIGHT' : 'LEFT';
    const bandH = sp.band !== 'none' ? Math.round(Math.max(h * (tall ? 0.075 : 0.1), w * 0.11)) : 0;
    const ctaH = card.cta || CTA_DEFAULT[lane] ? Math.round(w * 0.085) + Math.round(pad * 0.5) : 0;
    if (bandH) {
      const by = sp.band === 'top' ? top : bottom - ctaH - bandH;
      L.push({ kind: 'rect', name: 'Callouts', x: 0, y: by, w, h: bandH, fill: accent });
      if (sp.band_text) L.push({ kind: 'text', name: 'Subhead', x: left, y: by + Math.round(bandH * 0.28), w: textW, text: sp.band_text, font: BODY, size: Math.round(Math.min(bandH * 0.32, w * 0.036)), color: lum(accent) > 0.55 ? '#030B2E' : '#FFFFFF', align: 'CENTER' });
    }
    const pScale = { small: 0.28, medium: 0.4, large: 0.55, hero: 0.72 }[sp.product_size] || 0.4;
    if (sp.product_pos !== 'none' && card.product !== 'none') {
      const pw = Math.round(w * pScale);
      const ph = Math.round(Math.min(pw * 1.25, h * 0.6));
      const px = sp.product_pos === 'left' ? left : sp.product_pos === 'right' ? right - pw : Math.round((w - pw) / 2);
      const py = sp.product_pos === 'bottom' || sp.text_pos === 'top' ? bottom - ctaH - (sp.band === 'bottom' ? bandH : 0) - ph : Math.round((h - ph) / 2);
      L.push({ kind: 'rect', name: 'Product', x: px, y: Math.max(top, py), w: pw, h: ph, fill: soft, opacity: 0.12, radius: Math.round(pw * 0.06), label: 'Product cutout' });
    }
    const max = Math.round(w * ({ xl: tall ? 0.16 : 0.14, l: tall ? 0.12 : 0.105, m: 0.08 }[sp.headline_size] || 0.105));
    const hs = fitSize(card.headline, textW, { max });
    const lines = Math.max(1, Math.ceil(String(card.headline).length / Math.max(8, Math.round(textW / (hs * 0.42)))));
    const blockH = hs * 0.95 * lines + (card.subhead ? w * 0.06 : 0);
    const topY = sp.band === 'top' ? top + bandH + pad * 0.5 : headTop;
    const botY = bottom - ctaH - (sp.band === 'bottom' ? bandH + pad * 0.4 : 0) - blockH;
    const y = sp.text_pos === 'bottom' ? Math.max(topY, botY) : sp.text_pos === 'middle' ? Math.max(topY, Math.round((h - blockH) / 2)) : topY;
    L.push({ kind: 'text', name: 'Headline', x: left, y, w: textW, text: card.headline, font: FONT, size: hs, color: ink, align });
  } else if (tpl === 'comparison' || tpl === 'before_after') {
    const half = Math.round(w / 2);
    L.push({ kind: 'rect', name: 'Callouts', x: 0, y: 0, w: half, h, fill: soft, opacity: 0.06 });
    const labels = tpl === 'comparison' ? ['THEM', 'US'] : ['BEFORE', 'AFTER'];
    const ls = Math.round(w * 0.045);
    L.push({ kind: 'text', name: 'Callouts', x: left, y: Math.round(h * 0.42), w: half - left - pad / 2, text: labels[0], font: FONT, size: ls, color: soft, align: 'LEFT', opacity: 0.6 });
    L.push({ kind: 'text', name: 'Callouts', x: half + pad / 2, y: Math.round(h * 0.42), w: right - half - pad / 2, text: labels[1], font: FONT, size: ls, color: accent, align: 'LEFT' });
    const hs = fitSize(card.headline, textW, { max: Math.round(w * (wide ? 0.1 : 0.12)) });
    L.push({ kind: 'text', name: 'Headline', x: left, y: headTop, w: textW, text: card.headline, font: FONT, size: hs, color: ink, align: 'LEFT' });
    if (card.product !== 'none') L.push({ ...productBox('right'), x: half + pad / 2, w: right - half - pad / 2 });
  } else if (tpl === 'quote') {
    const qs = Math.round(w * 0.22);
    L.push({ kind: 'text', name: 'Callouts', x: left - Math.round(w * 0.01), y: headTop - qs * 0.35, w: qs, text: '“', font: FONT, size: qs, color: accent, align: 'LEFT' });
    const hs = fitSize(card.headline, textW, { max: Math.round(w * 0.085) });
    L.push({ kind: 'text', name: 'Headline', x: left, y: headTop + qs * 0.45, w: textW, text: card.headline, font: FONT, size: hs, color: ink, align: 'LEFT' });
    if (card.product !== 'none') L.push(productBox(card.product || 'right'));
  } else if (tpl === 'sale') {
    const offer = card.badge || card.headline;
    const os = fitSize(offer, textW, { max: Math.round(w * 0.2), min: 80 });
    L.push({ kind: 'text', name: 'Headline', x: left, y: headTop, w: textW, text: offer, font: FONT, size: os, color: accent === bg ? ink : accent, align: 'LEFT' });
    if (card.badge) L.push({ kind: 'text', name: 'Subhead', x: left, y: headTop + os * 1.15, w: textW, text: card.headline, font: FONT, size: fitSize(card.headline, textW, { max: Math.round(w * 0.07) }), color: ink, align: 'LEFT' });
    if (card.product !== 'none') L.push(productBox('center'));
  } else if (tpl === 'model_slogan') {
    const bandH = Math.round(h * (tall ? 0.3 : 0.34));
    L.push({ kind: 'rect', name: 'Product', x: 0, y: 0, w, h: h - bandH, fill: soft, opacity: 0.1, label: 'Model / lifestyle image' });
    L.push({ kind: 'rect', name: 'Callouts', x: 0, y: h - bandH, w, h: bandH, fill: accent });
    const hs = fitSize(card.headline, textW, { max: Math.round(w * 0.09) });
    L.push({ kind: 'text', name: 'Headline', x: left, y: Math.min(h - bandH + pad * 0.7, bottom - hs * 2.4), w: textW, text: card.headline, font: FONT, size: hs, color: lum(accent) > 0.55 ? '#030B2E' : '#FFFFFF', align: 'LEFT' });
  } else {
    const hs = fitSize(card.headline, card.product === 'none' ? textW : textW * (tall ? 1 : 0.62), { max: Math.round(w * (tall ? 0.14 : 0.11)) });
    L.push({ kind: 'text', name: 'Headline', x: left, y: headTop, w: card.product === 'none' || tall ? textW : Math.round(textW * 0.62), text: card.headline, font: FONT, size: hs, color: ink, align: 'LEFT' });
    if (card.product !== 'none') L.push(productBox(card.product || 'right'));
  }

  const head = L.find(l => l.name === 'Headline');
  if (card.subhead && tpl !== 'sale') {
    const ss = Math.round(w * 0.034);
    const est = head ? head.y + head.size * 1.05 * Math.ceil(String(head.text).length / Math.max(8, Math.round(head.w / (head.size * 0.42)))) + ss : headTop + w * 0.25;
    L.push({ kind: 'text', name: 'Subhead', x: head?.x ?? left, y: Math.round(Math.min(est, bottom - ss * 4)), w: head?.w || textW, text: card.subhead, font: BODY, size: ss, color: tpl === 'model_slogan' ? '#FFFFFF' : soft, align: head?.align || 'LEFT', opacity: 0.9 });
  }
  if (card.badge && tpl !== 'sale') {
    const d = Math.round(w * 0.2);
    L.push({ kind: 'ellipse', name: 'Badge', x: right - d, y: headTop, w: d, h: d, fill: accent });
    L.push({ kind: 'text', name: 'Badge', x: right - d, y: headTop + d * 0.36, w: d, text: card.badge, font: FONT, size: Math.round(d * 0.2), color: lum(accent) > 0.55 ? '#030B2E' : '#FFFFFF', align: 'CENTER' });
  }
  const cta = card.cta || CTA_DEFAULT[lane] || '';
  if (cta) {
    const ch = Math.round(w * 0.085);
    const cw = Math.round(Math.min(textW, Math.max(w * 0.34, cta.length * ch * 0.42 + ch)));
    L.push({ kind: 'rect', name: 'CTA', x: left, y: bottom - ch, w: cw, h: ch, fill: tpl === 'model_slogan' ? '#FFFFFF' : accent, radius: Math.round(ch / 2) });
    L.push({ kind: 'text', name: 'CTA', x: left, y: bottom - ch + Math.round(ch * 0.27), w: cw, text: cta, font: BODY, size: Math.round(ch * 0.36), color: tpl === 'model_slogan' ? '#030B2E' : (lum(accent) > 0.55 ? '#030B2E' : '#FFFFFF'), align: 'CENTER' });
  }
  L.push({ kind: 'safe', name: 'Safe zone', x: 0, y: 0, w, h, safe: { top: safe.top || 0, bottom: safe.bottom || 0, left: safe.left || 0, right: safe.right || 0 } });
  return L.map(l => ({ ...l, x: Math.round(l.x), y: Math.round(l.y), w: Math.round(l.w), h: l.h != null ? Math.round(l.h) : undefined }));
}

/** Does any text sit inside a safe-zone band? (the darkroom's check) → [{ layer, side, px }] */
function safeZoneIssues(layers, { w, h }, safe = {}) {
  const out = [];
  for (const l of layers.filter(x => x.kind === 'text' && x.name !== 'Logo')) {
    const lh = l.size * 1.2 * Math.max(1, Math.ceil(String(l.text).length / Math.max(6, Math.round(l.w / (l.size * 0.42)))));
    if (safe.top && l.y < safe.top) out.push({ layer: l.name, side: 'top', px: safe.top - l.y });
    if (safe.bottom && l.y + lh > h - safe.bottom) out.push({ layer: l.name, side: 'bottom', px: Math.round(l.y + lh - (h - safe.bottom)) });
    if (safe.left && l.x < safe.left) out.push({ layer: l.name, side: 'left', px: safe.left - l.x });
    if (safe.right && l.x + l.w > w - safe.right) out.push({ layer: l.name, side: 'right', px: Math.round(l.x + l.w - (w - safe.right)) });
  }
  return out;
}

module.exports = { TEMPLATES, FONT, BODY, LOGOS, frameLayers, safeZoneIssues, fitSize };
