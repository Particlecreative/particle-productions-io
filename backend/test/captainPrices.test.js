// Captain Caption — prices vs the price sheet at the sale % (Tomer, 13 Dec 2026: "for any sales campaign, based on the %
// of sale, check the prices" · strike-through campaigns: the prices should be aligned · $51.75 and $52 both pass).
//   cd backend && node --test test/captainPrices.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../src/lib/captain/prices');
const { pingText, pingKey, priceComment } = require('../src/lib/captain/priceNotes');

// The sheet's layout, with a few of its rows (13 Dec 2026)
const CSV = `Category,Product,Price,25% Off,Original Price,Subscription,Notes
Face / Skin,Face Cream,$69,$51.75,,,
Face / Skin,Instant Eye Firming Cream,$49,$36.75,,,
Face / Skin,Neck Cream,$59,$44.25,,,
Hair,NeoRoot Hair Renewal System,$109,$81.75,,$89,"1-month supply, one-time. $89/kit also for 3-month supply"
Hair,Anti-Gray Serum,$49,$36.75,,,
Hair,Hair Thickening Shampoo,$25,$18.75,,,
Gravité,Gravité Cologne,$89,$66.75,,,
Gravité,Gravité Deodorant,$29,$21.75,,,
Gravité,Gravité Bundle,$109,$81.75,$118,,
Bundles,Eyebag-Killer Set,$99,$74.25,$118,,
Bundles,Power Shower Set,$38,$28.50,$49,$33,
Shaving,Anti-Aging Shaving Gel,$29,$21.75,,,
`;
const LIST = P.parseSheet(CSV);
const byName = (n) => LIST.find(p => p.name === n);

test('the sheet: columns found by header, $ and quotes read, empty cells null', () => {
  assert.equal(LIST.length, 12);
  assert.deepEqual(byName('NeoRoot Hair Renewal System'), { name: 'NeoRoot Hair Renewal System', category: 'Hair', price: 109, sale25: 81.75, original: null, subscription: 89, notes: '1-month supply, one-time. $89/kit also for 3-month supply' });
  assert.equal(byName('Gravité Bundle').original, 118);
  assert.equal(P.sheetCsvUrl('https://docs.google.com/spreadsheets/d/AAAAAAAAAAAAAAAAAAAA-sample-sheet-id/edit?usp=sharing'), 'https://docs.google.com/spreadsheets/d/AAAAAAAAAAAAAAAAAAAA-sample-sheet-id/export?format=csv');
  assert.equal(P.sheetCsvUrl('https://example.com/x'), null);
});

test('Monday product names and ticket names → the sheet product', () => {
  const name = (s) => P.productFor(s, LIST)?.name || null;
  assert.equal(name('Face Cream'), 'Face Cream');
  assert.equal(name('Shampoo'), 'Hair Thickening Shampoo');
  assert.equal(name('Anti Gray Serum'), 'Anti-Gray Serum');
  assert.equal(name('Gravite Bundle'), 'Gravité Bundle');
  assert.equal(name('Gravité'), 'Gravité Cologne');
  assert.equal(name('Deodorant'), 'Gravité Deodorant');
  assert.equal(name('Eye Bag-Killer Set'), 'Eyebag-Killer Set');
  assert.equal(name('Eyebag Killer Set'), 'Eyebag-Killer Set');
  assert.equal(name('NeoRoot'), 'NeoRoot Hair Renewal System');
  assert.equal(name('Shaving Gel'), 'Anti-Aging Shaving Gel');
  assert.equal(name('Multiple Products'), null);
  assert.equal(name('-'), null);
  assert.deepEqual(P.productsNamedIn('Face Cream $69 $52 · Neck Cream $59 $44 · Gravité Bundle', LIST).map(p => p.name), ['Gravité Bundle', 'Face Cream', 'Neck Cream']);
  assert.deepEqual(P.productsNamedIn('Cologne + Deodorant', LIST).map(p => p.name), ['Gravité Deodorant', 'Gravité Cologne']);
});

test('money and discounts: "Free shipping over $50" is not a price; "Save $17" is a saving', () => {
  assert.deepEqual(P.amounts('$69 → $51.75').map(a => [a.value, a.cents, a.save]), [[69, false, false], [51.75, true, false]]);
  assert.deepEqual(P.amounts('Free shipping over $50'), []);
  assert.deepEqual(P.amounts('Save $17 today').map(a => a.save), [true]);
  assert.deepEqual(P.amounts('$17 OFF').map(a => a.save), [true]);
  assert.deepEqual(P.discounts('25% OFF · WARNING: Side Effects May Include Saving 25% · 97% of men agree').map(d => d.value), [25, 25]);
});

test('the sale %: what the brief says (the New Year brief), else the code', () => {
  const brief = 'NEW YEAR’S SALE 2027 — Sat Dec 26 to Sun Jan 3 · 25% off sitewide · code NEWYEAR25';
  assert.equal(P.saleOf([brief]), 25);
  assert.equal(P.saleOf(['Use code BLACK30 at checkout']), 30);
  assert.equal(P.saleOf(['Face Cream | New Year 2027 | Meta | Hero']), null);
});

const T = (id, text, struck = []) => ({ id, text, struck });

test('25% off: exact cents and whole dollars both pass; $53 / $51 don’t (Tomer, 13 Dec 2026)', () => {
  const fc = [byName('Face Cream')];
  for (const now of ['$52', '$51.75']) assert.deepEqual(P.judge({ pieces: [T('a', '$69', ['$69']), T('b', now)], products: fc, pct: 25 }), [], now);
  for (const [now, fix] of [['$53', '$52'], ['$51', '$52'], ['$51.99', '$51.75']]) {
    const [i, ...rest] = P.judge({ pieces: [T('a', '$69', ['$69']), T('b', now)], products: fc, pct: 25 });
    assert.equal(rest.length, 0);
    assert.deepEqual([i.piece_id, i.found, i.fix, i.severity], ['b', now, fix, 'must_fix'], now);
    assert.match(i.rule, /Face Cream: \$69 · 25% off = \$51\.75 \(\$52\)/);
  }
});

test('the struck-through price must be the full price — not the sale price, not another product’s', () => {
  const fc = [byName('Face Cream')];
  const [rev] = P.judge({ pieces: [T('a', '$52', ['$52']), T('b', '$69')], products: fc, pct: 25 });
  assert.deepEqual([rev.piece_id, rev.found, rev.fix], ['a', '$52', '$69']);
  assert.match(rev.note, /struck-through price should be the full price/);
  // Gravité Deodorant 9x16 showed Neck Cream's prices ($59 → $44) — both wrong
  const deo = P.judge({ pieces: [T('a', '$59', ['$59']), T('b', '$44')], products: [byName('Gravité Deodorant')], pct: 25 });
  assert.deepEqual(deo.map(i => [i.found, i.fix]), [['$59', '$29'], ['$44', '$22']]);
});

test('bundles: the compare-at price may be the struck one; subscription prices pass', () => {
  const gb = [byName('Gravité Bundle')];
  assert.deepEqual(P.judge({ pieces: [T('a', '$118', ['$118']), T('b', '$82')], products: gb, pct: 25 }), []);
  assert.deepEqual(P.judge({ pieces: [T('a', '$109 → $82', ['$109'])], products: gb, pct: 25 }), []);
  assert.deepEqual(P.judge({ pieces: [T('a', '$109', ['$109']), T('b', '$89/kit with subscription')], products: [byName('NeoRoot Hair Renewal System')], pct: 25 }), []);
  assert.deepEqual(P.judge({ pieces: [T('a', '$38 $28.50', ['$38'])], products: [byName('Power Shower Set')], pct: 25 }), []);
});

test('no crossed-out text found → the higher price of a pair is the old price', () => {
  const sh = [byName('Hair Thickening Shampoo')];
  assert.deepEqual(P.judge({ pieces: [T('a', '$25'), T('b', '$19')], products: sh, pct: 25, struckKnown: false }), []);
  const [i] = P.judge({ pieces: [T('a', '$29'), T('b', '$19')], products: sh, pct: 25, struckKnown: false });
  assert.deepEqual([i.found, i.fix], ['$29', '$25']);
});

test('savings and a wrong % (when the brief names the sale’s %)', () => {
  const fc = [byName('Face Cream')];
  assert.deepEqual(P.judge({ pieces: [T('a', 'Save $17'), T('b', 'Save $17.25')], products: fc, pct: 25 }), []);
  const [s] = P.judge({ pieces: [T('a', 'Save $20')], products: fc, pct: 25 });
  assert.deepEqual([s.found, s.fix], ['$20', '$17']);
  const [pc] = P.judge({ pieces: [T('a', '30% OFF')], products: fc, pct: 25, pctFromBrief: true });
  assert.deepEqual([pc.found, pc.fix, pc.note], ['30% OFF', '25% OFF', 'this sale is 25% off']);
  assert.deepEqual(P.judge({ pieces: [T('a', '30% OFF')], products: fc, pct: 25, pctFromBrief: false }), []);
});

test('a frame about several products: a price passes when it is any of theirs; unknown product → nothing judged', () => {
  const two = [byName('Face Cream'), byName('Neck Cream')];
  assert.deepEqual(P.judge({ pieces: [T('a', 'Face Cream $69 $52'), T('b', 'Neck Cream $59 $44')], products: two, pct: 25, struckKnown: false }).length, 0);
  assert.deepEqual(P.judge({ pieces: [T('a', '$70')], products: [], pct: 25 }), []);
});

test('design: frames of a New Year ticket → notes on the exact layer (Face Cream Hero brief, V2 strike-through)', () => {
  const item = { name: 'Face Cream | New Year 2027 | Meta | Hero', product: 'Face Cream', brief: { supporting_text: 'V1\nOffer: 25% OFF\n\nV2\nPrice: $69 → $52', request_update: '25% off sitewide · code NEWYEAR25' } };
  const frames = [
    { id: 'f1', size: '1x1', texts: [T('1:1', 'NEW YEAR’S SALE'), T('1:2', '25% OFF')] },
    { id: 'f2', size: '1x1', texts: [T('2:1', '$69', ['$69']), T('2:2', '$52'), T('2:3', 'USE CODE NEWYEAR25')] },
    { id: 'f3', size: '9x16', texts: [T('3:1', '$69', ['$69']), T('3:2', '$54')] },
    { id: 'f4', size: '9x16', texts: [T('4:1', '20% OFF')] },
  ];
  const r = P.forDesign({ frames, item, list: LIST });
  assert.equal(r.pct, 25);
  assert.equal(r.pct_from, 'brief');
  assert.deepEqual(r.products, ['Face Cream']);
  assert.deepEqual(r.issues.map(i => [i.frame_node_id, i.node_id, i.found, i.fix]), [['f3', '3:2', '$54', '$52'], ['f4', '4:1', '20% OFF', '25% OFF']]);
});

test('design: a frame with only the full price (no sale price, no % off) → please check; with a % badge it’s fine', () => {
  const item = { name: 'Anti-Gray Serum | New Year 2027 | Meta | Extra', product: 'Anti Gray Serum', brief: { supporting_text: 'Price: $49 → $37', request_update: '25% off sitewide · code NEWYEAR25' } };
  const r = P.forDesign({ frames: [{ id: 'f1', texts: [T('1:1', 'BREAKING NEWS'), T('1:2', '$49')] }, { id: 'f2', texts: [T('2:1', '$49'), T('2:2', '25% OFF')] }], item, list: LIST });
  assert.deepEqual(r.issues.map(i => [i.frame_node_id, i.found, i.fix, i.severity, i.note]), [['f1', '$49', null, 'check', 'only the full price is shown — at 25% off it’s $36.75 ($37)']]);
});

test('video: what’s on screen together is one group; the read’s "struck" marks the old price', () => {
  const item = { name: 'Face Cream | New Year 2027 | Meta | Video', product: 'Face Cream', brief: { request_update: '25% off sitewide · code NEWYEAR25' } };
  const onScreen = [
    { start: 0, end: 2, text: 'Content warning' },
    { start: 10, end: 12, text: '$52', struck: '$52' },
    { start: 10.1, end: 12, text: '$69' },
    { start: 20, end: 22, text: '$69 $51.75', struck: '$69' },
  ];
  const r = P.forVideo({ onScreen, voiceover: [{ start: 15, end: 17, text: 'Now just $55' }], item, list: LIST, struckKnown: true });
  assert.deepEqual(r.issues.map(i => [i.start, i.found, i.fix]), [[10, '$52', '$69'], [15, '$55', '$52']]);
  assert.match(r.issues[1].note, /^voiceover:/);
  assert.equal(P.timeGroups(onScreen).length, 3);
});

test('prices seen: crossed-out ones marked, savings named', () => {
  assert.deepEqual(P.pricesSeen([T('a', '$69', ['$69']), T('b', '$52 · Save $17'), T('c', '$52')]), ['~$69~', '$52', 'save $17']);
});

test('AI notes on an amount the price check judged are dropped — one note per wrong price', () => {
  const ai = [{ found: '$59 → $44', fix: '$29 → $22', type: 'size_mismatch' }, { found: 'NEW YEARS', fix: 'NEW YEAR’S', type: 'spelling' }];
  assert.deepEqual(P.dropAiPriceNotes(ai, [{ found: '$59' }, { found: '$44' }]).map(i => i.type), ['spelling']);
  assert.equal(P.dropAiPriceNotes(ai, []).length, 2);
});

test('Figma: crossed-out text from the style, per-character overrides, or a line drawn across', () => {
  assert.deepEqual(P.struckRuns({ characters: '$69', style: { textDecoration: 'STRIKETHROUGH' } }), ['$69']);
  assert.deepEqual(P.struckRuns({ characters: '$69 $52', style: {}, characterStyleOverrides: [1, 1, 1, 0, 0, 0, 0], styleOverrideTable: { 1: { textDecoration: 'STRIKETHROUGH' } } }), ['$69']);
  assert.deepEqual(P.struckRuns({ characters: '$69 $52', style: { textDecoration: 'STRIKETHROUGH' }, characterStyleOverrides: [0, 0, 0, 0, 2, 2, 2], styleOverrideTable: { 2: { textDecoration: 'NONE' } } }), ['$69']);
  assert.deepEqual(P.struckRuns({ characters: '$52', style: {} }), []);
  const texts = [{ id: 't1', text: '$69', box: { x: 100, y: 100, width: 60, height: 40 } }, { id: 't2', text: '$52', box: { x: 200, y: 100, width: 60, height: 40 } }];
  const drawn = P.drawnStrikes(texts, [{ type: 'LINE', box: { x: 95, y: 118, width: 70, height: 2 } }, { type: 'RECTANGLE', box: { x: 0, y: 300, width: 1080, height: 120 } }]);
  assert.deepEqual([...drawn.entries()], [['t1', ['$69']]]);
});

test('the Monday ping: tags, one line per wrong price, the sheet’s rule; same prices → same key', () => {
  const issues = [{ found: '$59', fix: '$29', note: 'the full (struck-through) price doesn’t match the price sheet', rule: 'Gravité Deodorant: $29 · 25% off = $21.75 ($22)', where: '9x16' }, { found: '$44', fix: '$22', note: 'doesn’t match 25% off the price sheet', rule: 'Gravité Deodorant: $29 · 25% off = $21.75 ($22)', where: '9x16' }];
  const text = pingText({ people: [{ id: '1', name: 'Dan Lowenstein' }, { id: '40905843', name: 'Aviad Eilam' }], issues, where: 'Figma' });
  assert.equal(text, [
    '🧑‍✈️ Captain Caption: @Dan Lowenstein @Aviad Eilam — prices to fix on this ticket (checked against the price sheet):',
    '• 9x16: "$59" → "$29" — the full (struck-through) price doesn’t match the price sheet',
    '• 9x16: "$44" → "$22" — doesn’t match 25% off the price sheet',
    'Price sheet: Gravité Deodorant: $29 · 25% off = $21.75 ($22)',
    'The notes are on the Figma file.',
  ].join('\n'));
  assert.equal(pingKey(issues), pingKey([...issues].reverse()));
  assert.equal(priceComment(issues[1]), '🧑‍✈️ Captain Caption: price "$44" → "$22" — doesn’t match 25% off the price sheet · price sheet: Gravité Deodorant: $29 · 25% off = $21.75 ($22)');
});
