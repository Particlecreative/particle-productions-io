// SWIPE 🃏 (30 Nov 2026) — the pure parts: naming grammar, routing, placement, the learner's page reading, the write guard.
//   cd backend && node --test test/swipe.test.js
const test = require('node:test');
const assert = require('node:assert/strict');

const G = require('../src/lib/swipe/grammar');
const { routeTicket, eventOf } = require('../src/lib/swipe/route');
const P = require('../src/lib/swipe/place');
const { labelPages, learnPage, diffModels } = require('../src/lib/swipe/structure');
const { classify } = require('../src/lib/swipe/library');
const { writer } = require('../src/lib/swipe/figma');
const { cleanPatch, mayUse, DEFAULTS } = require('../src/lib/swipe/config');

test('section names: evergreen, campaign, concepts with " | " inside, creators', () => {
  const a = G.parseSection("Face Cream | Meta | Crow's Feet Funnel - Before & After Slogan | Kerry");
  assert.equal(a.ok, true); assert.equal(a.shape, 'evergreen');
  assert.equal(a.product, 'Face Cream'); assert.equal(a.channel, 'Meta'); assert.equal(a.creator, 'Kerry');
  assert.equal(a.concept, "Crow's Feet Funnel - Before & After Slogan");

  const b = G.parseSection('Neck Cream | Black Friday 2026 | Meta | Extra 25 | DAN');
  assert.equal(b.shape, 'campaign'); assert.equal(b.campaign, 'Black Friday 2026'); assert.equal(b.concept, 'Extra 25'); assert.equal(b.creator, 'DAN');

  const c = G.parseSection('Recovery Gel | META | 55+ Angle | ADGE | Targeted Relief, Proven Science | DAN');
  assert.equal(c.channel, 'META'); assert.equal(c.concept, '55+ Angle | ADGE | Targeted Relief, Proven Science'); assert.equal(c.creator, 'DAN');

  const d = G.parseSection('Face Cream | Meta | Comparison');   // no creator: a one-word concept stays the concept
  assert.equal(d.ok, true); assert.equal(d.concept, 'Comparison'); assert.equal(d.creator, null);

  assert.equal(G.parseSection('1').ok, false);
  assert.equal(G.parseSection('Article sponsor').ok, false);
  assert.equal(G.parseSection('Gravité &amp; Co | Meta | X | DAN').product, 'Gravité & Co');
});

test('frame names: both habits', () => {
  assert.deepEqual(
    (({ base, w, h, v, sep, vPad }) => ({ base, w, h, v, sep, vPad }))(G.parseFrame('Face Cream | Meta | Man to Man Images | DAN 1200x1200 V1')),
    { base: 'Face Cream | Meta | Man to Man Images | DAN', w: 1200, h: 1200, v: 1, sep: ' ', vPad: 1 });
  const f = G.parseFrame('Recovery Gel | META | Say Goodbye 900x1600_V02');
  assert.equal(f.w, 900); assert.equal(f.h, 1600); assert.equal(f.v, 2); assert.equal(f.sep, '_'); assert.equal(f.vPad, 2);
});

test('names are written in the page’s own style', () => {
  const parts = { product: 'Face Cream', channel: 'Meta', concept: "Crow's Feet Funnel", creator: 'DAN' };
  assert.equal(G.formatSection(parts), "Face Cream | Meta | Crow's Feet Funnel | DAN");
  assert.equal(G.formatSection(parts, { channelCase: 'upper' }), "Face Cream | META | Crow's Feet Funnel | DAN");
  assert.equal(G.formatFrame(parts, 900, 1600, 2), "Face Cream | Meta | Crow's Feet Funnel | DAN 900x1600 V2");
  assert.equal(G.formatFrame(parts, 900, 1600, 2, { frameCreator: false, sep: '_', vPad: 2 }), "Face Cream | Meta | Crow's Feet Funnel 900x1600_V02");
  // a "|" inside a part can't break the grammar
  assert.equal(G.formatSection({ ...parts, concept: 'A | B' }), 'Face Cream | Meta | A / B | DAN');
});

test('concept from a Monday title: product, channel, tool and size noise go', () => {
  assert.equal(G.conceptFromTitle('Face Cream | Meta | Claude | Crow’s Feet Funnel Static V2', { product: 'Face Cream', channel: 'Meta' }), 'Crow’s Feet Funnel');
  assert.equal(G.conceptFromTitle('Gravité | Black Friday 2026 | Meta | Extra 25 1080x1350', { product: 'Gravité', campaign: 'Black Friday 2026' }), 'Extra 25');
  assert.equal(G.conceptFromTitle('Just a title'), 'Just a title');
});

test('creator tags follow the team’s own way of signing', () => {
  const creators = [{ figma_name: 'DAN', person_name: 'Dan Levi' }, { figma_name: 'Kerry', person_name: 'Kerry Adams' }];
  assert.equal(G.creatorTag('Dan Levi', creators), 'DAN');
  assert.equal(G.creatorTag('Kerry Adams', creators), 'Kerry');
  assert.equal(G.creatorTag('Natalie Stone', creators), 'NATALIE');
  assert.equal(G.creatorTag('', creators), 'SWIPE');
});

const FILES = [
  { file_key: 'P', name: 'MEDIA-Products-2026', role: 'products', pages: [
    { page_id: '1:6', label: 'Face Cream', group: '🧴 Single Products' },
    { page_id: '242:48', label: 'Gravité', group: '🧴 Single Products' },
    { page_id: '1:8', label: 'Invisible Sunscreen™', group: '🧴 Single Products' },
    { page_id: '1:23', label: 'NeoRoot', group: '🧴 Single Products' },
    { page_id: '14121:538', label: 'Gravite Bundle', group: '📦 Bundles' },
    { page_id: '7353:1285', label: 'Multiple Products', group: '📦 Bundles' },
  ] },
  { file_key: 'H', name: 'MEDIA-Holidays-2026', role: 'holidays', pages: [
    { page_id: '9:1', label: 'BFCM SALE', group: null },
    { page_id: '9:2', label: 'Easter', group: null },
  ] },
];
const ALIASES = [{ alias: 'Sunscreen', canonical: 'Invisible Sunscreen™', page_id: '1:8' }, { alias: 'Gravite', canonical: 'Gravité', page_id: '242:48' }];

test('routing: rules in order — pinned, holiday, bundle, several products, one product, inbox', () => {
  const t = (over) => ({ id: '1', name: 'X | Meta | Concept', products: [], campaigns: [], holiday: null, brand: 'Particle', ...over });
  assert.equal(routeTicket(t({ products: ['Face Cream'] }), { files: FILES, aliases: ALIASES }).page_label, 'Face Cream');
  const g = routeTicket(t({ products: ['Gravite'] }), { files: FILES, aliases: ALIASES });
  assert.equal(g.page_label, 'Gravité'); assert.equal(g.rule, 5);
  assert.equal(routeTicket(t({ products: ['Sunscreen'] }), { files: FILES, aliases: ALIASES }).page_label, 'Invisible Sunscreen™');
  const bf = routeTicket(t({ products: ['Neck Cream'], campaigns: ['Black Friday 2026'] }), { files: FILES, aliases: ALIASES });
  assert.equal(bf.rule, 2); assert.equal(bf.page_label, 'BFCM SALE'); assert.equal(bf.file_key, 'H');
  assert.equal(routeTicket(t({ products: ['Gravite Bundle'] }), { files: FILES, aliases: ALIASES }).rule, 3);
  const multi = routeTicket(t({ products: ['Face Cream', 'NeoRoot'] }), { files: FILES, aliases: ALIASES });
  assert.equal(multi.rule, 4); assert.equal(multi.page_label, 'Multiple Products');
  const none = routeTicket(t({ products: ['Recovery Gel'] }), { files: FILES, aliases: ALIASES });
  assert.equal(none.inbox, true); assert.equal(none.rule, 6);
  const pinned = routeTicket(t({ products: ['Face Cream'] }), { files: FILES, aliases: ALIASES, rules: [{ id: 1, priority: 10, pinned: true, match: { product: 'Face Cream' }, target_file: 'P', target_page: '1:23' }] });
  assert.equal(pinned.rule, 1); assert.equal(pinned.page_label, 'NeoRoot');
  // a holiday with no page never makes one: Inbox
  const ny = routeTicket(t({ products: ['Face Cream'], holiday: "New Year's" }), { files: FILES, aliases: ALIASES });
  assert.equal(ny.inbox, true); assert.match(ny.reason, /no page/);
  // other brands aren't in the MEDIA files
  assert.equal(routeTicket(t({ products: ['Joint Mobility'], brand: 'Ashford' }), { files: FILES }).inbox, true);
  assert.equal(eventOf(t({ holiday: 'None' })), null);
});

test('section layout: 3 sizes → 4550 tall, the team’s 2 sizes → 3100; width = 100 + 1300 × variants', () => {
  const three = P.sectionLayout(3, { '1200x1200': true, '1080x1350': true, '900x1600': true });
  assert.equal(three.width, 4000); assert.equal(three.height, 4550); assert.equal(three.frames.length, 9);
  const two = P.sectionLayout(2, ['1200x1200', '900x1600']);
  assert.equal(two.width, 2700); assert.equal(two.height, 3100);
  assert.deepEqual(two.frames.map(f => [f.size, f.x, f.y]), [['1200x1200', 100, 100], ['1200x1200', 1400, 100], ['900x1600', 100, 1400], ['900x1600', 1400, 1400]]);
});

// A page laid out like the real ones: a month header, then a row of sections with a 500 px gap
const PAGE = [
  { id: '19432:2459', type: 'FRAME', name: '8', x: 0, y: 15516, w: 31509, h: 572 },
  { id: '19432:4266', type: 'SECTION', name: 'A | Meta | One | DAN', x: 0, y: 16588, w: 5300, h: 3100 },
  { id: '19482:93', type: 'SECTION', name: 'A | Meta | Two | DAN', x: 5800, y: 16588, w: 2700, h: 3100 },
  { id: '19516:232', type: 'SECTION', name: 'A | Meta | Three | DAN', x: 9000, y: 16588, w: 9200, h: 3100 },
  { id: '19571:2', type: 'SECTION', name: 'A | Meta | Four | NATALIE', x: 18700, y: 16588, w: 2700, h: 3100 },
  { id: '19495:98', type: 'FRAME', name: 'Article sponsor', x: 21900, y: 16600, w: 72, h: 102 },
];

test('placement: next free slot after the newest section in the newest row, past anything in the way', () => {
  const s = P.nextSlot(PAGE, { w: 4000, h: 4550 });
  // the rightmost section ends at 21400 → +500 = 21900, but a small frame sits there → moved past it
  assert.equal(s.y, 16588);
  assert.equal(s.x, 21900 + 72 + 500);
  assert.match(s.reason, /moved past 1/);
  assert.equal(PAGE.some(n => P.overlaps(s, n)), false);
  // a re-run reuses its own spot
  assert.deepEqual((({ x, y }) => ({ x, y }))(P.nextSlot(PAGE, { w: 4000, h: 4550 }, { existing: { x: 100, y: 200, w: 4000, h: 4550 } })), { x: 100, y: 200 });
  // empty page → origin; header only → under it with the page's header gap
  assert.equal(P.nextSlot([], { w: 10, h: 10 }).x, 0);
  const h = P.nextSlot([PAGE[0]], { w: 4000, h: 3100 });
  assert.equal(h.y, 15516 + 572 + 500);
  // check after writing
  assert.equal(P.verify(PAGE, { id: 'new', ...s }, s).ok, true);
  assert.equal(P.verify(PAGE, { id: 'new', x: 0, y: 16588, w: 10, h: 10 }, null).ok, false);
});

test('learner: pages under their dividers, grid and habits measured', () => {
  const pages = labelPages([
    { id: '2655:2988', name: '🧴 Single Products' }, { id: '1:18', name: '       ↪ AFC' }, { id: '1:6', name: '       ↪ Face Cream' },
    { id: '2003:4', name: '-' }, { id: '2655:2989', name: '📦 Bundles' }, { id: '14096:93', name: '       ↪ Advanced Bundle' }, { id: '2004:7', name: 'cover' },
  ]);
  assert.deepEqual(pages.map(p => [p.label, p.group]), [['AFC', '🧴 Single Products'], ['Face Cream', '🧴 Single Products'], ['Advanced Bundle', '📦 Bundles']]);
  // a file without ↪ pages: every page is a target
  assert.deepEqual(labelPages([{ id: '1', name: 'Easter' }, { id: '2', name: 'BFCM SALE' }]).map(p => p.label), ['Easter', 'BFCM SALE']);

  const sample = { id: '19571:2', type: 'SECTION', name: 'A | META | Four | NATALIE', x: 18700, y: 16588, w: 2700, h: 3100, children: [
    { type: 'FRAME', name: 'A | META | Four 1200x1200_V1', x: 18800, y: 16688, w: 1200, h: 1200 },
    { type: 'FRAME', name: 'A | META | Four 1200x1200_V2', x: 20100, y: 16688, w: 1200, h: 1200 },
    { type: 'FRAME', name: 'A | META | Four 900x1600_V1', x: 18800, y: 17988, w: 900, h: 1600 },
  ] };
  const l = learnPage(PAGE, [sample]);
  assert.equal(l.grid.padding, 100); assert.equal(l.grid.pitch, 1300); assert.deepEqual(l.grid.rows, ['1200x1200', '900x1600']);
  assert.equal(l.grid.gap, 500); assert.equal(l.grid.header_gap, 500);
  assert.equal(l.grammar.sep, '_'); assert.equal(l.grammar.frame_creator, false);
  assert.equal(l.parsed.filter(s => s.parsed.ok).length, 4);
});

test('learner diff: new, removed, renamed pages and section counts', () => {
  const d = diffModels(
    [{ file_key: 'P', page_id: '1', label: 'Face Cream', sections: 10 }, { file_key: 'P', page_id: '2', label: 'Old', sections: 1 }],
    [{ file_key: 'P', page_id: '1', label: 'Face Cream', sections: 12 }, { file_key: 'P', page_id: '3', label: 'Recovery Gel', grp: '🧴 Single Products', sections: 3 }]);
  assert.deepEqual(d.added.map(x => x.label), ['Recovery Gel']);
  assert.deepEqual(d.removed.map(x => x.label), ['Old']);
  assert.deepEqual(d.sections, [{ file_key: 'P', label: 'Face Cream', from: 10, to: 12 }]);
});

test('archetypes from concept names', () => {
  assert.equal(classify('Coffee Comparison'), 'comparison');
  assert.equal(classify("Crow's Feet - Before & After Slogan"), 'before_after');
  assert.equal(classify('Review Bubbles Hero'), 'social_proof');
  assert.equal(classify('Extra 25'), 'sale_hero');
  assert.equal(classify('Something else entirely'), null);
});

test('write guard: Rehearsal writes only to the test file; On Air only to registered files', () => {
  const cfg = { test_file_key: 'TESTFILE' };
  const files = [{ file_key: 'MEDIA1' }, { file_key: 'DUP', rehearsal_target: true }];
  const r = writer({ mode: 'rehearsal', cfg, files });
  assert.equal(r.check('TESTFILE'), true);
  assert.equal(r.check('DUP'), true);
  assert.throws(() => r.check('MEDIA1'), /Rehearsal writes only to the test file/);
  const live = writer({ mode: 'on_air', cfg, files });
  assert.equal(live.check('MEDIA1'), true);
  assert.throws(() => live.check('SOMEONE_ELSES'), /isn’t a registered MEDIA file/);
});

test('settings: the mode can’t be changed through a settings save; access levels', () => {
  assert.equal('mode' in cleanPatch({ mode: 'on_air', access: 'editor' }), false);
  assert.throws(() => cleanPatch({ access: 'root' }), /access/);
  assert.throws(() => cleanPatch({ test_file_key: 'nope' }), /file key/);
  assert.equal(DEFAULTS.mode, 'rehearsal');
  assert.equal(mayUse({ role: 'Admin' }, { access: 'admin' }), true);
  assert.equal(mayUse({ role: 'Editor' }, { access: 'admin' }), false);
  assert.equal(mayUse({ role: 'Editor' }, { access: 'editor' }), true);
  assert.equal(mayUse({ role: 'Accounting' }, { access: 'everyone' }), false);
});

// ── lanes (Tomer, 30 Nov 2026: the GT, SCIENCE4U and WE-ARE-COLOGNES files) ──
test('lane sections: the lane (and an AI tool) after the channel aren’t the concept', () => {
  const a = G.parseSection('Gravité | Meta | WAC | TOP 5 LADY-KILLER COLOGNES FOR MEN | NATALIE');
  assert.equal(a.lane, 'WAC'); assert.equal(a.concept, 'TOP 5 LADY-KILLER COLOGNES FOR MEN'); assert.equal(a.creator, 'NATALIE');
  const b = G.parseSection('Gravité | Meta | ChatGPT | WAC | Make Her Lean In | Kerry');
  assert.equal(b.tool, 'ChatGPT'); assert.equal(b.lane, 'WAC'); assert.equal(b.concept, 'Make Her Lean In');
  assert.equal(G.parseSection('Gravité | Meta | WAC | Over 35? It&#39;s Time to Retire the Cologne | DAN').concept, 'Over 35? It\'s Time to Retire the Cologne');
  assert.equal(G.formatSection({ product: 'Gravité', channel: 'Meta', lane: 'WAC', concept: 'Make Her Lean In', creator: 'Kerry' }), 'Gravité | Meta | WAC | Make Her Lean In | Kerry');
  assert.equal(G.formatSection({ product: 'Face Cream', channel: 'Meta', lane: 'Particle', concept: 'X', creator: 'DAN' }), 'Face Cream | Meta | X | DAN');
  assert.equal(G.laneOfTitle('Gravité | WAC | Meta | Make Her Lean In'), 'WAC');
  assert.equal(G.laneOfTitle('Neck Cream | Science For You | Meta | Tech neck'), 'SFY');
  assert.equal(G.laneOfTitle('Face Cream | Meta | GTX Hero'), 'Particle');   // "GT" only as a whole part
  assert.equal(G.conceptFromTitle('Gravité | WAC | Meta | Claude | Make Her Lean In', { product: 'Gravité' }), 'Make Her Lean In');
});

test('routing by lane: a lane ticket goes to its lane’s file; seasonal lane ads stay on the product page', () => {
  const lanes = [...FILES.map(f => ({ ...f, lane: 'Particle' })),
    { file_key: 'W', name: 'WE-ARE-COLOGNES-2026', role: 'products', lane: 'WAC', pages: [{ page_id: '3001:99', label: 'Gravité', group: '🧴 PRODUCTS' }] },
    { file_key: 'S', name: 'SCIENCE4U-2026', role: 'products', lane: 'SFY', pages: [{ page_id: '3001:285', label: 'Neck Cream', group: '🧴 PRODUCTS' }] }];
  const t = (over) => ({ id: '1', products: [], campaigns: [], holiday: null, brand: 'Particle', ...over });
  const wac = routeTicket(t({ name: 'Gravité | WAC | Meta | Make Her Lean In', products: ['Gravite'] }), { files: lanes, aliases: ALIASES });
  assert.equal(wac.file_key, 'W'); assert.equal(wac.page_label, 'Gravité'); assert.equal(wac.lane, 'WAC');
  // a WAC Christmas ad: WAC has no Holidays file, so it lands on WAC › Gravité
  const xmas = routeTicket(t({ name: 'Gravité | WAC | Meta | The 5 Colognes Men Want This Christmas', products: ['Gravité'] }), { files: lanes, aliases: ALIASES });
  assert.equal(xmas.file_key, 'W'); assert.equal(xmas.rule, 5);
  // Particle tickets still go to the Particle files
  assert.equal(routeTicket(t({ name: 'Gravité | Meta | Gold', products: ['Gravité'] }), { files: lanes, aliases: ALIASES }).file_key, 'P');
  // a lane with no file registered → Inbox, saying so
  const gt = routeTicket(t({ name: 'Face Cream | GT | Meta | Top 5', products: ['Face Cream'] }), { files: lanes, aliases: ALIASES });
  assert.equal(gt.inbox, true); assert.match(gt.reason, /GT lane/);
  // a product the lane file doesn't have → Inbox in that file
  const miss = routeTicket(t({ name: 'Face Cream | SFY | Meta | Article', products: ['Face Cream'] }), { files: lanes, aliases: ALIASES });
  assert.equal(miss.inbox, true); assert.equal(miss.file_key, 'S');
});

test('placement on lane pages: month headers side by side → after the newest section under the rightmost header', () => {
  const page = [
    { id: '7367:47', type: 'FRAME', name: '3', x: 10574, y: 0, w: 18300, h: 572 },
    { id: '11127:2', type: 'FRAME', name: '4', x: 29374, y: 0, w: 40901, h: 572 },
    { id: '11048:498', type: 'SECTION', name: 'G | Meta | WAC | A | N', x: 10574, y: 1050, w: 18300, h: 3122 },
    { id: '11127:4', type: 'SECTION', name: 'G | Meta | WAC | B | D', x: 29374, y: 1050, w: 6600, h: 3122 },
    { id: '11226:2', type: 'SECTION', name: 'G | Meta | WAC | C | K', x: 63709, y: 1050, w: 5300, h: 3100 },
    { id: '11048:1086', type: 'FRAME', name: 'Frame 15', x: 9374, y: 1050, w: 1016, h: 2445 },
  ];
  const s = P.nextSlot(page, { w: 4000, h: 4550 });
  assert.equal(s.y, 1050); assert.equal(s.x, 63709 + 5300 + 500);
  assert.match(s.reason, /“4”/);
});

test('placement from the real holiday pages: wrapped rows fill up, then a new row; an empty new header is used', () => {
  // Easter: one header, rows of five 9200-wide sections; the newest section sits in a short last row
  const easter = [{ id: '5001:64', type: 'FRAME', name: '3', x: -604, y: -9349, w: 48000, h: 572 }];
  const rowY = [-7889, -4289, -689, 2911];
  let id = 100;
  for (const y of rowY) for (let i = 0; i < 5; i++) easter.push({ id: `5${id++}:2`, type: 'SECTION', name: `P${id} | META | Easter | DAN`, x: -604 + i * 9700, y, w: 9200, h: 3100 });
  easter.push({ id: '5548:2', type: 'SECTION', name: 'Face Cream | META | Easter | DAN', x: -604, y: 6511, w: 15700, h: 3100 });
  const s1 = P.nextSlot(easter, { w: 4000, h: 3100 });
  assert.equal(s1.y, 6511); assert.equal(s1.x, -604 + 15700 + 500);   // fits in the last row
  const s2 = P.nextSlot(easter, { w: 40000, h: 3100 });                 // doesn't fit → a new row below
  assert.equal(s2.x, -604); assert.equal(s2.y, 6511 + 3100 + 500); assert.match(s2.reason, /new row/);
  // the New Year's page: only an empty "1" header → first section under it
  const ny = P.nextSlot([{ id: '5001:29', type: 'FRAME', name: '1', x: -9007, y: -8115, w: 34953, h: 572 }], { w: 4000, h: 3100 });
  assert.equal(ny.x, -9007); assert.equal(ny.y, -8115 + 572 + 500);
  // the team opened December under November's row → Swipe starts December
  const dec = [...PAGE, { id: '19600:1', type: 'FRAME', name: '9', x: 0, y: 21000, w: 31509, h: 572 }];
  const d = P.nextSlot(dec, { w: 4000, h: 3100 });
  assert.equal(d.y, 21000 + 572 + 500); assert.match(d.reason, /“9”/);
});

test('concept names lose the product and channel words the title repeats', () => {
  assert.equal(G.conceptFromTitle('Infinite Male | Meta | Claude | Infinite Male Meta Static — Premium Lifestyle Metaphor', { product: 'Infinite Male', channel: 'Meta' }), 'Premium Lifestyle Metaphor');
  assert.equal(G.conceptFromTitle('Infinite Male | Meta | Claude | Infinite Male Meta Static Product As Face', { product: 'Infinite Male', channel: 'Meta' }), 'Product As Face');
  assert.equal(G.conceptFromTitle('Hand Cream | New Year 2027 | Meta | Hero', { product: 'Hand Cream', campaign: 'New Year 2027', channel: 'Meta' }), 'Hero');
  assert.equal(G.conceptFromTitle('Face Cream | Meta | Face Cream', { product: 'Face Cream' }), 'Face Cream');   // never empty
});

test('a pasted Monday link opens its ticket', () => {
  const { itemIdFrom } = require('../src/lib/swipe/tickets');
  assert.equal(itemIdFrom('https://particleformen.monday.com/boards/8036329818/pulses/18412345678'), '18412345678');
  assert.equal(itemIdFrom('https://particleformen.monday.com/boards/8036329818/views/1/pulses/18412345678?x=1'), '18412345678');
  assert.equal(itemIdFrom('https://particleformen.monday.com/items/18412345678'), '18412345678');
  assert.equal(itemIdFrom(' 18412345678 '), '18412345678');
  assert.equal(itemIdFrom('https://www.figma.com/design/abc'), null);
});

test('frame sizes: the page’s own sizes first, then the ticket’s, then the backpanel’s (Tomer, 1 Dec 2026)', () => {
  const { pickSizes } = require('../src/lib/swipe/place');
  const all = { '1200x1200': true, '1080x1350': true, '900x1600': true };
  assert.deepEqual(pickSizes({ page: ['900x1600', '1200x1200'], ticket: ['4x5', '9x16'], cfg: all }), ['1200x1200', '900x1600']);
  assert.deepEqual(pickSizes({ page: null, ticket: ['1x1', '9x16'], cfg: all }), ['1200x1200', '900x1600']);
  assert.deepEqual(pickSizes({ page: [], ticket: ['16x9'], cfg: all }), ['1200x1200', '1080x1350', '900x1600']);
});
