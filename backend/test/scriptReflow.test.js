// 30 Nov 2026 — script import joins the lines a PDF wrapped by the page width ("a deep red" / "silk gown") instead of
// putting <br> between every document line; speakers, labels, lists and short lines keep their own line.
//   cd backend && node --test test/scriptReflow.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { joinLines } = require('../src/lib/scriptReflow');

test('Wrapped prose becomes one paragraph; "WE SEE:" is dropped; hyphenated words are rejoined', () => {
  const out = joinLines([
    'WE SEE:  Night on the water. Boats crowd the torchlit water',
    'gate. Guests pour onto the landing in masks and evening',
    'wear. A woman (early 30s) in a deep red',
    'silk gown, a well-',
    'known face.',
  ]);
  assert.equal(out, 'Night on the water. Boats crowd the torchlit water gate. Guests pour onto the landing in masks and evening wear. A woman (early 30s) in a deep red silk gown, a well-known face.');
});

test('Speakers, labels, bullets, stage directions and short list lines keep their breaks; text is escaped', () => {
  assert.equal(joinLines(['WOMAN 1: "Forty-five."', 'MAN 1: "Forty-two, tops."']), 'WOMAN 1: "Forty-five."<br>MAN 1: "Forty-two, tops."');
  assert.equal(joinLines(['Shot list:', 'Close up on bottle', 'Hand reaches in', 'Logo']), 'Shot list:<br>Close up on bottle<br>Hand reaches in<br>Logo');
  assert.equal(joinLines(['The bottle on the counter, morning light across the marble.', 'SUPER: <New> formula & more']), 'The bottle on the counter, morning light across the marble.<br>SUPER: &lt;New&gt; formula &amp; more');
  assert.equal(joinLines(['- one', '- two']), '- one<br>- two');
  assert.equal(joinLines(['He turns to her, smiling at the whole', '(beat)', 'room.']), 'He turns to her, smiling at the whole<br>(beat) room.');
  assert.equal(joinLines([]), '');
  assert.equal(joinLines(['WE HEAR:']), '');
});
