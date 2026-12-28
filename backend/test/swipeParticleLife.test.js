// SWIPE 🃏 — Particle Life (Tomer, 28 Dec 2026: "yes build it into swipe"). Lifestyle photos are made in the studio's own
// Higgsfield style (Soul 2.0 + a style trained on our hand-made ads) with no product in them; problem and product
// photos use the usual engine. Real draftJob() / photoFor() with a stand-in database, Claude and Higgsfield.
//   cd backend && node --test test/swipeParticleLife.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const STYLE = '61fe879a-25d2-5e5a-9e05-5b975180c5d9';
const stub = (rel, exports) => { const p = require.resolve(rel); require.cache[p] = { id: p, filename: p, loaded: true, exports }; };

// ── stand-ins ────────────────────────────────────────────────────────────────
let cfg = {};
const baseCfg = () => ({ caps: { higgsfield_per_run: 40, rehearsal_higgsfield_per_run: 20 }, engine: null, particle_life: { on: true, name: 'Particle Life', style_id: STYLE } });
stub('../src/lib/swipe/config', { getConfig: async () => cfg });
stub('../src/lib/swipe/engines', { DEFAULT_CHOICE: { model: 'nano_banana_pro' }, resolveChoice: async () => ({ model: 'nano_banana_pro', params: { resolution: '2k' }, engine: { name: 'Nano Banana Pro', credits: 2, info: { max_refs: 14 } } }) });
stub('../src/lib/swipe/products', { look: async () => ({ refs: [{ base64: 'SHEET', mimeType: 'image/jpeg' }], labels: ['Particle Face Cream'], elements: [] }), toJpeg: async (b) => b, matchProduct: () => null });
stub('../src/lib/swipe/tickets', { referenceImages: async () => [] });
stub('../src/lib/swipe/house', { houseStyle: async () => null });
const calls = [];
let failStyled = null;
const PNG = Buffer.from('89504e470d0a1a0a0000000d494844520000043800000780', 'hex');   // 1080 × 1920
stub('../src/lib/swipe/render', { generate: async (prompt, refs, pick) => {
  calls.push({ prompt, refs, pick });
  if (failStyled && pick.model === 'soul_2') throw Object.assign(new Error(failStyled), { status: 422 });
  return { buffer: PNG, mimeType: 'image/png' };
} });
const BRIEF = { eyebrow: 'Particle Face Cream', cta: 'Shop Now', cta_from_brief: false, trust: '', offer: '', look: 'warm home', notes: [], versions: [
  { v: 1, hl: 'She Noticed First', sub: '', sub_from_brief: false, layout: 'side', alt_layout: 'top', shot: 'lifestyle', photo: 'A couple on a sofa', use_reference: false, why: 'x' },
  { v: 2, hl: 'Loose Skin, Not Fat', sub: '', sub_from_brief: false, layout: 'top', alt_layout: 'side', shot: 'problem', photo: 'A man lifting his t-shirt', use_reference: false, why: 'x' },
  { v: 3, hl: 'One Bottle', sub: '', sub_from_brief: false, layout: 'panel', alt_layout: 'side', shot: 'product', photo: 'The jar on a shelf', use_reference: false, why: 'x' },
] };
const LOCATE = { subject: { x: 400, y: 200, w: 300, h: 600 }, product: [], faces: [], words_in_photo: false, words_seen: '' };
stub(path.join(__dirname, '../src/lib/anthropic.js'), { getAnthropic: () => ({ beta: { messages: { stream: (req) => ({ finalMessage: async () => ({
  stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(req.output_config.format.schema.properties.versions ? BRIEF : LOCATE) }] }) }) } } }) });

// a small database: one run, its drafts (cards patched in place), the photos saved
const db = require('../src/db');
let concepts = [];
const run = { id: 9, mode: 'rehearsal', status: 'QUEUED', target: {}, result: null, ticket: { name: 'Face Cream | Meta | Test', lane: 'Particle', products: ['Face Cream'], supporting: '' } };
db.query = async (sql, params = []) => {
  const s = String(sql);
  if (/SELECT \* FROM swipe_runs WHERE id/.test(s) || /SELECT mode, ticket, result FROM swipe_runs/.test(s)) return { rows: [run] };
  if (/COUNT\(\*\)::int AS n FROM swipe_images/.test(s)) return { rows: [{ n: 0 }] };
  if (/INSERT INTO swipe_concepts/.test(s)) { concepts.push({ id: 100 + concepts.length, run_id: run.id, position: params[1], card: JSON.parse(params[4]) }); return { rows: [] }; }
  if (/SELECT id, card FROM swipe_concepts WHERE run_id/.test(s)) return { rows: concepts.map(c => ({ id: c.id, card: c.card })) };
  if (/SELECT \* FROM swipe_concepts WHERE id = \$1 AND run_id/.test(s)) return { rows: concepts.filter(c => c.id === Number(params[0])) };
  if (/UPDATE swipe_concepts SET card = card \|\| \$2::jsonb WHERE id = \$1/.test(s)) { const c = concepts.find(x => x.id === Number(params[0])); if (c) Object.assign(c.card, JSON.parse(params[1])); return { rows: [] }; }
  if (/INSERT INTO swipe_images/.test(s)) return { rows: [{ id: 500 + calls.length }] };
  return { rows: [], rowCount: 0 };
};

const D = require('../src/lib/swipe/drafts');
const reset = () => { cfg = baseCfg(); concepts = []; calls.length = 0; failStyled = null; };

test('a new drafts run: lifestyle photos in Particle Life with no product, problem and product photos on the usual engine', async () => {
  reset();
  await D.draftJob({ run_id: 9 });
  assert.deepEqual(concepts.map(c => [c.card.shot, c.card.particle_life]), [['lifestyle', true], ['problem', false], ['product', false]]);
  const life = calls.find(c => c.pick.model === 'soul_2');
  assert.ok(life, 'the lifestyle photo went to Soul 2.0');
  assert.deepEqual(life.pick.params, { style_id: STYLE, quality: '2k' });
  assert.deepEqual(life.refs, []);                                   // a trained style takes no reference pictures
  assert.match(life.prompt, /No product, bottle, jar/);
  assert.doesNotMatch(life.prompt, /product sheet/);
  const problem = calls.find(c => /loose skin|t-shirt/i.test(c.prompt));
  assert.equal(problem.pick.model, 'nano_banana_pro');
  assert.equal(problem.refs[0].base64, 'SHEET');                     // the usual engine keeps the product sheet
  assert.match(problem.prompt, /plainly and honestly/);              // the style flatters — problem shots must show the flaw
  const c0 = concepts[0].card.photo_img;
  assert.equal(c0.particle_life, true);
  assert.equal(c0.credits, 0.12);
  assert.equal(concepts[1].card.photo_img.particle_life, false);
});

test('the switch on a draft: on → Particle Life, off → back to the usual engine', async () => {
  reset();
  await D.draftJob({ run_id: 9 });
  calls.length = 0;
  await D.photoFor(9, concepts[1].id, { life: true });               // the problem draft, switched on by a person
  assert.equal(calls[0].pick.model, 'soul_2');
  assert.equal(concepts[1].card.particle_life, true);
  assert.equal(concepts[1].card.photo_img.particle_life, true);
  calls.length = 0;
  await D.photoFor(9, concepts[0].id, { life: false });              // the lifestyle draft, switched off
  assert.equal(calls[0].pick.model, 'nano_banana_pro');
  assert.equal(concepts[0].card.particle_life, false);
  assert.equal(concepts[0].card.photo_img.particle_life, false);
});

test('if Higgsfield refuses the style, the usual engine makes the photo and the draft says so', async () => {
  reset();
  await D.draftJob({ run_id: 9 });
  calls.length = 0; failStyled = 'style not found';
  const r = await D.photoFor(9, concepts[0].id, {});
  assert.deepEqual(calls.map(c => c.pick.model), ['soul_2', 'nano_banana_pro']);
  assert.equal(r.particle_life, false);
  assert.match(concepts[0].card.photo_img.life_note, /Particle Life didn’t work \(style not found\)/);
  assert.equal(concepts[0].card.photo_status, 'done');
});

test('switched off in the Backpanel: no draft asks for it, and a draft that still does gets the usual engine', async () => {
  reset(); cfg.particle_life.on = false;
  await D.draftJob({ run_id: 9 });
  assert.ok(concepts.every(c => c.card.particle_life === false));
  assert.ok(calls.every(c => c.pick.model !== 'soul_2'));
  calls.length = 0;
  await D.photoFor(9, concepts[0].id, { life: true });
  assert.equal(calls[0].pick.model, 'nano_banana_pro');
  assert.match(concepts[0].card.photo_img.life_note, /switched off/);
});

test('lifeStyle and the Backpanel setting: only a real style id counts', () => {
  assert.equal(D.lifeStyle({ particle_life: { on: true, style_id: STYLE } }).model, 'soul_2');
  assert.equal(D.lifeStyle({ particle_life: { on: false, style_id: STYLE } }), null);
  assert.equal(D.lifeStyle({ particle_life: { on: true, style_id: 'nope' } }), null);
  assert.equal(D.lifeStyle({}), null);
  assert.equal(D.lifeStyle({ particle_life: { on: true, style_id: STYLE } }, { lane: 'Blurr' }), null);   // trained on Particle’s ads only
  assert.equal(D.lifeStyle({ particle_life: { on: true, style_id: STYLE } }, { lane: 'Particle' }).model, 'soul_2');
  const { cleanPatch } = realConfig();
  assert.deepEqual(cleanPatch({ particle_life: { on: true, style_id: STYLE } }).particle_life, { on: true, name: 'Particle Life', style_id: STYLE });
  assert.equal(cleanPatch({ particle_life: { on: false } }).particle_life.on, false);
  assert.throws(() => cleanPatch({ particle_life: { style_id: 'abc' } }), /isn’t a Higgsfield style id/);
});

test('another brand’s ticket never gets Particle Life — not on a new run, not from the switch', async () => {
  reset(); run.ticket.lane = 'Blurr';
  try {
    await D.draftJob({ run_id: 9 });
    assert.ok(concepts.every(c => c.card.particle_life === false));
    assert.ok(calls.every(c => c.pick.model !== 'soul_2'));
    calls.length = 0;
    await D.photoFor(9, concepts[0].id, { life: true });
    assert.equal(calls[0].pick.model, 'nano_banana_pro');
    assert.match(concepts[0].card.photo_img.life_note, /only for Particle tickets/);
  } finally { run.ticket.lane = 'Particle'; }
});

test('shapeBrief keeps each version’s shot; an unknown one counts as a product shot (never Particle Life)', () => {
  const b = D.shapeBrief({ versions: [{ shot: 'lifestyle' }, { shot: 'selfie?' }] }, { lane: 'Particle', versions: 2 }, []);
  assert.deepEqual(b.versions.map(v => v.shot), ['lifestyle', 'product']);
});

// the real config module (the stub above stands in for getConfig only)
function realConfig() {
  const p = require.resolve('../src/lib/swipe/config');
  const saved = require.cache[p];
  delete require.cache[p];
  try { return require('../src/lib/swipe/config'); } finally { require.cache[p] = saved; }
}
