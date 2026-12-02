// Shoot Mode (Tomer, 1 Dec 2026): a script broken into shots with a storyboard frame per shot.
//   cd backend && node --test test/shoot.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../src/lib/shoot');

const SCENES = [
  { id: 's1', location: 'HOOK', what_we_see: 'Extreme close-up of tired eyes.', what_we_hear: 'VO: Look in the mirror. That’s not tired.' },
  { id: 's2', location: 'PRODUCT', what_we_see: 'Hand pumps the bottle.', what_we_hear: 'VO: One cream.' },
];

test('Claude’s breakdown is checked: unknown scenes dropped, bad values fixed, every shot gets an id and a real set-up', () => {
  const out = S.tidy({
    product: 'Particle Face Cream', cast: [{ name: 'Mark', description: '45, grey stubble, navy tee' }],
    setups: [{ id: 'A', location: 'Bathroom', description: 'mirror, window light', minutes: 40 }, { id: 'B', location: 'Tabletop', description: 'macro', minutes: 999 }],
    shots: [
      { scene_id: 's1', code: '1A', size: 'ECU', angle: 'eye level', move: 'push in', lens: '100mm macro', action: 'Tired eyes', audio: 'Look in the mirror.', super: '', duration: 3, cast: ['Mark'], props: [], wardrobe: 'navy tee', setup: 'A', product: false, frame_prompt: 'Macro of tired eyes', notes: '' },
      { scene_id: 'nope', code: '9Z', size: 'CU' },
      { scene_id: 's2', code: '2A', size: 'HUGE', angle: 'sideways', move: 'fly', duration: 900, setup: 'Q', product: true, frame_prompt: '' , action: 'Pump the bottle' },
    ],
  }, SCENES);
  assert.equal(out.shots.length, 2);
  assert.ok(out.shots.every(s => s.id && s.frame === null));
  const two = out.shots[1];
  assert.deepEqual([two.size, two.angle, two.move, two.duration, two.setup], ['MS', 'eye level', 'static', 60, 'A']);
  assert.equal(two.frame_prompt, 'Pump the bottle', 'no frame prompt → the action');
  assert.equal(out.setups[1].minutes, 240, 'minutes are capped');
});

test('the frame prompt: style first, the shot’s camera, the people’s fixed look, product in or out, never text', () => {
  const shot = { code: '1A', size: 'ECU', angle: 'eye level', lens: '100mm macro', frame_prompt: 'Macro of tired eyes', cast: ['mark'], product: false };
  const p = S.framePrompt(shot, { style: 'sketch', cast: [{ name: 'Mark', description: '45, grey stubble' }] });
  assert.match(p, /^Storyboard panel: hand-drawn pencil/);
  assert.match(p, /Shot 1A: extreme close-up, eye level, 100mm macro lens\./);
  assert.match(p, /Mark: 45, grey stubble/);
  assert.match(p, /The product is not in this frame\./);
  assert.match(p, /No text, captions, labels/);
  assert.match(S.framePrompt({ ...shot, product: true }, { style: 'photo' }), /^Photoreal cinematic still[\s\S]*draw it exactly like the product reference/);
  assert.match(S.framePrompt(shot, { override: 'His face in the bathroom mirror' }), /His face in the bathroom mirror/);
});

test('edits from the board keep a frame that landed while the person was editing', () => {
  const current = { style: 'sketch', shots: [{ id: 'a', code: '1A', frame: { url: 'new.jpg', at: '2026-12-01T18:05:00Z' } }, { id: 'b', code: '1B', frame: null }] };
  const incoming = { style: 'photo', shots: [{ id: 'b', code: '1B', action: 'edited' }, { id: 'a', code: '1A', action: 'moved', frame: { url: 'old.jpg', at: '2026-12-01T18:00:00Z' } }] };
  const out = S.mergeEdits(current, incoming);
  assert.equal(out.style, 'photo');
  assert.deepEqual(out.shots.map(s => [s.id, s.order]), [['b', 0], ['a', 1]], 'the person’s order');
  assert.equal(out.shots[1].frame.url, 'new.jpg', 'the newer frame wins');
  assert.equal(out.shots[0].action, 'edited');
});

test('the script hash moves when the words move, not when nothing changed; VO seconds from the words', () => {
  const h = S.scriptHash(SCENES);
  assert.equal(S.scriptHash(JSON.parse(JSON.stringify(SCENES))), h);
  assert.notEqual(S.scriptHash([{ ...SCENES[0], what_we_hear: 'VO: changed' }, SCENES[1]]), h);
  assert.equal(S.voSeconds({ what_we_hear: 'one two three four five six seven eight nine ten' }), 4);
  assert.equal(S.voSeconds({ what_we_hear: '' }), 2);
});

// ── references + scene frames (2 Dec 2026) ──
test('saved references: cleaned, capped, and picked per shot', () => {
  const S = require('../src/lib/shoot');
  const refs = S.cleanRefs({
    product: [{ id: 'p1', url: 'https://x/p1' }, { id: 'p2', url: 'https://x/p2' }, { id: 'p3', url: 'https://x/p3' }, { id: 'p4', url: 'https://x/p4' }],
    people: [{ id: 'a', url: 'https://x/a', name: 'Dan' }, { id: 'b', url: 'https://x/b', name: 'Maya' }, { id: 'c', url: 'https://x/c', name: '' }, { id: 'bad' }],
    look: [{ id: 'l1', url: 'https://x/l1' }],
    junk: [1],
  });
  assert.equal(refs.product.length, 3, 'product capped at 3');
  assert.equal(refs.people.length, 3, 'a ref without a url is dropped');
  assert.deepEqual(Object.keys(refs).sort(), ['look', 'people', 'product']);
  const dan = S.refsForShot({ cast: ['DAN'], product: false }, refs);
  assert.deepEqual(dan.people.map(p => p.id), ['a'], 'the named person in the shot');
  assert.equal(dan.product.length, 0, 'no product refs when the product is out of frame');
  assert.equal(dan.look.length, 1, 'the look goes to every shot');
  const stranger = S.refsForShot({ cast: ['The waiter'], product: true }, refs);
  assert.deepEqual(stranger.people.map(p => p.id), ['c'], 'nobody named → the unnamed photos');
  assert.equal(stranger.product.length, 2);
  assert.deepEqual(S.refsForShot({ cast: [] }, refs).people, [], 'an empty shot gets no people');
});

test('a scene without a frame borrows its drawn shots, in order', () => {
  const S = require('../src/lib/shoot');
  const frames = S.sceneFrames({ shots: [
    { id: 'x3', scene_id: 's1', order: 2, code: '1C', frame: { url: 'u-1c' } },
    { id: 'x2', scene_id: 's1', order: 1, code: '1B', frame: { url: 'u-1b' } },
    { id: 'x1', scene_id: 's1', order: 0, code: '1A', frame: { drawing: true } },
    { id: 'y1', scene_id: 's2', order: 3, code: '2A', frame: { url: 'u-2a' } },
    { id: 'z1', scene_id: 's3', order: 4, code: '3A' },
  ] });
  const b = { url: 'u-1b', shot_id: 'x2', code: '1B' };
  const c = { url: 'u-1c', shot_id: 'x3', code: '1C' };
  const a2 = { url: 'u-2a', shot_id: 'y1', code: '2A' };
  assert.deepEqual(frames, { s1: { ...b, frames: [b, c] }, s2: { ...a2, frames: [a2] } });
  assert.deepEqual(S.sceneFrames(null), {});
});

test('after "Delete all images", a board opened earlier can’t bring the frames back', () => {
  const S = require('../src/lib/shoot');
  const cleared = '2026-12-02T12:00:00.000Z';
  const current = { frames_cleared_at: cleared, shots: [{ id: 'a' }, { id: 'b', frame: { url: 'new-b', at: '2026-12-02T12:05:00.000Z' } }, { id: 'c' }] };
  const stale = { shots: [
    { id: 'a', action: 'edited', frame: { url: 'old-a', at: '2026-12-02T11:00:00.000Z' } },   // deleted → stays deleted, the edit is kept
    { id: 'b', frame: { url: 'old-b', at: '2026-12-02T11:00:00.000Z' } },                       // redrawn since → the new one
    { id: 'c', frame: { url: 'fresh-c', at: '2026-12-02T12:10:00.000Z' } },                     // drawn after the delete → kept
  ] };
  const out = S.mergeEdits(current, stale);
  assert.equal(out.shots[0].frame, null);
  assert.equal(out.shots[0].action, 'edited');
  assert.equal(out.shots[1].frame.url, 'new-b');
  assert.equal(out.shots[2].frame.url, 'fresh-c');
  // nothing deleted → unchanged behaviour
  assert.equal(S.mergeEdits({ shots: [{ id: 'a' }] }, { shots: [{ id: 'a', frame: { url: 'x', at: '2026-01-01' } }] }).shots[0].frame.url, 'x');
});
