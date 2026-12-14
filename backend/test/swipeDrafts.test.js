// SWIPE 🃏 — the new drafts (13 Dec 2026): the pure parts. Brief → drafts, the photo's boxes, the measured layers the
// browser sends (bounded, only its own pictures, the words exactly as written), and the plan the plugin draws.
//   cd backend && node --test test/swipeDrafts.test.js
const test = require('node:test');
const assert = require('node:assert/strict');

const D = require('../src/lib/swipe/drafts');
const { draftFrames } = require('../src/lib/swipe/build');

test('the brief’s V-lines are the headlines, word for word, whatever Claude wrote', () => {
  const copy = [{ v: 1, text: 'Skip The Skincare Aisle' }, { v: 2, text: 'No Drugstore. No Questions.' }];
  const out = { eyebrow: 'Particle Face Cream', cta: '', cta_from_brief: false, trust: '', offer: '', look: 'warm', notes: [],
    versions: [{ v: 1, hl: 'Skip the aisle forever!!', sub: 'Shipped plain', sub_from_brief: false, layout: 'side', alt_layout: 'side', photo: 'a box', use_reference: false, why: 'x' }] };
  const b = D.shapeBrief(out, { lane: 'Particle', versions: 5 }, copy);
  assert.equal(b.versions.length, 2);                       // one per V-line, not the Versions column
  assert.equal(b.versions[0].hl, 'Skip The Skincare Aisle');
  assert.equal(b.versions[1].hl, 'No Drugstore. No Questions.');
  assert.equal(b.versions[0].hl_from_brief, true);
  assert.notEqual(b.versions[0].alt_layout, b.versions[0].layout);
  assert.equal(b.cta, 'Shop Now');                          // the lane's button when the brief has none
  assert.equal(D.shapeBrief(out, { lane: 'SFY' }, copy).cta, 'Read More');
});

test('the brief\'s V-lines without their labels, notes or the product\'s name (blind test, 14 Dec 2026)', () => {
  const { copyFromTicket } = require('../src/lib/swipe/deal');
  const brief = [
    'V1 — Headline: WHAT MEN DO ABOUT EYE BAGS. Left column, under the cold-water photo (X): Sleep it off · Cold water · Stay out of the photo.',
    'V2 — Top line: “I thought eye creams were a scam. Then I watched my under-eyes tighten in 90 seconds.”',
    'V3 quote box: “I like it. Even better, my wife likes it.” — J. Veal, Lawton, OK',
    'V4 card: GRAVITÉ / Made for men / adored by women',
    'V5 Headline: Now My Wife Can\'t Stop Looking At Me', 'V5 Subtitle: The 6-in-1 face cream for men',
    'V6: Results: in 90 seconds',
  ].join('\n');
  const copy = copyFromTicket(brief);
  assert.deepEqual(copy.map(c => c.text), ['WHAT MEN DO ABOUT EYE BAGS.', 'I thought eye creams were a scam. Then I watched my under-eyes tighten in 90 seconds.',
    '“I like it. Even better, my wife likes it.”', 'GRAVITÉ / Made for men / adored by women', 'Now My Wife Can\'t Stop Looking At Me', 'Results: in 90 seconds']);
  assert.equal(copy[2].sub, '— J. Veal, Lawton, OK');
  assert.equal(copy[4].sub, 'The 6-in-1 face cream for men');
  const b = D.shapeBrief({ eyebrow: 'Gravité', versions: [{ sub: 'Claude’s line' }] }, { lane: 'Particle', products: ['Gravité'] }, copy);
  assert.equal(b.versions[3].hl, 'Made for men / adored by women');   // the name is on the ad already; " / " stays a line break
  assert.equal(b.versions[4].sub, 'The 6-in-1 face cream for men');
  assert.equal(b.versions[4].sub_from_brief, true);
});

test('no V-lines → the Versions column decides how many, capped at 6', () => {
  assert.equal(D.versionCount({ versions: 4 }, []), 4);
  assert.equal(D.versionCount({ versions: 12 }, []), 6);
  assert.equal(D.versionCount({}, []), 3);
});

test('photo boxes: 0–1000 → padded 0–1, words in the photo flagged', () => {
  const b = D.boxes({ subject: { x: 500, y: 200, w: 200, h: 600 }, product: [{ x: 520, y: 300, w: 100, h: 400 }], faces: [], words_in_photo: true, words_seen: 'SALE' });
  assert.deepEqual(b.subject, { x: 0.5, y: 0.2, w: 0.2, h: 0.6 });
  assert.equal(b.keep.length, 1);
  assert.ok(Math.abs(b.keep[0].x - 0.5) < 1e-9 && Math.abs(b.keep[0].w - 0.14) < 1e-9);
  assert.equal(b.text_found, true);
  assert.deepEqual(D.boxes(null).keep, []);
});

test('image sizes from the bytes (PNG, JPEG)', () => {
  const png = Buffer.alloc(32); png[0] = 0x89; png[1] = 0x50; png.writeUInt32BE(186, 16); png.writeUInt32BE(817, 20);
  assert.deepEqual(D.imageSize(png), { w: 186, h: 817 });
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x05, 0x40, 0x02, 0xf0, 0, 0, 0, 0, 0]);
  assert.deepEqual(D.imageSize(jpg), { w: 752, h: 1344 });
});

const layers = () => [
  { kind: 'fill', name: 'Background', x: 0, y: 0, w: 1080, h: 1350, color: '#f2f2f0' },
  { kind: 'image', name: 'Photo', image: 41, x: 0, y: 0, w: 1080, h: 1350, crop: { ox: -20, oy: 0, dw: 1200, dh: 1350 } },
  { kind: 'text', role: 'hl', name: 'Headline', x: 60, y: 300, w: 600, h: 400, lines: ['SKIP THE', 'SKINCARE AISLE'], size: 120, lineHeight: 110, tracking: 0, font: { family: 'Sofia Sans Extra Condensed', style: 'Black', weight: 900 }, color: '#030b2e', upper: true },
  { kind: 'pill', role: 'cta', name: 'CTA', x: 60, y: 800, w: 300, h: 80, radius: 40, fill: '#0808F8', text: { lines: ['Shop Now'], size: 34, lineHeight: 40, font: { family: 'Inter', style: 'Bold', weight: 700 }, color: '#FFFFFF' } },
  { kind: 'script', name: 'nope', x: 0, y: 0, w: 1, h: 1 },
];

test('measured layers: only what the plugin draws, colours upper-cased, numbers bounded', () => {
  const out = D.cleanLayers(layers(), { w: 1080, h: 1350, images: [41] });
  assert.equal(out.length, 4);                              // the unknown kind is dropped
  assert.equal(out[0].color, '#F2F2F0');
  assert.equal(out[2].lines.join(' '), 'SKIP THE SKINCARE AISLE');
  assert.equal(out[2].font.weight, 900);
  assert.equal(out[3].text.lines[0], 'Shop Now');
  const huge = D.cleanLayers([{ kind: 'text', x: 1e9, y: 0, w: 10, h: 10, size: 99999, lines: ['A'] }], { w: 1080, h: 1350 });
  assert.equal(huge[0].x, 20000); assert.equal(huge[0].size, 800);
});

test('measured layers can’t use another run’s picture', () => {
  assert.throws(() => D.cleanLayers(layers(), { w: 1080, h: 1350, images: [7] }), /isn’t its own/);
  assert.throws(() => D.cleanLayers([], { w: 1080, h: 1350 }), /didn’t come through/);
});

test('the words the layers show, by role (the badge is the offer)', () => {
  const out = D.cleanLayers([...layers(), { kind: 'pill', role: 'badge', x: 0, y: 0, w: 100, h: 40, text: { lines: ['25% OFF'] } }], { w: 1080, h: 1350, images: [41] });
  const w = D.wordsOf(out);
  assert.equal(w.hl, 'SKIP THE SKINCARE AISLE');
  assert.equal(w.cta, 'Shop Now');
  assert.equal(w.offer, '25% OFF');
});

test('kept drafts → frames with their measured layers; a size not measured is said, not guessed', () => {
  const slots = [{ name: 'V1 1:1', size: '1200x1200', v: 1, x: 0, y: 0, w: 1200, h: 1200 }, { name: 'V1 4:5', size: '1080x1350', v: 1, x: 1300, y: 0, w: 1080, h: 1350 }];
  const concepts = [{ card: { v: 1, words: { hl: 'Skip The Skincare Aisle' }, measured: { '1080x1350': [{ kind: 'fill', x: 0, y: 0, w: 1080, h: 1350, color: '#FFFFFF' }] } } }];
  const { frames } = draftFrames(slots, concepts);
  assert.equal(frames.length, 2);
  assert.equal(frames[1].kind, 'design');
  assert.equal(frames[1].layers.length, 1);
  assert.equal(frames[0].layers.length, 0);
  assert.match(frames[0].issues[0].text, /not laid out at 1200x1200/);
});

test('the photo prompt carries the layout’s composition and the no-words rule', () => {
  const p = D.photoPrompt({ layout: 'top', photo: 'A brown box on a porch' }, { labels: ['Face Cream'], elements: [{ id: 'el1' }] });
  assert.match(p, /lower half of the picture/);
  assert.match(p, /no text, letters, numbers/);
  assert.match(p, /<<<el1>>>/);
});
