// 15 Dec 2026 — Tomer: "the v2 shown here is really V1 in Frame, and reversed". Stacking V2 onto V1 in Frame.io stamped
// both files' updated_at, V1 10 ms later, and CP sorted by updated_at: V1 came first, was labelled v2, and was shown as
// the latest cut ("Your delivery", the task picture). Frame.io files now go newest upload (created_at) first.
//   cd backend && node --test test/frameioVersions.test.js
const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../src/db');
const frameio = require('../src/lib/creative/providers/frameio');
const thumbs = require('../src/lib/studio/thumbs');

const PROJECT = '556ffd57-4057-42f4-9d67-75a614215903';
const STACK = 'bed07871-bc90-4dfe-aa46-9c44218aefd6';
const V1 = { id: 'a9455a95-c97b-41d8-a5e1-2c31b761c384', type: 'file', name: 'Infomercial 16x9.mp4', media_type: 'video/mp4',
  created_at: '2026-12-13T15:46:48.033245Z', updated_at: '2026-12-14T16:50:30.425767Z' };     // commented + stacked → touched last
const V2 = { id: '901855c4-a0c3-4d85-aca5-255b5679681d', type: 'file', name: 'Infomercial 16x9_V2.mp4', media_type: 'video/mp4',
  created_at: '2026-12-14T16:49:56.301900Z', updated_at: '2026-12-14T16:50:30.415098Z' };
const LINK = `https://next.frame.io/project/${PROJECT}/view/${STACK}`;

function withFrameio(children, fn) {
  return async () => {
    const keep = { q: db.query, fetch: global.fetch };
    db.query = async () => ({ rows: [{ frameio_tokens: { access_token: 't', expires_at: Date.now() + 3600e3, account_id: 'acc' } }] });
    global.fetch = async (url) => {
      const u = String(url);
      if (u.endsWith(`/accounts/acc/files/${STACK}`)) return new Response('{}', { status: 404 });   // the link is the stack
      if (u.includes(`/accounts/acc/version_stacks/${STACK}/children`)) return new Response(JSON.stringify({ data: children }), { status: 200 });
      return new Response('{}', { status: 404 });
    };
    try { await fn(); } finally { db.query = keep.q; global.fetch = keep.fetch; }
  };
}

test('Version row: the newest upload is first and numbered highest, even when the old cut was touched later',
  withFrameio([V2, V1], async () => {
    const v = await thumbs.versions({ id: '13728293236', links: { frame: LINK } });
    assert.deepEqual(v.map(x => [x.name, x.version]), [['Infomercial 16x9_V2.mp4', 2], ['Infomercial 16x9.mp4', 1]]);
    assert.equal(v[1].modified, V1.created_at);                     // the date shown is the upload, not the last comment
  }));

test('Version row: Frame.io\'s answer order doesn\'t matter', withFrameio([V1, V2], async () => {
  const v = await thumbs.versions({ id: '13728293236', links: { frame: LINK } });
  assert.deepEqual(v.map(x => x.version), [2, 1]);
  assert.equal(v[0].name, 'Infomercial 16x9_V2.mp4');
}));

test('The latest cut (delivery card, task picture) is the newest upload, not the most recently commented', withFrameio([V2, V1], async () => {
  const { entries } = await frameio.listing(LINK);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].name, 'Infomercial 16x9_V2.mp4');
}));

test('More than 12 versions: the row shows the newest 12, numbered from the first upload', withFrameio(
  Array.from({ length: 14 }, (_, i) => ({ ...V1, id: `00000000-0000-0000-0000-0000000000${String(i).padStart(2, '0')}`, name: `Cut_v${i + 1}.mp4`,
    created_at: `2026-12-${String(i + 1).padStart(2, '0')}T10:00:00Z`, updated_at: '2026-12-15T10:00:00Z' })),
  async () => {
    const v = await thumbs.versions({ id: '13728293236', links: { frame: LINK } });
    assert.equal(v.length, 12);
    assert.deepEqual([v[0].name, v[0].version], ['Cut_v14.mp4', 14]);
    assert.deepEqual([v[11].name, v[11].version], ['Cut_v3.mp4', 3]);
  }));
