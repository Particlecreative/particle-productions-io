// Who counts as a designer / editor (Tomer, 14 Dec 2026: Omer Barak and Aviad Eilam are not designers).
//   cd backend && node --test test/studioTeam.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { roleFor, isCreative } = require('../src/lib/studio/team');

test('only the creative team gets a designer / editor role', () => {
  const team = new Set(['69272319', '75466464']);                       // a designer and an editor with the Creative role
  assert.equal(roleFor('69272319', { design: 74 }, {}, team), 'design');
  assert.equal(roleFor('75466464', { video: 56 }, {}, team), 'video');
  assert.equal(roleFor('69149907', { design: 4 }, {}, team), 'other');  // an Admin on four Ulta tickets
  assert.equal(roleFor('60980766', { video: 5, design: 1 }, {}, team), 'other');
  assert.equal(isCreative(roleFor('69149907', { design: 4 }, {}, team)), false);
});

test('the team setting wins; no team known → the board guess as before', () => {
  const team = new Set(['1']);
  assert.equal(roleFor('119970319', { video: 23 }, { role: 'video' }, team), 'video');   // an editor without a CP account yet
  assert.equal(roleFor('1', { design: 9 }, { role: 'other' }, team), 'other');
  assert.equal(roleFor('9', { video: 3, design: 1 }, {}, new Set()), 'video');
  assert.equal(roleFor('9', { design: 2 }), 'design');
});
