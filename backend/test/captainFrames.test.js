// Captain Caption's second look at stills: words run together, captions over the product, product names (31 Dec 2026).
//   cd backend && node --test test/captainFrames.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../src/lib/captain/frames');
const { commentText, normIssues } = require('../src/lib/captain/video');
const { tidy } = require('../src/lib/captain/briefed');

const f = (t, drawn, gaps = [], covers = 'no', product = null) => ({ t, drawn, gaps: gaps.map(g => (Array.isArray(g) ? g : [g, 'none'])), covers, product });
const NAMES = ['Face Cream', 'Skin Vitamin Gummies', 'Gravité Cologne', 'Hair Thickening Shampoo', 'NeoRoot', 'Hand Cream'];

test('a caption style that eats the space: one note at the clearest place, the others listed', () => {
  const out = F.framesIssues([f(2.75, 'Morelines on', ['More|lines']), f(3.75, 'myforehead,', ['my|forehead,']), f(4.25, 'my forehead,', ['my|forehead,']), f(5.25, 'moresagging,', ['more|sagging,']), f(5.75, 'moresagging,', ['more|sagging,']),
    f(19.25, 'lesscollagen.', ['less|collagen.']), f(19.75, 'lesscollagen.', ['less|collagen.']), f(25.25, 'youcollagen,', ['you|collagen,']), f(25.75, 'youcollagen,', ['you|collagen,']),
    f(36.25, 'Twogummiesa', ['Two|gummies', 'gummies|a']), f(36.75, 'Twogummiesa', ['Two|gummies']), f(40.25, 'feelbetter,', ['feel|better,'])]);
  assert.equal(out.length, 1);
  const [i] = out;
  assert.deepEqual([i.start, i.found, i.fix, i.type, i.severity], [3.75, 'myforehead,', 'my forehead,', 'spacing', 'must_fix']);
  assert.match(i.note, /^Also "moresagging," \(0:05\), "lesscollagen\." \(0:19\), "youcollagen," \(0:25\), "Twogummies" \(0:36\) and 3 more\./);
  const text = commentText(normIssues([i], 24, 50)[0]);
  assert.match(text, /missing space between words: "myforehead," → "my forehead,"\. Also /);
  assert.match(text, /widen the word spacing/);                       // the whole note, not shortened
});

test('one slip is one “please check”; a narrow space alone is nothing; broken answers don’t break the check', () => {
  const one = F.framesIssues([f(8, 'lookyounger', ['look|younger']), f(12, 'in three to', [['three|to', 'tight']])]);
  assert.deepEqual(one.map(i => [i.found, i.fix, i.severity]), [['lookyounger', 'look younger', 'check']]);
  assert.match(commentText(normIssues(one, 24, 50)[0]), /"lookyounger" → "look younger" \(please check\)$/);
  assert.deepEqual(F.framesIssues([null, {}, { t: 'x' }, { t: 1, gaps: 'none' }, { t: 2, gaps: [['only', 'none'], 'none', null] }]), []);
  assert.deepEqual(F.framesIssues(undefined), []);
});

test('a caption over the label is a note; touching the edge is not', () => {
  assert.deepEqual(F.framesIssues([f(7.75, 'your natural', [], 'edge', 'bottom edge')]), []);
  const out = F.framesIssues([f(8, 'quick', [], 'label', 'name'), f(25.25, 'you collagen,', [], 'label', 'the bottle label'), f(25.75, 'plus vitamin C', [], 'label', 'the bottle label')]);
  assert.equal(out.length, 1);
  assert.deepEqual([out[0].start, out[0].type, out[0].severity], [25.25, 'covers_product', 'must_fix']);
  assert.match(commentText(normIssues(out, 24, 50)[0]), /the caption covers the product \("you collagen,"\) — move it so the label stays visible\. Also at 0:08$/);
  assert.equal(F.framesIssues([f(8, 'quick', [], 'label', 'name')])[0].severity, 'check');   // half a second: a person looks
});

test('a product’s name with mixed capitals, also across two captions', () => {
  const on = [{ start: 21.8, end: 23.3, text: 'not another appointment.' }, { start: 23.3, end: 24.3, text: 'Particle Skin\nvitamin' }, { start: 24.3, end: 25.1, text: 'gummies give you collagen,' }, { start: 60, end: 61, text: 'Particle Skin vitamin gummies' }];
  const out = F.nameIssues(on, NAMES);
  assert.equal(out.length, 1);                                        // said once per product
  assert.deepEqual([out[0].start, out[0].found, out[0].fix, out[0].severity], [23.3, 'Particle Skin vitamin gummies', 'Particle Skin Vitamin Gummies', 'must_fix']);
  assert.equal(F.nameIssues([{ start: 1, end: 2, text: 'Particle Gravité cologne' }], NAMES)[0].severity, 'check');
});

test('names that are fine stay quiet: right, all small, all capitals, a sentence start, two sentences, far apart', () => {
  for (const text of ['Particle Skin Vitamin Gummies', 'my face cream works', 'PARTICLE FACE CREAM', 'Face cream is easy', 'It saved my Face. Cream helps', 'Hair thickening']) assert.deepEqual(F.nameIssues([{ start: 0, end: 1, text }], NAMES), [], text);
  assert.deepEqual(F.nameIssues([{ start: 0, end: 1, text: 'Particle Hand' }, { start: 9, end: 10, text: 'cream' }], NAMES), []);
  assert.deepEqual(F.nameIssues(null, null), []);
});

test('the AI’s own note about the same slip isn’t said twice; other notes stay', () => {
  const code = [{ type: 'spacing', start: 3.7, found: 'myforehead,', fix: 'my forehead,' }, { type: 'brand_name', start: 23.3, fix: 'Particle Skin Vitamin Gummies' }];
  const ai = [{ type: 'spelling', start: 5, found: 'moresagging', fix: 'more sagging' }, { type: 'brand_name', start: 23.5, found: 'Skin vitamin', fix: 'Skin Vitamin' }, { type: 'spelling', start: 9, found: 'recieve', fix: 'receive' }, { type: 'brand_name', start: 40, found: 'Skin vitamin', fix: 'Skin Vitamin' }];
  assert.deepEqual(F.withoutRepeats(ai, code).map(i => i.start), [9, 40]);
  assert.equal(F.withoutRepeats(ai, []).length, 4);
});

test('the brief tidy keeps a must-fix name and says the brief has it too', () => {
  const [i] = tidy(F.nameIssues([{ start: 1, end: 2, text: 'Particle Skin vitamin gummies' }], NAMES), { brief: { script: 'Particle Skin vitamin gummies give you collagen' } });
  assert.match(i.note, /the brief has it too/);
});

test('how often a still is taken: two a second, wider apart for a long video', () => {
  assert.equal(F.sampleRate(30), 2); assert.equal(F.sampleRate(60), 2); assert.equal(F.sampleRate(240), 0.5); assert.equal(F.sampleRate(null), 1);
  assert.match(F.buildFramesPrompt('Clearstep'), /ad for Clearstep/); assert.doesNotMatch(F.buildFramesPrompt('X'), /\{\{/);
});
