// PDF pictures → scene frames (2 Dec 2026).   cd backend && node --test test/pdfPictures.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../src/lib/scriptCreate/pdfPictures');

test('page numbers come from pdfimages’ file names', () => {
  assert.equal(P.pageOf('img-003-012.png'), 3);
  assert.equal(P.pageOf('img-1012-000.png'), 1012);
  assert.equal(P.pageOf('img-x.png'), null);
});

test('a picture goes to the scene on its page; shared in order; else the last scene before it', () => {
  // scenes start on pages 1, 2, 2, 4
  const where = P.placePictures([1, 2, 2, 4], [{ page: 1 }, { page: 2 }, { page: 2 }, { page: 2 }, { page: 3 }, { page: 5 }]);
  assert.deepEqual(where, [0, 1, 2, 2, 2, 3]);
  assert.deepEqual(P.placePictures([null, null], [{ page: 4 }]), [0], 'no page info → the first scene');
  assert.deepEqual(P.placePictures([], [{ page: 1 }]), [-1]);
});

test('PNG size from the header', () => {
  const b = Buffer.alloc(24); b.write('\x89PNG', 0, 'latin1'); b.writeUInt32BE(1200, 16); b.writeUInt32BE(800, 20);
  assert.deepEqual(P.pngSize(b), { w: 1200, h: 800 });
  assert.equal(P.pngSize(Buffer.from('nope')), null);
});

test('frames only: no icons, thin rules, blanks or a logo repeated on every page', () => {
  const png = (w, h, fill, bytes = 5000) => { const b = Buffer.alloc(bytes, fill); b.write('\x89PNG', 0, 'latin1'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
  const logo = png(400, 300, 7);
  const kept = P.keepFrames([
    { page: 1, buffer: png(1200, 800, 1) },          // a frame
    { page: 1, buffer: png(60, 60, 2) },             // an icon
    { page: 1, buffer: png(1200, 100, 3) },          // a thin rule
    { page: 2, buffer: png(800, 600, 4, 1000) },     // blank (tiny file)
    { page: 1, buffer: logo }, { page: 2, buffer: logo }, { page: 3, buffer: logo },   // a logo on every page
    { page: 3, buffer: png(900, 900, 5) }, { page: 3, buffer: png(900, 900, 5) },     // the same picture twice on one page
  ]);
  assert.deepEqual(kept.map(k => k.page), [1, 3]);
});
