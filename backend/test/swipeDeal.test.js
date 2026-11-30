// SWIPE 🃏 — the deal and the build plan (30 Nov 2026): copy read from the ticket, layout templates, safe zones,
// snapshots around the slot, the image prompt rules. Pure parts only.
//   cd backend && node --test test/swipeDeal.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { copyFromTicket, DEAL_SCHEMA } = require('../src/lib/swipe/deal');
const { frameLayers, safeZoneIssues, TEMPLATES } = require('../src/lib/swipe/layout');
const { neighbours } = require('../src/lib/swipe/build');
const { fullPrompt } = require('../src/lib/swipe/images');
const { DEFAULTS } = require('../src/lib/swipe/config');

test('copy variants come from the ticket’s own lines', () => {
  const supporting = 'Marker lines on all versions.\nV1 Headline: F*ck You, Thinning Crown.\nV2 Headline: It Sat On The Surface. It Washed Away.\nV3 Headline: Done Pretending It’s Not Thinning.';
  assert.deepEqual(copyFromTicket(supporting).map(c => c.v), [1, 2, 3]);
  assert.equal(copyFromTicket(supporting)[1].text, 'It Sat On The Surface. It Washed Away.');
  assert.deepEqual(copyFromTicket('V1: Most face creams do nothing.\n- V2 – Your crow’s feet called.').map(c => c.text), ['Most face creams do nothing.', 'Your crow’s feet called.']);
  assert.deepEqual(copyFromTicket('no variants here'), []);
  // the first mention wins when the brief repeats a variant
  assert.equal(copyFromTicket('V1: First', 'V1: Second')[0].text, 'First');
});

test('the deal asks for 4–8 cards on known archetypes and templates', () => {
  const c = DEAL_SCHEMA.properties.concepts;
  // Claude's structured outputs accept minItems 0 or 1 only (30 Nov 2026: a live 400) — the counts live in the words
  const walk = (o) => (o && typeof o === 'object' ? [o, ...Object.values(o).flatMap(walk)] : []);
  assert.ok(walk(DEAL_SCHEMA).every(n => !('minItems' in n) || n.minItems <= 1), 'minItems above 1 is refused by the API');
  assert.match(c.description, /4 and 8/);
  assert.ok(c.items.properties.template.enum.every(t => TEMPLATES[t]));
  assert.ok(c.items.required.includes('image_prompt'));
});

const VOCAB = new Set(DEFAULTS.layers);
const card = { name: 'Marker Note', template: 'bold', headline: 'F*ck You, Thinning Crown.', subhead: 'Once a week. New from Particle.', cta: 'Shop Now', badge: '', background: '#F2F2F0', accent: '#0808F8', text_color: '#030B2E', product: 'right' };

test('every template, every size: named layers from the vocabulary, a Safe zone, text kept out of Meta’s bands', () => {
  for (const template of Object.keys(TEMPLATES)) {
    for (const [w, h] of [[1200, 1200], [1080, 1350], [900, 1600]]) {
      const safe = DEFAULTS.safe_zones[`${w}x${h}`];
      const L = frameLayers({ ...card, template, badge: template === 'sale' ? '25% OFF' : '' }, { w, h }, { safe, lane: 'Particle' });
      assert.ok(L.every(l => VOCAB.has(l.name)), `${template} ${w}x${h}: ${L.map(l => l.name).filter(n => !VOCAB.has(n))}`);
      assert.ok(L.some(l => l.kind === 'safe' && l.name === 'Safe zone'));
      assert.ok(L.some(l => l.name === 'Headline'));
      assert.ok(L.filter(l => l.kind === 'text').every(l => l.x >= 0 && l.x + l.w <= w + 1 && l.y >= 0 && l.y < h));
      if (w === 900) {
        const top = L.filter(l => l.kind === 'text' && l.name !== 'Logo').every(l => l.y >= safe.top);
        assert.ok(top, `${template}: text in the top band`);
        const cta = L.find(l => l.name === 'CTA' && l.kind === 'rect');
        assert.ok(!cta || cta.y + cta.h <= h - safe.bottom, `${template}: CTA in the bottom band`);
      }
    }
  }
});

test('lanes: SFY carries no Particle branding; a generated scene gets a scrim', () => {
  const sfy = frameLayers(card, { w: 1200, h: 1200 }, { lane: 'SFY' });
  assert.ok(!sfy.some(l => l.kind === 'text' && /PARTICLE/.test(l.text)));
  assert.equal(sfy.find(l => l.name === 'CTA' && l.kind === 'text').text, 'Shop Now');   // the card's CTA wins
  assert.equal(frameLayers({ ...card, cta: '' }, { w: 1200, h: 1200 }, { lane: 'SFY' }).find(l => l.name === 'CTA' && l.kind === 'text').text, 'Read More');
  const withImg = frameLayers({ ...card, image_id: 7 }, { w: 900, h: 1600 }, {});
  assert.equal(withImg.find(l => l.name === 'Background').image, 7);
  assert.ok(withImg.some(l => l.kind === 'scrim'));
});

test('the safe-zone check flags text in a band', () => {
  const L = [{ kind: 'text', name: 'Headline', x: 54, y: 100, w: 700, size: 80, text: 'Hello there' }];
  assert.equal(safeZoneIssues(L, { w: 900, h: 1600 }, { top: 224, bottom: 560, left: 54, right: 54 })[0].side, 'top');
});

test('snapshots: the sections and month headers around the slot, nearest first', () => {
  const nodes = [
    { id: 'a', type: 'SECTION', x: 0, y: 1000, w: 4000, h: 3100 },
    { id: 'b', type: 'SECTION', x: 4500, y: 1000, w: 4000, h: 3100 },
    { id: 'far', type: 'SECTION', x: 0, y: 90000, w: 4000, h: 3100 },
    { id: 'band', type: 'FRAME', band: true, x: 0, y: 0, w: 30000, h: 572 },
    { id: 'junk', type: 'FRAME', x: 9000, y: 1000, w: 70, h: 100 },
  ];
  const n = neighbours(nodes, { x: 9000, y: 1000, w: 4000, h: 3100 });
  assert.deepEqual(n.map(x => x.id), ['b', 'a', 'band']);
});

test('image prompts always carry the no-text rules', () => {
  const p = fullPrompt('A man in a sunlit bathroom, morning');
  assert.match(p, /sunlit bathroom/); assert.match(p, /No text/); assert.match(p, /no logos/);
});

test('Monday file types come with a dot (".jpg") — references are still found', () => {
  const { isImage } = require('../src/lib/swipe/tickets');
  assert.equal(isImage({ file_extension: '.jpg', name: 'f8798099.jpg' }), true);
  assert.equal(isImage({ file_extension: 'PNG' }), true);
  assert.equal(isImage({ file_extension: '', name: 'Primal Viking.webp' }), true);
  assert.equal(isImage({ file_extension: '.pdf', name: 'brief.pdf' }), false);
  assert.equal(isImage({ file_extension: '.mp4' }), false);
});

test('reference mesh: the reference’s structure in our type — every spec keeps text out of Meta’s bands', () => {
  const safe = DEFAULTS.safe_zones['900x1600'];
  for (const text_pos of ['top', 'middle', 'bottom']) {
    for (const band of ['none', 'top', 'bottom']) {
      for (const product_size of ['small', 'hero']) {
        const spec = { text_pos, align: 'center', headline_size: 'xl', product_pos: 'center', product_size, band, band_text: band === 'none' ? '' : 'Men 40+: natural testosterone support' };
        const L = frameLayers({ ...card, template: 'reference', layout_spec: spec, headline: 'BRING BACK THE MAN SHE CAN’T RESIST.' }, { w: 900, h: 1600 }, { safe });
        const head = L.find(l => l.name === 'Headline');
        assert.equal(head.align, 'CENTER');
        for (const l of L.filter(x => x.kind === 'text' && x.name !== 'Logo')) {
          assert.ok(l.y >= safe.top, `${text_pos}/${band}: ${l.name} at ${l.y} is in the top band`);
          assert.ok(l.y + l.size <= 1600 - safe.bottom + 2, `${text_pos}/${band}: ${l.name} at ${l.y} is in the bottom band`);
        }
        if (band !== 'none') assert.ok(L.some(l => l.name === 'Subhead' && /Men 40\+/.test(l.text)));
      }
    }
  }
  const top = frameLayers({ ...card, template: 'reference', layout_spec: { text_pos: 'top', align: 'left', headline_size: 'l', product_pos: 'right', product_size: 'large', band: 'none', band_text: '' } }, { w: 1200, h: 1200 }, {});
  const bot = frameLayers({ ...card, template: 'reference', layout_spec: { text_pos: 'bottom', align: 'left', headline_size: 'l', product_pos: 'right', product_size: 'large', band: 'none', band_text: '' } }, { w: 1200, h: 1200 }, {});
  assert.ok(bot.find(l => l.name === 'Headline').y > top.find(l => l.name === 'Headline').y);
});

test('the deal reads the reference first (new format → stick to it) and gives every card a layout spec', () => {
  const { LAYOUT_SPEC } = require('../src/lib/swipe/deal');
  assert.ok(DEAL_SCHEMA.required.includes('reference_read'));
  assert.ok(DEAL_SCHEMA.properties.reference_read.required.includes('looks_like_past'));
  assert.ok(DEAL_SCHEMA.properties.concepts.items.required.includes('layout_spec'));
  assert.ok(LAYOUT_SPEC.properties.band.enum.includes('top'));
  assert.ok(TEMPLATES.reference);
});

test('Upspring ad links in a brief become references', () => {
  const { upspringIds } = require('../src/lib/swipe/tickets');
  assert.deepEqual(upspringIds('Reference: https://app.upspring.ai/public/intelligence/ad/b583bacb13e6 . 3 versions'), ['b583bacb13e6']);
  assert.deepEqual(upspringIds('a https://app.upspring.ai/public/intelligence/ad/82748e8ded61.', 'and https://app.upspring.ai/public/intelligence/ad/82748e8ded61'), ['82748e8ded61']);
  assert.deepEqual(upspringIds('no links here, https://figma.com/x'), []);
});

test('references named or linked in a brief: missing files, image links (safely), not Figma / Monday / docs', () => {
  const { mentionedFiles, briefImageLinks, safeUrl } = require('../src/lib/swipe/tickets');
  assert.deepEqual(mentionedFiles('Please look at attached reference (aca46d3f-1a8b-4536-a8e4-c8631042f9fe.jpg, Fem Plus)'), ['aca46d3f-1a8b-4536-a8e4-c8631042f9fe.jpg']);
  const fb = 'https://www.facebook.com/ads/image/?d=AQKVCDXMADcCyT0f603Ucl';
  assert.deepEqual(briefImageLinks(`Reference (our own GV Megan static): ${fb}.`), [fb]);
  assert.deepEqual(briefImageLinks('https://www.figma.com/design/x https://particleformen.monday.com/boards/1 https://docs.google.com/d/1 https://app.upspring.ai/public/intelligence/ad/abc12345'), []);
  assert.equal(safeUrl(fb), true);
  for (const bad of ['http://example.com/a.jpg', 'https://localhost/x.png', 'https://127.0.0.1/x.png', 'https://10.0.0.5/x.png', 'https://[::1]/x.png', 'https://metadata.internal/x', 'not a url']) assert.equal(safeUrl(bad), false, bad);
});
