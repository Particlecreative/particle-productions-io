// Swipe "our own" cards (Tomer, 1 Dec 2026): a designer's hand-made ad is copied layer by layer — only the copy and the
// photo change.   cd backend && node --test test/swipeClone.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/lib/swipe/clone');

const box = (x, y, width, height) => ({ absoluteBoundingBox: { x, y, width, height } });
const NAVY = { type: 'SOLID', color: { r: 0.01, g: 0.04, b: 0.18, a: 1 } };
// a Face Cream static as Figma's REST API returns it (frame at 1000,2000 on the page)
const FRAME = {
  id: '1:1', type: 'FRAME', name: 'Face Cream | Meta | She Noticed First | NATALIE 1200x1200 V1', clipsContent: true, fills: [NAVY], ...box(1000, 2000, 1200, 1200),
  children: [
    { id: '1:2', type: 'RECTANGLE', name: 'Photo', fills: [{ type: 'IMAGE', imageRef: 'photoRef', scaleMode: 'FILL' }], ...box(1000, 2350, 1200, 700) },
    { id: '1:3', type: 'TEXT', name: 'Headline', characters: 'NOW MY WIFE CAN’T STOP LOOKING AT ME', ...box(1084, 2040, 1032, 180),
      style: { fontFamily: 'Druk Condensed', fontStyle: 'Bold', fontWeight: 700, fontSize: 90, textAlignHorizontal: 'CENTER', lineHeightUnit: 'PIXELS', lineHeightPx: 88, textCase: 'UPPER' }, fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 } }] },
    { id: '1:4', type: 'TEXT', name: 'Subhead', characters: 'The 6-in-1 face cream for men', ...box(1084, 2230, 1032, 50), style: { fontFamily: 'Druk Text', fontWeight: 500, fontSize: 40 }, fills: [{ type: 'SOLID', color: { r: 0.5, g: 0.8, b: 1, a: 1 } }] },
    { id: '1:5', type: 'RECTANGLE', name: 'Product bottle', fills: [{ type: 'IMAGE', imageRef: 'bottleRef', scaleMode: 'FIT' }], ...box(1950, 2700, 200, 420) },
    { id: '1:6', type: 'VECTOR', name: 'check', ...box(1300, 2300, 30, 30) },
    { id: '1:7', type: 'GROUP', name: 'Rating', ...box(1000, 3110, 1200, 90), children: [
      { id: '1:8', type: 'TEXT', name: 'Rating line', characters: 'RATED ★★★★★ BY 12,000+ REVIEWS', ...box(1200, 3130, 800, 40), style: { fontFamily: 'Inter', fontWeight: 700, fontSize: 30 },
        fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 } }], characterStyleOverrides: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1], styleOverrideTable: { 1: { fills: [{ type: 'SOLID', color: { r: 1, g: 0.8, b: 0, a: 1 } }] } } },
    ] },
    { id: '1:9', type: 'TEXT', name: 'hidden', visible: false, characters: 'old', ...box(0, 0, 10, 10), style: {} },
  ],
};

test('a hand-made frame becomes a spec: positions relative to their parent, pictures and icons collected', () => {
  const acc = { refs: new Set(), svg: [] };
  const spec = C.toSpec(FRAME, { x: 1000, y: 2000 }, acc);
  assert.equal(spec.type, 'FRAME');
  assert.equal(spec.children.length, 6, 'hidden layers are left out');
  const head = spec.children.find(c => c.id === '1:3');
  assert.deepEqual([head.x, head.y, head.w], [84, 40, 1032]);
  assert.deepEqual(head.style.lineHeight, { unit: 'PIXELS', value: 88 });
  assert.equal(head.style.family, 'Druk Condensed');
  assert.equal(head.style.textCase, 'UPPER');
  const rating = spec.children.find(c => c.id === '1:7').children[0];
  assert.deepEqual([rating.x, rating.y], [200, 20], 'inside a group: relative to the group');
  assert.equal(rating.table['1'].fills[0].color.g, 0.8, 'the yellow stars keep their own colour');
  assert.deepEqual([...acc.refs].sort(), ['bottleRef', 'photoRef']);
  assert.deepEqual(acc.svg, ['1:6']);
});

test('the photo to replace is the big picture, never the product, logo or badge', () => {
  const spec = C.toSpec(FRAME, { x: 1000, y: 2000 });
  assert.equal(C.pickPhoto(spec).id, '1:2');
  const noPhoto = C.toSpec({ ...FRAME, children: FRAME.children.filter(c => c.id !== '1:2') }, { x: 1000, y: 2000 });
  assert.equal(C.pickPhoto(noPhoto), null, 'a small product cutout is not a photo');
});

test('texts biggest first; the copy and the new photo go in, everything else stays', () => {
  const spec = C.toSpec(FRAME, { x: 1000, y: 2000 });
  const texts = C.textsOf(spec);
  assert.deepEqual(texts.map(t => t.id), ['1:3', '1:4', '1:8']);
  assert.deepEqual([texts[2].x, texts[2].y], [200, 1130], 'frame coordinates');
  const out = C.applyCopy(spec, { '1:3': 'SHE NOTICED BEFORE **I DID.**', '1:4': '', nope: 'x' }, { photoId: '1:2', imageId: 42 });
  const head = out.children.find(c => c.id === '1:3');
  assert.equal(head.chars, 'SHE NOTICED BEFORE **I DID.**');
  assert.equal(head.replaced, true);
  assert.equal(out.children.find(c => c.id === '1:4').chars, 'The 6-in-1 face cream for men', 'an empty replacement keeps the designer’s text');
  assert.deepEqual(out.children.find(c => c.id === '1:2').fills[0], { type: 'IMAGE', image: 42, scaleMode: 'FILL', opacity: 1 });
  assert.deepEqual(C.refsOf(out), ['bottleRef'], 'the real bottle picture is still needed, the old photo isn’t');
  assert.equal(spec.children.find(c => c.id === '1:3').chars, 'NOW MY WIFE CAN’T STOP LOOKING AT ME', 'the template itself is untouched');
});

test('one frame per size from a section: the lowest version, exact size first, then the same shape', () => {
  const kids = [
    { id: 'a', type: 'FRAME', name: 'X 1200x1200 V2', w: 1200, h: 1200 }, { id: 'b', type: 'FRAME', name: 'X 1200x1200 V1', w: 1200, h: 1200 },
    { id: 'c', type: 'FRAME', name: 'X 1080x1920 V1', w: 1080, h: 1920 }, { id: 'd', type: 'TEXT', name: 'note', w: 2000, h: 400 },
  ];
  const got = C.framesBySize(kids, ['1200x1200', '900x1600', '1080x1350']);
  assert.equal(got['1200x1200'].id, 'b');
  assert.equal(got['900x1600'].id, 'c', '1080x1920 is the same 9:16 shape');
  assert.equal(got['1080x1350'], undefined);
});

test('gradients and shadows keep what the plugin needs; hidden paints are dropped', () => {
  assert.equal(C.paint({ type: 'SOLID', visible: false, color: { r: 1, g: 1, b: 1 } }), null);
  const g = C.paint({ type: 'GRADIENT_LINEAR', gradientHandlePositions: [{ x: 0.5, y: 0 }, { x: 0.5, y: 1 }, { x: 0, y: 0 }], gradientStops: [{ position: 0, color: { r: 0, g: 0, b: 0, a: 0 } }, { position: 1, color: { r: 0, g: 0, b: 0, a: 0.8 } }] });
  assert.equal(g.handles.length, 3);
  assert.equal(g.stops[1].color.a, 0.8);
  assert.equal(C.paint({ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 0.5 }, opacity: 0.5 }).opacity, 0.25);
});

test('a cropped picture (the bottle cutout) keeps the designer’s crop', () => {
  const crop = C.paint({ type: 'IMAGE', imageRef: 'bottle', scaleMode: 'STRETCH', imageTransform: [[0.2, 0, 0.4], [0, 0.6, 0.2]] });
  assert.equal(crop.scaleMode, 'CROP');
  assert.deepEqual(crop.transform, [[0.2, 0, 0.4], [0, 0.6, 0.2]]);
  assert.equal(C.paint({ type: 'IMAGE', imageRef: 'x', scaleMode: 'STRETCH' }).scaleMode, 'FILL', 'no transform → fill, never a squash');
});
