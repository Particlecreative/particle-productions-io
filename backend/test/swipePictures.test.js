// SWIPE 🃏 — picture engines, product looks, cards drawn as ads, pictures → layers (Tomer, 1 Dec 2026).
//   cd backend && node --test test/swipePictures.test.js
const test = require('node:test');
const assert = require('node:assert/strict');

const { fromCatalog, paramsFor } = require('../src/lib/swipe/engines');
const { labelOfSheet, matchProduct, elementsFor, autoElement, norm } = require('../src/lib/swipe/products');
const { renderPrompt } = require('../src/lib/swipe/render');
const { tidy, exactCopy, mapLayers, fitLayers, frameFromMap, MAP_SCHEMA, fontOf } = require('../src/lib/swipe/rebuild');
const { cleanChoice } = require('../src/lib/swipe/config');

// a slice of Higgsfield's real catalog (models_explore, 1 Dec 2026)
const CATALOG = [
  { id: 'nano_banana_pro', name: 'Nano Banana Pro', provider_name: 'Google', description: 'Ultimate quality, text and diagrams', output_type: 'image', parameters: [{ name: 'resolution', required: 'optional', type: 'string', options: ['1k', '2k', '4k'], default: '2k' }], medias: [{ name: 'medias', type: 'image', roles: ['image_references'], description: 'Media roles: image_references — Reference images. At most 14. (array)' }], aspect_ratios: ['1:1', '9:16', '16:9'], tags: ['quality', 'text-rendering', 'unlim'] },
  { id: 'gpt_image_2_6', name: 'GPT Image 2.6', provider_name: 'OpenAI', output_type: 'image', parameters: [{ name: 'quality', required: 'optional', type: 'string', options: ['auto', 'low', 'medium', 'high'], default: 'low' }, { name: 'resolution', required: 'optional', type: 'string', options: ['1k', '2k', '4k'], default: '1k' }, { name: 'output_format', required: 'optional', type: 'string', options: ['png', 'svg'], default: 'png' }], medias: [{ name: 'medias', type: 'image', roles: ['image_references'], description: '(array, max 16)' }], aspect_ratios: ['auto', '9:16'], tags: ['text-rendering'] },
  { id: 'gpt_image_2', name: 'GPT Image 2', provider_name: 'OpenAI', output_type: 'image', parameters: [], medias: [{ name: 'medias', type: 'image', roles: ['image'] }], aspect_ratios: ['9:16'], tags: [] },
  { id: 'ms_image', name: 'DTC Ads', provider_name: 'Higgsfield', output_type: 'image', parameters: [{ name: 'style_id', required: 'required', type: 'string' }], medias: [{ roles: ['image'] }], aspect_ratios: ['9:16'] },
  { id: 'recraft_v4_1', name: 'Recraft V4.1', provider_name: 'Recraft', output_type: 'image', parameters: [], medias: [], aspect_ratios: ['9:16'] },
  { id: 'soul_location', name: 'Soul Location', provider_name: 'Higgsfield', output_type: 'image', parameters: [], medias: [], aspect_ratios: ['9:16'] },
  { id: 'topaz_image', name: 'Topaz', provider_name: '', output_type: 'image', medias: [{ roles: ['image_references'] }], aspect_ratios: [] },
  { id: 'soul_cinema_studio', name: 'soul_cinema_studio', provider_name: '', output_type: 'image', medias: [{ roles: ['image_references'] }], aspect_ratios: ['9:16'] },
  { id: 'soul_2', name: 'Higgsfield Soul 2.0', provider_name: 'Higgsfield', output_type: 'image', parameters: [], medias: [{ roles: ['image'], max: 1 }], aspect_ratios: ['9:16'] },
  { id: 'soul_v2', name: 'Higgsfield Soul 2.0', provider_name: 'Higgsfield', output_type: 'image', parameters: [], medias: [{ roles: ['image'], max: 1 }], aspect_ratios: ['9:16'] },
  { id: 'seedream_v4_5', name: 'Seedream 4.5', provider_name: 'Bytedance', output_type: 'image', parameters: [{ name: 'quality', options: ['basic', 'high'], default: 'basic' }], medias: [{ roles: ['image_references'] }], aspect_ratios: ['1:1', '16:9'] },
];

test('engines: only the ones that draw a 9:16 ad from references, once each', () => {
  const e = fromCatalog(CATALOG);
  assert.deepEqual(e.map(x => x.id), ['nano_banana_pro', 'gpt_image_2_6', 'gpt_image_2', 'soul_2']);
  const nb = e[0];
  assert.equal(nb.info.ref_role, 'image_references');
  assert.equal(nb.info.max_refs, 14);
  assert.equal(nb.info.elements, true);
  assert.equal(nb.info.good_text, true);
  assert.ok(!nb.info.tags.includes('unlim'));
  assert.equal(e[1].info.max_refs, 16);
  assert.deepEqual(e[1].info.params.map(p => p.name), ['quality', 'resolution']);   // not output_format
  assert.equal(e[2].info.ref_role, 'image');
  assert.equal(e[3].info.max_refs, 1);
});

test('engines: settings — defaults, 2k when offered, the person’s picks if they exist', () => {
  const [nb, gpt] = fromCatalog(CATALOG);
  assert.deepEqual(paramsFor(nb), { resolution: '2k' });
  assert.deepEqual(paramsFor(gpt), { quality: 'low', resolution: '2k' });
  assert.deepEqual(paramsFor(gpt, { quality: 'high', resolution: '4k' }), { quality: 'high', resolution: '4k' });
  assert.deepEqual(paramsFor(gpt, { quality: 'ultra' }), { quality: 'low', resolution: '2k' });
  assert.deepEqual(cleanChoice({ model: 'gpt_image_2_6', params: { quality: 'high', output_format: 'svg' } }), { model: 'gpt_image_2_6', params: { quality: 'high' } });
  assert.throws(() => cleanChoice({ model: '' }), /engine/);
});

test('products: the team’s sheet names → products', () => {
  const names = ['Body Wash_product sheet.png', 'IEFC_product sheet.webp', 'AGS_Product sheet.png', 'Gravite_Product Sheet.png', 'Face Cream_Product Sheet.png', 'Neck Cream_product sheet.png', 'Hand Cream_Product sheet.png', 'Shaving gel_Product sheet.png', 'Shampoo_Product sheet.png', 'particle box product sheet.png'];
  assert.deepEqual(names.map(labelOfSheet), ['Body Wash', 'Instant Eye Firming Cream', 'Anti-Gray Serum', 'Gravite', 'Face Cream', 'Neck Cream', 'Hand Cream', 'Shaving Gel', 'Shampoo', 'Particle Box']);
  const rows = names.map(labelOfSheet).map(label => ({ key: norm(label), label }));
  assert.equal(matchProduct('Face Cream', rows).label, 'Face Cream');
  assert.equal(matchProduct('IEFC', rows).label, 'Instant Eye Firming Cream');
  assert.equal(matchProduct('Anti-Grey Serum', rows).label, 'Anti-Gray Serum');
  assert.equal(matchProduct('Gravité', rows).label, 'Gravite');
  assert.equal(matchProduct('Hair Thickening Shampoo', rows).label, 'Shampoo');
  assert.equal(matchProduct('Infinite Male', rows), null);
});

test('products: Higgsfield prop elements matched to the product, the sheet-built one first', () => {
  const els = [
    { id: 'a', name: 'prop_iefc-cap-off-v2', category: 'prop', status: 'completed', description: 'Particle Instant Eye Firming Cream, CAP OFF (v2, with 360° product sheet).', created_at: 2 },
    { id: 'b', name: 'prop_iefc-cap-on-v2', category: 'prop', status: 'completed', description: 'Particle Instant Eye Firming Cream, CAP ON (v2, with 360° product sheet). The cap stays ON.', created_at: 1 },
    { id: 'c', name: 'prop_iefc', display_name: 'iefc', category: 'prop', status: 'completed', description: null, created_at: 3 },
    { id: 'd', name: 'face-cream', category: 'prop', status: 'completed', description: '', created_at: 4 },
    { id: 'e', name: 'char_frank-before', category: 'character', status: 'completed', description: 'Frank (IEFC recast)' },
    { id: 'f', name: 'face-cream-old', category: 'prop', status: 'failed' },
  ];
  const iefc = elementsFor({ key: norm('Instant Eye Firming Cream') }, els);
  assert.deepEqual(iefc.map(e => e.id), ['a', 'b', 'c']);
  assert.equal(autoElement(iefc).id, 'b');
  assert.deepEqual(elementsFor({ key: 'facecream' }, els).map(e => e.id), ['d']);
});

const card = { name: 'Plain Box', template: 'bold', headline: 'Some men ask us to ship this in a plain box', subhead: 'Particle Face Cream, made for men’s skin', cta: 'Learn More', badge: '', background: '#1C1B21', accent: '#0808F8', text_color: '#FFFFFF', product: 'center', image_prompt: 'A brown cardboard box on a kitchen counter', use_reference: true };

test('render prompt: exact copy, safe zones, the sheet by number, the element, the reference', () => {
  const refs = [{ from: 'monday' }, { from: 'sheet' }, { from: 'look' }, { from: 'look' }];
  const p = renderPrompt(card, { refs, elements: [{ id: 'el-1', label: 'Face Cream', description: 'Slim tall cylinder' }], labels: ['Face Cream'], safe: { top: 224, bottom: 560 } });
  assert.match(p, /Headline: "Some men ask us to ship this in a plain box"/);
  assert.match(p, /Button: "Learn More"/);
  assert.doesNotMatch(p, /Badge:/);
  assert.match(p, /between 15% and 64% of the height/);
  assert.match(p, /product sheet \(image 2\)/);
  assert.match(p, /<<<el-1>>>/);
  assert.match(p, /Image 1 is the brief’s reference/);
  assert.match(p, /Images 3 and 4 are past ads/);
  const plain = renderPrompt({ ...card, use_reference: false, product: 'none' }, { refs: [{ from: 'look' }] });
  assert.doesNotMatch(plain, /Product:/);
  assert.doesNotMatch(plain, /reference/);
  assert.match(renderPrompt(card, { lane: 'SFY', refs: [] }), /no Particle branding/);
});

const MAP = tidy({
  texts: [
    { role: 'label', text: 'Sensitive Content', x: 250, y: 470, w: 400, h: 50, lines: 1, weight: 'bold', condensed: false, italic: false, uppercase: false, color: '#ffffff', align: 'center' },
    { role: 'headline', text: 'Some men ask us to ship this in a plain bx', x: 200, y: 530, w: 500, h: 110, lines: 2, weight: 'regular', condensed: false, italic: false, uppercase: false, color: '#FFFFFF', align: 'center' },
    { role: 'cta', text: 'Learn More', x: 330, y: 900, w: 240, h: 44, lines: 1, weight: 'bold', condensed: false, italic: false, uppercase: false, color: 'white', align: 'center' },
  ],
  shapes: [{ role: 'panel', x: 170, y: 380, w: 560, h: 640, fill: '#1C1B21', opacity: 0.72, radius: 28, frosted: true, ellipse: false }],
  icons: [{ name: 'eye-off', x: 420, y: 400, w: 60, h: 60, color: '#FFFFFF' }],
});

test('pictures → layers: clean plate behind, frosted panel, the card’s exact copy, the original hidden on top', () => {
  assert.equal(exactCopy('Some men ask us to ship this in a plain bx', card), card.headline);
  assert.equal(exactCopy('Sensitive Content', card), 'Sensitive Content');
  const L = mapLayers(MAP, card, { cleanId: 11, renderId: 10 });
  assert.equal(L[0].name, 'Background'); assert.equal(L[0].image, 11); assert.equal(L[0].role, 'bg-image');
  const panel = L.find(l => l.name === 'Callouts' && l.kind === 'rect');
  assert.deepEqual(panel.effects, [{ type: 'BACKGROUND_BLUR', radius: 30 }]);
  assert.equal(panel.opacity, 0.72);
  const head = L.find(l => l.name === 'Headline');
  assert.equal(head.text, card.headline);
  assert.equal(head.size, Math.round(110 / (2 * 1.22)));
  assert.ok(head.w > 500 && head.x < 200);   // a little room so it wraps where the picture did
  assert.equal(L.find(l => l.name === 'CTA' && l.kind === 'text').color, '#FFFFFF');   // "white" isn't a colour → default
  assert.match(L.find(l => l.kind === 'ellipse').name, /^Icon · eye-off/);
  const orig = L[L.length - 1];
  assert.equal(orig.name, 'Original render'); assert.equal(orig.visible, false); assert.equal(orig.locked, true); assert.equal(orig.role, 'render');
});

test('pictures → layers: 4:5 and 1:1 keep everything inside their safe area', () => {
  const base = mapLayers(MAP, card, { cleanId: 11, renderId: 10 });
  for (const [w, h] of [[1080, 1350], [1200, 1200]]) {
    const L = fitLayers(base, { w, h }, { top: 0, bottom: 0, left: 0, right: 0 });
    assert.deepEqual([L[0].x, L[0].y, L[0].w, L[0].h], [0, 0, w, h]);
    for (const l of L.filter(x => !['Background', 'Original render'].includes(x.name))) {
      assert.ok(l.x >= 0 && l.x + l.w <= w + 1, `${l.name} fits across ${w}x${h}`);
      assert.ok(l.y >= 0 && l.y <= h, `${l.name} fits down ${w}x${h}`);
    }
  }
  const tall = frameFromMap({ ...card, map: MAP, clean_id: 11, render_id: 10 }, { w: 900, h: 1600 }, { safe: { top: 224, bottom: 560, left: 54, right: 54 } });
  assert.equal(tall[tall.length - 1].name, 'Safe zone');
  assert.equal(tall.find(l => l.name === 'Callouts' && l.kind === 'rect').y, 380);   // 9:16 follows the picture
});

test('layout map schema stays inside what Claude’s structured outputs accept (no minItems / maxItems)', () => {
  const walk = (o) => { if (!o || typeof o !== 'object') return; assert.ok(!('minItems' in o) && !('maxItems' in o)); Object.values(o).forEach(walk); };
  walk(MAP_SCHEMA);
  assert.deepEqual(fontOf({ condensed: true, weight: 'black', italic: true }), { family: 'Sofia Sans Extra Condensed', style: 'Black Italic', fallback: { family: 'Inter', style: 'Bold' } });
  assert.equal(fontOf({ weight: 'bold', italic: true }).style, 'Bold Italic');
  assert.equal(fontOf({ weight: 'regular', italic: true }).style, 'Italic');
});

test('house style: the designers’ fonts, sizes, case and layer names, read from their own frames', () => {
  const { learn, describe, roleOf, styleOf } = require('../src/lib/swipe/house');
  const text = (name, characters, style, y) => ({ type: 'TEXT', name, characters, style, absoluteBoundingBox: { x: 0, y, width: 600, height: 80 }, fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }] });
  const frame = (i) => ({ type: 'FRAME', name: `Face Cream | Meta | X | Kerry 900x1600 V${i}`, absoluteBoundingBox: { x: 0, y: 0, width: 900, height: 1600 }, children: [
    { type: 'RECTANGLE', name: 'Background' },
    { type: 'GROUP', name: 'Copy', children: [
      text('Headline', 'THE MATH IS SIMPLE', { fontFamily: 'Sofia Sans Extra Condensed', fontStyle: 'Black Italic', fontSize: 126, textCase: 'UPPER', lineHeightPercentFontSize: 90, letterSpacing: -1.26 }, 300),
      text('Some copy the designer never renamed', 'Some copy the designer never renamed', { fontFamily: 'Neue Haas Grotesk Display Pro', fontWeight: 500, fontSize: 40 }, 480),
      text('CTA', 'Shop Now', { fontFamily: 'Neue Haas Grotesk Display Pro', fontWeight: 700, fontSize: 36 }, 900),
    ] },
    { type: 'RECTANGLE', name: 'Safe zone', visible: false },
  ] });
  const h = learn([frame(1), frame(2), frame(3)]);
  assert.equal(h.frames, 3);
  assert.deepEqual([h.roles.headline.family, h.roles.headline.style, h.roles.headline.text_case], ['Sofia Sans Extra Condensed', 'Black Italic', 'UPPER']);
  assert.equal(h.roles.headline.size_ratio, 0.14);
  assert.equal(h.roles.headline.line_height, 90);
  assert.equal(h.roles.headline.letter_spacing, -1);
  assert.deepEqual([h.roles.subhead.family, h.roles.subhead.style], ['Neue Haas Grotesk Display Pro', 'Medium']);
  assert.equal(h.roles.cta.style, 'Bold');
  assert.deepEqual(h.layer_names, { headline: 'Headline', cta: 'CTA' });
  assert.deepEqual(h.layer_order, ['Background', 'Copy', 'Safe zone']);
  assert.match(describe(h), /headline in Sofia Sans Extra Condensed Black Italic, all caps; supporting text in Neue Haas Grotesk Display Pro Medium/);
  assert.equal(roleOf({ name: 'Shop Now', text: 'Shop Now' }, 3), 'cta');
  assert.equal(styleOf(400, true), 'Italic');
  // the rebuild sets its text in the team's fonts, named the team's way
  const L = mapLayers(MAP, card, { cleanId: 1, renderId: 2, house: { ...h, layer_names: { headline: 'HEADLINE' } } });
  const head = L.find(l => l.name === 'HEADLINE');
  assert.equal(head.font.family, 'Sofia Sans Extra Condensed');
  assert.equal(head.textCase, 'UPPER');
  assert.equal(head.lineHeight, 90);
  assert.equal(L.find(l => l.name === 'CTA' && l.kind === 'text').font.family, 'Neue Haas Grotesk Display Pro');
});
