/**
 * SWIPE 🃏 — the master layouts (Tomer, 13 Dec 2026: "design with typography, hierarchy, sense, beautifully").
 *
 * A layout is geometry only: given a frame size, its safe zones, the draft's photo (with where the product and people
 * are) and the words, it says where the picture goes, which plain areas the words may use, and how big the type may
 * be. The browser then sets the type, measures every line and checks it (engine.js). Any copy fits any layout; the
 * checks say when one doesn't. Pure — no DOM here.
 *
 * Units: u = frame width / 1080, so a 900-wide frame gets the same proportions as a 1080 one.
 */

export const PALETTES = {
  Particle: { ink: '#030B2E', accent: '#0808F8', paper: '#F2F2F0', pop: '#F5EDA0', white: '#FFFFFF' },
  SFY: { ink: '#111111', accent: '#1D4ED8', paper: '#F7F5F0', pop: '#FDE68A', white: '#FFFFFF' },
  GT: { ink: '#14110F', accent: '#8C6A3F', paper: '#F4F1EA', pop: '#E9D8A6', white: '#FFFFFF' },
  WAC: { ink: '#1A1423', accent: '#7A3E9D', paper: '#F6F2F7', pop: '#F1D6FF', white: '#FFFFFF' },
};

/** Smallest type allowed on a phone, in u (a 1080 frame shown ~390 pt wide on a phone). */
export const MIN_U = { hl: 84, sub: 30, eyebrow: 24, cta: 30, trust: 23, badge: 28 };

export const LAYOUTS = {
  side: { name: 'Product on the side', photo: 'The product (or person) stands in the right third of the picture; the left 55% is a calm, plain, softly lit background with nothing in it — room for words.' },
  top: { name: 'Words on top, photo below', photo: 'The product (or scene) sits in the lower half of the picture; the upper half is a plain wall, sky or backdrop with nothing in it — room for words.' },
  poster: { name: 'Bold poster', photo: 'A moody, cinematic picture; the subject in the upper half; the lower half darker and simple.' },
  band: { name: 'Photo + colour band', photo: 'The subject centred in the upper part of the picture; any background.' },
  panel: { name: 'Words panel + product', photo: 'A lifestyle scene, subject centred; it shows in the lower part of the ad.' },
};
export const LAYOUT_KEYS = Object.keys(LAYOUTS);

export function shapeOf(w, h) {
  const r = h / w;
  return r >= 1.5 ? 'tall' : r >= 1.1 ? 'portrait' : 'square';
}

/** Where words may go: Meta's safe zones, plus a design margin. */
export function safeArea(w, h, zones = {}) {
  const mx = Math.max(zones.left || 0, zones.right || 0, Math.round(w * 0.055));
  const top = Math.max(zones.top || 0, Math.round(h * 0.035));
  const bottom = Math.max(zones.bottom || 0, Math.round(h * 0.035));
  return { x: mx, y: top, r: w - mx, b: h - bottom };
}

export function clip(r, b) {
  const x = Math.max(r.x, b.x); const y = Math.max(r.y, b.y);
  const R = Math.min(r.x + r.w, b.x + b.w); const B = Math.min(r.y + r.h, b.y + b.h);
  return R > x && B > y ? { x, y, w: R - x, h: B - y } : null;
}
export const hit = (a, b, pad = 0) => a.x < b.x + b.w - pad && b.x < a.x + a.w - pad && a.y < b.y + b.h - pad && b.y < a.y + a.h - pad;

/**
 * Cover-crop a photo into a box with its subject's centre at (ax, ay) of the box (or its bottom at `bottom` px from the
 * box top). photo: { w, h, subject: {x,y,w,h} 0–1, keep: [{x,y,w,h} 0–1] }. Returns the draw + the keep-clear areas.
 */
export function crop(photo, box, { ax = 0.5, ay = 0.5, bottom = null, zoom = 1 } = {}) {
  const s = Math.max(box.w / photo.w, box.h / photo.h) * zoom;
  const dw = photo.w * s; const dh = photo.h * s;
  const S = photo.subject || { x: 0.3, y: 0.3, w: 0.4, h: 0.4 };
  const sx = (S.x + S.w / 2) * photo.w; const sy = (S.y + S.h / 2) * photo.h; const sb = (S.y + S.h) * photo.h;
  let ox = box.w * ax - sx * s;
  let oy = bottom != null ? bottom - sb * s : box.h * ay - sy * s;
  ox = Math.min(0, Math.max(box.w - dw, ox));
  oy = Math.min(0, Math.max(box.h - dh, oy));
  const toBox = (k) => clip({ x: box.x + ox + k.x * photo.w * s, y: box.y + oy + k.y * photo.h * s, w: k.w * photo.w * s, h: k.h * photo.h * s }, box);
  const keep = (photo.keep || []).map(toBox).filter(Boolean);
  const subject = toBox(S);
  return { t: 'photo', x: box.x, y: box.y, w: box.w, h: box.h, s, ox, oy, dw, dh, keep, subject };
}

const r0 = (n) => Math.round(n);

/**
 * The real bottle (its cut-out) for a photo made without one — a Particle Life photo (28 Dec 2026). It stands on the
 * bottom of `box`, at most `size` tall, pushed to `side`. → { layers, keep, x, y, w, h } (pure)
 */
export function bottle(cutout, box, u, { side = 'right', size = box.h } = {}) {
  let bh = r0(Math.min(size, box.h));
  let bw = r0(bh * cutout.w / cutout.h);
  if (bw > box.w) { bw = r0(box.w); bh = r0(bw * cutout.h / cutout.w); }
  const x = side === 'left' ? r0(box.x) : r0(box.x + box.w - bw);
  const y = r0(box.y + box.h - bh);
  return {
    layers: [{ t: 'shadow', name: 'Shadow', x: x - r0(24 * u), y: y + bh - r0(20 * u), w: bw + r0(48 * u), h: r0(34 * u) },
      { t: 'cut', name: 'Product', src: cutout.src, image: cutout.image, trim: cutout.trim || null, x, y, w: bw, h: bh }],
    keep: [{ x: x - r0(20 * u), y, w: bw + r0(40 * u), h: bh }], x, y, w: bw, h: bh,
  };
}

/**
 * One layout at one size → the spec the engine sets type in.
 * ctx: { key, w, h, zones, photo (with src; photo.bottle = made without the product, so the layout stands the real
 * bottle in), cutout ({ src, w, h } | null), words, palette, trustBand }
 * → { layers, keep, region, on, type, slide, band, veil, notes }
 */
export function buildLayout(key, ctx) {
  const { w, h, photo, cutout, words, palette: P } = ctx;
  const u = w / 1080;
  const S = safeArea(w, h, ctx.zones);
  const shape = shapeOf(w, h);
  const tall = shape === 'tall';
  const hasTrust = !!words.trust;
  // feed sizes: a slim colour band carries the trust line along the bottom (the team's habit)
  const bandH = !tall && hasTrust ? r0(96 * u) : 0;
  const band = bandH ? { x: 0, y: h - bandH, w, h: bandH } : null;
  const bandLayer = band ? [{ t: 'fill', name: 'Band', ...band, color: P.ink }] : [];
  const bottomLimit = band ? band.y - r0(28 * u) : S.b;
  const type = (hl, sub, lines = 3) => ({ hlMax: r0(hl * u), hlMin: r0(MIN_U.hl * u), hlLines: lines, subMax: r0(sub * u), subMin: r0(MIN_U.sub * u), subLines: 3 });
  const stand = photo.bottle && cutout ? cutout : null;   // a Particle Life photo has no product: the real bottle goes in

  if (key === 'side') {
    const right = !photo.subject || photo.subject.x + photo.subject.w / 2 >= 0.42;   // product on the right → words on the left
    const ph = crop(photo, { x: 0, y: 0, w, h: h - bandH }, { ax: right ? 0.76 : 0.24, ay: tall ? 0.45 : 0.5 });   // never under the band
    const colW = r0(w * (shape === 'square' ? 0.56 : 0.6));
    const x = right ? S.x + r0(12 * u) : w - S.x - r0(12 * u) - colW;
    const y = S.y + r0((tall ? 24 : 48) * u);
    let regionH = bottomLimit - y - r0(24 * u);
    const layers = [{ t: 'fill', name: 'Background', x: 0, y: 0, w, h, color: P.paper }, { ...ph, name: 'Photo' }];
    const keep = [...ph.keep];
    if (stand) {   // the bottle at the foot of the words, on the side nearest the person
      const b = bottle(stand, { x, y, w: colW, h: regionH }, u, { side: right ? 'right' : 'left', size: h * (tall ? 0.22 : 0.3) });
      layers.push(...b.layers); keep.push(...b.keep);
      regionH = b.y - r0(36 * u) - y;
    }
    layers.push(...bandLayer);
    return {
      layers,
      keep, band, on: 'auto',
      region: { x, y, w: colW, h: regionH, justify: 'center', align: 'left' },
      type: type(tall ? 190 : shape === 'portrait' ? 172 : 150, tall ? 46 : 42, shape === 'square' ? 4 : 3),
      veil: { dir: right ? 'right' : 'left' },
      slide: null,
    };
  }

  if (key === 'top') {
    // the words take the top; the product sits low. If the photo can't give the words enough plain room, the photo moves
    // down and its own wall colour is carried up above it with a soft fade (wall = the photo's top edge colour).
    const minH = r0((tall ? 0.3 : 0.4) * h);
    const top = S.y + r0(24 * u);
    let lift = 0;
    let ph = crop(photo, { x: 0, y: 0, w, h: h - bandH }, tall ? { ay: 0.62 } : { bottom: bottomLimit - r0(10 * u) });
    const subjTop = ph.subject ? ph.subject.y : h * 0.5;
    if (!tall && subjTop < top + minH + r0(40 * u)) {
      lift = Math.min(r0(0.3 * h), r0(top + minH + 40 * u - subjTop));
      ph = crop(photo, { x: 0, y: lift, w, h: h - lift - bandH }, { bottom: bottomLimit - lift - r0(10 * u) });
    }
    const wall = photo.wall || P.paper;
    const layers = [{ t: 'fill', name: 'Background', x: 0, y: 0, w, h, color: wall }, { ...ph, name: 'Photo' }];
    if (lift) layers.push({ t: 'grad', name: 'Fade', x: 0, y: lift - 1, w, h: r0(170 * u), color: wall, dir: 'down', stops: [[0, 1], [1, 0]] });
    const keep = [...ph.keep];
    let capB = Infinity;
    if (stand) {   // the bottle stands at the foot of the picture, on the side away from the person
      const mid = ph.subject ? ph.subject.x + ph.subject.w / 2 : w / 2;
      const b = bottle(stand, { x: S.x + r0(12 * u), y: top, w: w - 2 * (S.x + r0(12 * u)), h: bottomLimit - r0(10 * u) - top }, u, { side: mid > w / 2 ? 'left' : 'right', size: h * (tall ? 0.24 : 0.32) });
      layers.push(...b.layers); keep.push(...b.keep);
      capB = b.y - r0(36 * u);
    }
    layers.push(...bandLayer);
    const cap = Math.min(capB, ph.subject ? Math.min(bottomLimit, ph.subject.y - r0(32 * u)) : bottomLimit);
    return {
      layers, keep, band, on: 'auto',
      region: { x: S.x + r0(12 * u), y: top, w: r0(w * 0.8), h: Math.min(Math.max(minH, cap - top), capB - top), justify: 'start', align: 'left' },
      type: type(tall ? 200 : 180, 46, 2),
      veil: { dir: 'down' },
      slide: { step: r0(20 * u), max: r0(300 * u) },
    };
  }

  if (key === 'poster') {
    const ph = crop(photo, { x: 0, y: 0, w, h: h - bandH }, { ay: 0.34 });
    const zoneTop = tall ? S.y + r0(0.38 * (S.b - S.y)) : r0(0.46 * h);
    const scrimTop = Math.max(0, zoneTop - r0(260 * u));
    const layers = [{ t: 'fill', name: 'Background', x: 0, y: 0, w, h, color: P.ink }, { ...ph, name: 'Photo' },
      { t: 'grad', name: 'Shade', x: 0, y: scrimTop, w, h: h - scrimTop, color: P.ink, dir: 'down', stops: [[0, 0], [0.45, 0.72], [1, 0.9]] }];
    const keep = [...ph.keep];
    const rx = S.x + r0(12 * u);
    let rw = r0(w * 0.84);
    if (stand) {   // the bottle beside the words, bottom right
      const b = bottle(stand, { x: rx, y: zoneTop, w: w - 2 * rx, h: bottomLimit - zoneTop - r0(12 * u) }, u, { side: 'right', size: h * (tall ? 0.26 : 0.36) });
      layers.push(...b.layers); keep.push(...b.keep);
      rw = Math.min(rw, b.x - r0(36 * u) - rx);
    }
    layers.push(...bandLayer);
    return {
      layers,
      keep, band, on: 'dark',
      region: { x: rx, y: zoneTop, w: rw, h: bottomLimit - zoneTop - r0(12 * u), justify: 'end', align: 'left' },
      type: type(tall ? 196 : 176, 44, 3),
      veil: null, slide: null,
    };
  }

  if (key === 'band') {
    const bandTop = r0(h * (tall ? 0.37 : shape === 'portrait' ? 0.56 : 0.54));
    const ph = crop(photo, { x: 0, y: 0, w, h: bandTop }, { ay: 0.5 });
    const y = bandTop + r0(48 * u);
    const layers = [{ t: 'fill', name: 'Background', x: 0, y: 0, w, h, color: P.ink }, { ...ph, name: 'Photo' }];
    const keep = [...ph.keep];
    const rx = S.x + r0(12 * u);
    let rw = r0(w * 0.84);
    if (stand) {   // the bottle stands in the band on the right, rising over the photo's lower edge
      const top0 = bandTop - r0(h * 0.12);
      const b = bottle(stand, { x: rx, y: top0, w: w - 2 * rx, h: S.b - r0(12 * u) - top0 }, u, { side: 'right', size: h * (tall ? 0.3 : 0.38) });
      layers.push(...b.layers); keep.push(...b.keep);
      rw = Math.min(rw, b.x - r0(36 * u) - rx);
    }
    return {
      layers,
      keep, band: null, on: 'dark', trustInline: true,
      region: { x: rx, y, w: rw, h: S.b - y - r0(12 * u), justify: 'center', align: 'left' },
      type: type(tall ? 170 : 150, 40, 3),
      veil: null, slide: null,
    };
  }

  // panel: a paper panel with the words (and the real bottle when Swipe has its cut-out), the photo below
  const panelH = r0(h * (tall ? 0.66 : shape === 'portrait' ? 0.52 : 0.54));
  const photoBox = { x: 0, y: panelH, w, h: h - panelH - (band ? band.h : 0) };
  const ph = crop(photo, photoBox, { ay: 0.55 });
  const layers = [{ t: 'fill', name: 'Panel', x: 0, y: 0, w, h: panelH, color: P.paper }, { ...ph, name: 'Photo' }];
  const keep = [...ph.keep];
  let colRight = S.r - r0(12 * u);
  if (cutout) {
    const top = Math.max(S.y + r0(10 * u), r0(40 * u));
    const bh = Math.min(r0(panelH * 0.84), panelH - top - r0(36 * u));
    const bw = r0(bh * cutout.w / cutout.h);
    const bx = S.r - bw - r0(8 * u);
    const by = panelH - bh - r0(30 * u);
    layers.push({ t: 'shadow', name: 'Shadow', x: bx - r0(24 * u), y: by + bh - r0(20 * u), w: bw + r0(48 * u), h: r0(34 * u) });
    layers.push({ t: 'cut', name: 'Product', src: cutout.src, image: cutout.image, trim: cutout.trim || null, x: bx, y: by, w: bw, h: bh });
    keep.push({ x: bx - r0(20 * u), y: by, w: bw + r0(40 * u), h: bh });
    colRight = bx - r0(36 * u);
  }
  layers.push(...bandLayer);
  const y = S.y + r0(24 * u);
  return {
    layers, keep, band, on: 'light',
    region: { x: S.x + r0(12 * u), y, w: colRight - S.x - r0(12 * u), h: panelH - y - r0(36 * u), justify: 'center', align: 'left' },
    type: type(tall ? 180 : 150, tall ? 44 : 40, 3),
    veil: null, slide: null, compact: !tall,
  };
}
