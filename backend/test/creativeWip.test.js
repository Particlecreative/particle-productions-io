// 29 Nov 2026 — Creative Weekly: unfinished work (Review / Fixes / Working) shows its latest Figma / Frame.io version,
// and the Team Weekly's in-market creatives open their real video.
//   cd backend && node --test test/creativeWip.test.js
const test = require('node:test');
const assert = require('node:assert/strict');

test('Figma: the Captain’s token is used when the dedicated one was never added', () => {
  const figma = require('../src/lib/creative/providers/figma');
  const keep = { a: process.env.FIGMA_ACCESS_TOKEN, c: process.env.CAPTAIN_FIGMA_TOKEN };
  try {
    delete process.env.FIGMA_ACCESS_TOKEN; delete process.env.CAPTAIN_FIGMA_TOKEN;
    assert.equal(figma.configured(), false);
    process.env.CAPTAIN_FIGMA_TOKEN = 'captain-test';
    assert.equal(figma.configured(), true);
  } finally {
    if (keep.a === undefined) delete process.env.FIGMA_ACCESS_TOKEN; else process.env.FIGMA_ACCESS_TOKEN = keep.a;
    if (keep.c === undefined) delete process.env.CAPTAIN_FIGMA_TOKEN; else process.env.CAPTAIN_FIGMA_TOKEN = keep.c;
  }
});

test('WIP tickets with an empty link column take the newest Figma / Frame.io link from their updates', async () => {
  const monday = require('../src/lib/monday');
  const S = require('../src/lib/creative/snapshot');
  const realQuery = monday.mondayQuery;
  const asked = [];
  monday.mondayQuery = async (q, vars) => {
    asked.push(vars.ids);
    return { items: [
      { id: '1', updates: [
        { body: 'old <a href="https://www.figma.com/design/AAAAAAAAAAAA/Old">x</a>', created_at: '2026-11-20T10:00:00Z', replies: [] },
        { body: 'v2: https://www.figma.com/design/BBBBBBBBBBBB/Banner?node-id=12-34', created_at: '2026-11-26T10:00:00Z', replies: [] },
      ] },
      { id: '2', updates: [{ body: 'cut is up https://f.io/AbC123', created_at: '2026-11-25T09:00:00Z', replies: [] }] },
    ] };
  };
  try {
    const mk = (id, board, category, links = {}) => ({ id, board, status: { label: 'x', category }, links: { frame: null, dropbox: null, figma: null, project: null, ...links }, media_refs: [] });
    const items = {
      1: mk('1', 'design', 'review'),
      2: mk('2', 'video', 'fixes'),
      3: mk('3', 'design', 'delivered'),                                                     // delivered design — looked up too
      4: mk('4', 'design', 'review', { figma: 'https://www.figma.com/design/CCCCCCCCCCCC/x' }), // already has its link
      5: mk('5', 'video', 'delivered'),                                                      // delivered video — not looked up
    };
    const warnings = [];
    const n = await S.linksFromUpdates(items, { deadline: Date.now() + 60000, warnings });
    assert.equal(n, 2);
    assert.deepEqual(asked, [['1', '2', '3']]);
    assert.equal(items[1].links.figma, 'https://www.figma.com/design/BBBBBBBBBBBB/Banner?node-id=12-34');   // newest, with a node-id
    assert.equal(items[2].links.frame, 'https://f.io/AbC123');
    assert.equal(items[3].links.figma, null);   // nothing posted in its updates
    assert.equal(items[4].links.figma, 'https://www.figma.com/design/CCCCCCCCCCCC/x');
    assert.deepEqual(warnings, []);
  } finally {
    monday.mondayQuery = realQuery;
  }
});

test('Updates lookup failing leaves the covers as they were, with a warning', async () => {
  const monday = require('../src/lib/monday');
  const S = require('../src/lib/creative/snapshot');
  const realQuery = monday.mondayQuery;
  monday.mondayQuery = async () => { throw new Error('Monday 500'); };
  try {
    const items = { 1: { id: '1', board: 'design', status: { category: 'fixes' }, links: { figma: null }, media_refs: [] } };
    const warnings = [];
    assert.equal(await S.linksFromUpdates(items, { deadline: Date.now() + 60000, warnings }), 0);
    assert.equal(items[1].links.figma, null);
    assert.match(warnings[0], /Links in updates unavailable/);
  } finally {
    monday.mondayQuery = realQuery;
  }
});

test('In-market creatives: the ref carries the ad / file ids (server-side only); the slide only learns it can open', () => {
  const { registerThumbs } = require('../src/lib/creative/team');
  const perf = {
    creatives: [{ key: 'm1:120212345678', label: 'Cut', thumb: '/media/a.jpg', format: 'video', adId: '120212345678', assetId: '5433027071:111:1' }],
    makers: [
      { id: 'm1', best: { key: 'm1:120299999999', label: 'Older export', thumb: '/media/b.jpg', format: 'video' } },   // no ids sent: the ad id is the key's tail
      { id: 'm2', best: { key: 'm2:x', label: 'Nothing to play', thumb: '/media/c.jpg', format: 'image' } },
    ],
  };
  const refs = registerThumbs(perf);
  const c = perf.creatives[0];
  assert.equal(c.openable, true);
  assert.equal(c.thumb, undefined); assert.equal(c.assetId, undefined); assert.equal(c.adId, undefined);
  assert.deepEqual(refs[c.ref], { kind: 'afterlife', path: '/media/a.jpg', ad_id: '120212345678', asset_id: '5433027071:111:1', format: 'video' });
  assert.equal(refs[perf.makers[0].best.ref].ad_id, '120299999999');
  assert.equal(perf.makers[0].best.openable, false);   // Meta's link alone is refused — not clickable
  assert.equal(perf.makers[1].best.openable, false);
});

test('Playing an in-market creative asks AFTERLIFE for a fresh link to its file', async () => {
  const media = require('../src/lib/creative/media');
  const keep = { u: process.env.AFTERLIFE_URL, t: process.env.AFTERLIFE_EXPORT_TOKEN, fetch: global.fetch };
  process.env.AFTERLIFE_URL = 'https://afterlife.test';
  process.env.AFTERLIFE_EXPORT_TOKEN = 'tok';
  let hit = null;
  global.fetch = async (url, opts) => { hit = { url: String(url), token: opts?.headers?.['X-Export-Token'] }; return { ok: true, json: async () => ({ url: 'https://dl.dropbox.test/cut.mp4', source: 'file' }) }; };
  try {
    const ref = { kind: 'afterlife', path: '/media/a.jpg', ad_id: '120212345678', asset_id: '5433027071:111:1', format: 'video' };
    assert.equal(await media.freshUrl(ref, 'm1:120212345678', 'play'), 'https://dl.dropbox.test/cut.mp4');
    assert.match(hit.url, /^https:\/\/afterlife\.test\/api\/export\/ad-video\?ad=120212345678&asset=5433027071%3A111%3A1$/);
    assert.equal(hit.token, 'tok');
    assert.equal(await media.freshUrl({ kind: 'afterlife', path: '/media/a.jpg', ad_id: null, asset_id: null }, 'k', 'play'), null);
  } finally {
    global.fetch = keep.fetch;
    if (keep.u === undefined) delete process.env.AFTERLIFE_URL; else process.env.AFTERLIFE_URL = keep.u;
    if (keep.t === undefined) delete process.env.AFTERLIFE_EXPORT_TOKEN; else process.env.AFTERLIFE_EXPORT_TOKEN = keep.t;
  }
});

test('Covers: delivered design work shows Dropbox when it has an image there, else one Figma frame; WIP leads with Figma', async () => {
  const db = require('../src/db');
  const dbx = require('../src/lib/creative/providers/dropbox');
  const figma = require('../src/lib/creative/providers/figma');
  const media = require('../src/lib/creative/media');
  const keep = { q: db.query, dl: dbx.listSharedFolder, fl: figma.listing, tok: process.env.CAPTAIN_FIGMA_TOKEN };
  let dropboxFiles = [];
  db.query = async () => ({ rows: [] });
  dbx.listSharedFolder = async () => dropboxFiles;
  figma.listing = async () => ({ entries: [{ key: 'F~1:2', name: 'Frame 1', kind: 'image' }, { key: 'F~1:3', name: 'Frame 2', kind: 'image' }] });
  process.env.CAPTAIN_FIGMA_TOKEN = process.env.CAPTAIN_FIGMA_TOKEN || 'captain-test';
  try {
    const refs = { d: { kind: 'dropbox_folder', url: 'https://www.dropbox.com/scl/fo/x' }, f: { kind: 'figma', url: 'https://www.figma.com/design/BBBBBBBBBBBB/x?node-id=1-1' } };
    let n = 0;
    const item = (label, category) => ({ id: `t${++n}`, board: 'design', status: { label, category }, media_refs: ['d', 'f'] });
    // Approved, Dropbox empty (or PDFs only) → the first Figma frame
    dropboxFiles = [{ key: 'a', name: 'spec.pdf', ext: 'pdf', kind: 'pdf' }];
    assert.deepEqual(await media.autoPick(item('Approved', 'delivered'), refs), { refId: 'f', key: 'F~1:2', kind: 'image', source: 'figma' });
    // Approved with a final on Dropbox → Dropbox, not Figma
    dropboxFiles = [{ key: 'b', name: 'final.jpg', ext: 'jpg', kind: 'image' }];
    assert.equal((await media.autoPick(item('Approved', 'delivered'), refs)).source, 'dropbox');
    // In review → the latest Figma version even when Dropbox has images
    assert.equal((await media.autoPick(item('Quality Check', 'review'), refs)).source, 'figma');
  } finally {
    db.query = keep.q; dbx.listSharedFolder = keep.dl; figma.listing = keep.fl;
    if (keep.tok === undefined) delete process.env.CAPTAIN_FIGMA_TOKEN; else process.env.CAPTAIN_FIGMA_TOKEN = keep.tok;
  }
});
