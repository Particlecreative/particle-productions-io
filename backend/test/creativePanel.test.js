// 29 Nov 2026 — the creative team's CP, made visual: task pictures, versions, My reel, Brand kit, checklist auto-tick,
// On Air attention for your own creatives.
//   cd backend && node --test test/creativePanel.test.js
const test = require('node:test');
const assert = require('node:assert/strict');

test('Task pictures: signed links verify, expire, and can’t be moved to another task or variant', () => {
  const T = require('../src/lib/studio/thumbs');
  const u = T.signedUrl('5433027071', 'thumb');
  const m = u.match(/^\/api\/studio\/t\/(\d+)\/(thumb)\?e=(\d+)&s=([\w-]+)$/);
  assert.ok(m, u);
  assert.equal(T.verify(m[1], 'thumb', m[3], m[4]), true);
  assert.equal(T.verify('5433027072', 'thumb', m[3], m[4]), false);   // another task
  assert.equal(T.verify(m[1], 'full', m[3], m[4]), false);            // another variant
  assert.equal(T.verify(m[1], 'thumb', String(Math.floor(Date.now() / 1000) - 5), m[4]), false);   // expired / tampered
  assert.equal(T.signedUrl('abc', 'thumb'), null);
  const f = T.signedFileUrl('5433027071', 'a1b2c3d4-e5f6', 'play');
  const fm = f.match(/^\/api\/studio\/v\/(\d+)\/([\w-]+)\/(play)\?e=(\d+)&s=([\w-]+)$/);
  assert.ok(fm, f);
  assert.equal(T.verifyFile(fm[1], fm[2], 'play', fm[4], fm[5]), true);
  assert.equal(T.verifyFile(fm[1], 'other-file-id', 'play', fm[4], fm[5]), false);
});

test('Task pictures: the creative team only gets links for tasks they’re on; WIP is marked', async () => {
  const monday = require('../src/lib/monday');
  const media = require('../src/lib/creative/media');
  const T = require('../src/lib/studio/thumbs');
  const keep = { q: monday.mondayQuery, pick: media.autoPick };
  T._picks.clear();
  monday.mondayQuery = async (q) => {
    if (/updates/.test(q)) return { items: [] };
    const person = (id) => ({ id: 'people', value: JSON.stringify({ personsAndTeams: [{ id, kind: 'person' }] }) });
    return { items: [
      { id: '1001', board: { id: '8036329818' }, column_values: [{ id: 'status', label: 'Quality Check' }, { id: 'link', url: 'https://www.figma.com/design/AAAAAAAAAAAA/x?node-id=1-2' }, person(77)] },
      { id: '1002', board: { id: '8036329818' }, column_values: [{ id: 'status', label: 'Completed' }, { id: 'link', url: 'https://www.figma.com/design/BBBBBBBBBBBB/x?node-id=1-2' }, person(88)] },
    ] };
  };
  media.autoPick = async (item) => ({ refId: item.media_refs[0], key: 'F~1:2', kind: 'image', source: 'figma' });
  try {
    const mine = await T.urlsFor(['1001', '1002'], { meId: '77', mayAll: false });
    assert.deepEqual(Object.keys(mine), ['1001']);
    assert.equal(mine['1001'].wip, true);                       // Quality Check = review
    assert.match(mine['1001'].thumb, /^\/api\/studio\/t\/1001\/thumb\?/);
    const all = await T.urlsFor(['1001', '1002'], { mayAll: true });
    assert.deepEqual(Object.keys(all).sort(), ['1001', '1002']);
    assert.equal(all['1002'].wip, false);                       // delivered
  } finally {
    monday.mondayQuery = keep.q; media.autoPick = keep.pick; T._picks.clear();
  }
});

test('Checklist auto-tick: sizes and versions read from file names; only images and videos count', () => {
  const { sizesInFiles } = require('../src/lib/studio/craft');
  const found = sizesInFiles([
    { name: 'FaceCream_9x16_V2.mp4' }, { name: 'banner 4:5 v1.png' }, { name: '16×9 final.mov' },
    { name: 'spec_9x16.pdf' }, { name: 'notes.txt' }, { name: '1080x1920_master.mp4' }, { name: 'FaceCream_9x16_V2 copy.mp4' },
  ]);
  assert.deepEqual(found, [{ size: '9x16', v: 2 }, { size: '4x5', v: 1 }, { size: '16x9', v: null }]);
});

test('Brand kit: links must be https, colours #hex, sizes capped', () => {
  const { cleanKit } = require('../src/lib/studio/brandKit');
  const k = cleanKit({
    general: { links: { logos: 'https://www.dropbox.com/scl/fo/x', fonts_link: 'javascript:alert(1)', junk: 'https://x.y' }, colors: [{ name: 'Navy', hex: '#030B2E' }, { name: 'Bad', hex: 'blue' }], fonts: 'Sofia Sans', notes: 'x'.repeat(5000) },
    products: { 'Face Cream': { links: { packshots: 'http://ok.example/p' } }, '': { notes: 'no name' } },
  });
  assert.deepEqual(k.general.links, { logos: 'https://www.dropbox.com/scl/fo/x' });
  assert.deepEqual(k.general.colors, [{ name: 'Navy', hex: '#030b2e' }]);
  assert.equal(k.general.notes.length, 1500);
  assert.deepEqual(Object.keys(k.products), ['Face Cream']);
  assert.equal(k.products['Face Cream'].links.packshots, 'http://ok.example/p');
});

test('On Air for the creative team: attention numbers only on your own creatives, and never money', () => {
  const { mediaForCreative } = require('../src/lib/team/noMoney');
  const m = mediaForCreative({ connected: true, creatives: [
    { key: 'a', label: 'Mine', maker: 'Itai Cohen', format: 'video', d28: { spend: 900, roas: 2.1, hook: 0.31, hold: 0.18, ctr: 0.012, avg_watch: 4.2 } },
    { key: 'b', label: 'Theirs', maker: 'Noa Peretz', format: 'video', d28: { spend: 500, hook: 0.4 } },
  ] }, { me: 'itai cohen' });
  assert.deepEqual(m.creatives[0].attention, { hook: 0.31, hold: 0.18, ctr: 0.012, avg_watch: 4.2 });
  assert.equal(m.creatives[1].attention, undefined);
  assert.ok(!JSON.stringify(m).includes('spend') && !JSON.stringify(m).includes('roas'));
});

test('Access: pictures, versions, reel and the brand kit are open to the creative team; editing the kit is not', () => {
  const { creativeMay } = require('../src/middleware/auth');
  assert.equal(creativeMay('GET', '/api/studio/thumbs'), true);
  assert.equal(creativeMay('GET', '/api/studio/my-reel'), true);
  assert.equal(creativeMay('GET', '/api/studio/brand-kit'), true);
  assert.equal(creativeMay('PUT', '/api/studio/brand-kit'), false);
  assert.equal(creativeMay('GET', '/api/studio/items/12345/versions'), true);
  const A = require('../src/lib/activity');
  assert.deepEqual(A.labelFor('PUT', '/api/studio/brand-kit'), { kind: 'brand_kit', label: 'Updated the brand kit', ref: null });
});
