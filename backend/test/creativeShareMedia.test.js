// 29 Nov 2026 — a Creative Weekly share link's first viewer got empty tiles: one Frame.io hiccup was remembered for
// 10 minutes. Busy sources are now retried (Frame.io reads, a short memory of the failure, the browser asks again)
// and the share link's pictures are made in the background the first time it's opened.
//   cd backend && node --test test/creativeShareMedia.test.js
const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../src/db');
const media = require('../src/lib/creative/media');
const afterlife = require('../src/lib/creative/afterlife');

test('Thumbnails: a busy source is tried again after 20 s; a file with no picture is left alone for 10 min', async () => {
  const keep = { q: db.query, thumb: afterlife.thumbnail };
  db.query = async () => ({ rows: [] });          // no bytes cache
  media._failures.clear();
  let calls = 0;
  try {
    // Busy (throws a timeout) → short memory
    afterlife.thumbnail = async () => { calls++; throw new Error('The operation was aborted due to timeout'); };
    const busy = { kind: 'afterlife', path: 'creative-busy' };
    assert.equal(await media.thumbBytes(busy, 'k1'), null);
    assert.equal(await media.thumbBytes(busy, 'k1'), null);        // remembered: not asked again right away
    assert.equal(calls, 1);
    const [entry] = [...media._failures.values()];
    assert.equal(entry.ttl, media.TRANSIENT_TTL_MS);
    entry.at -= media.TRANSIENT_TTL_MS + 1;                         // 20 s later…
    afterlife.thumbnail = async () => { calls++; return { bytes: Buffer.from('jpeg-bytes'), mime: 'image/jpeg' }; };
    const ok = await media.thumbBytes(busy, 'k1');
    assert.equal(calls, 2);
    assert.equal(ok.bytes.toString(), 'jpeg-bytes');
    assert.equal(media._failures.size, 0);                          // success clears the memory

    // No picture (nothing to fetch) → long memory
    const none = { kind: 'afterlife', path: null };
    assert.equal(await media.thumbBytes(none, 'k2'), null);
    assert.equal([...media._failures.values()][0].ttl, media.FAILURE_TTL_MS);

    // A 4xx is permanent too; a 5xx / 429 isn't
    assert.equal(media.isTransient(new Error('Dropbox thumbnail 409 unsupported_extension')), false);
    assert.equal(media.isTransient(Object.assign(new Error('Frame.io 404: gone'), { status: 404 })), false);
    assert.equal(media.isTransient(new Error('HTTP 503')), true);
    assert.equal(media.isTransient(Object.assign(new Error('Frame.io 429: slow down'), { status: 429 })), true);
    assert.equal(media.isTransient(new Error('ffmpeg exited 1: Invalid data')), false);
    assert.equal(media.isTransient(new Error('ffmpeg timed out')), true);
  } finally {
    db.query = keep.q; afterlife.thumbnail = keep.thumb; media._failures.clear();
  }
});

test('Thumbnails: two requests for the same picture share one job', async () => {
  const keep = { q: db.query, thumb: afterlife.thumbnail };
  db.query = async () => ({ rows: [] });
  media._failures.clear();
  let calls = 0;
  afterlife.thumbnail = async () => { calls++; await new Promise(r => setTimeout(r, 30)); return { bytes: Buffer.from('x'), mime: 'image/jpeg' }; };
  try {
    const ref = { kind: 'afterlife', path: 'creative-shared' };
    const [a, b] = await Promise.all([media.thumbBytes(ref, 'k'), media.thumbBytes(ref, 'k')]);
    assert.equal(calls, 1);
    assert.ok(a && b);
  } finally {
    db.query = keep.q; afterlife.thumbnail = keep.thumb; media._failures.clear();
  }
});

test('Warm-up: once per key every 30 min, errors never escape', async () => {
  media._warmedAt.clear();
  let runs = 0;
  assert.equal(media.warmOnce('share:r1:g1', async () => { runs++; throw new Error('boom'); }), true);
  assert.equal(media.warmOnce('share:r1:g1', async () => { runs++; }), false);   // deduped
  assert.equal(media.warmOnce('share:r1:g2', async () => { runs++; }), true);    // a refreshed snapshot warms again
  await new Promise(r => setImmediate(r));
  assert.equal(runs, 2);
  media._warmedAt.set('share:r1:g1', Date.now() - 31 * 60 * 1000);             // 31 min later
  assert.equal(media.warmOnce('share:r1:g1', async () => { runs++; }), true);
  await new Promise(r => setImmediate(r));
  assert.equal(runs, 3);
  media._warmedAt.clear();
});

test('Share warm-up: visible tickets in slide order, only public refs, one run per snapshot', async () => {
  const keep = { pick: media.autoPick, thumb: media.thumbBytes };
  const picked = [];
  media.autoPick = async (item) => { picked.push({ id: item.id, refs: item.media_refs }); return item.media_refs[0] ? { refId: item.media_refs[0], key: '_' } : null; };
  media.thumbBytes = async () => ({ bytes: Buffer.from('x') });
  media._warmedAt.clear();
  const { _shareWarm } = require('../src/routes/creativeReports');
  const report = {
    id: 'rep-1',
    snapshot: {
      generated_at: '2026-11-29T09:38:38Z',
      sections: { delivered: ['3', '1'], review: ['2'], in_progress: ['4'], planned_next_week: [] },
      items: {
        1: { id: '1', media_refs: ['a'] },
        2: { id: '2', media_refs: ['b'] },
        3: { id: '3', media_refs: ['c'] },
        4: { id: '4', media_refs: ['d'] },          // hidden from the share link
      },
      media_refs: { a: { kind: 'frameio' }, b: { kind: 'figma' }, c: { kind: 'dropbox_folder' }, d: { kind: 'frameio' } },
    },
    overrides: { tickets: { 4: { hidden: true } } },
  };
  try {
    assert.deepEqual(_shareWarm.shareWarmIds(report), ['3', '1', '2']);
    assert.equal(_shareWarm.warmShare(report), true);
    assert.equal(_shareWarm.warmShare(report), false);                       // second viewer: already warming
    await new Promise(r => setTimeout(r, 20));
    assert.deepEqual(picked.map(p => p.id), ['3', '1', '2']);
    assert.ok(picked.every(p => p.refs.every(r => r !== 'd')));
  } finally {
    media.autoPick = keep.pick; media.thumbBytes = keep.thumb; media._warmedAt.clear();
  }
});

test('Frame.io reads try again on 429 / 5xx / timeouts; writes do not repeat', async () => {
  const frameio = require('../src/lib/creative/providers/frameio');
  const keep = { q: db.query, fetch: global.fetch };
  db.query = async () => ({ rows: [{ frameio_tokens: { access_token: 't', expires_at: Date.now() + 3600e3 } }] });
  frameio._setRetryWait(() => 1);
  const answers = [];
  let n = 0;
  global.fetch = async () => {
    n++;
    const a = answers.shift();
    if (a === 'timeout') throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
    return new Response(JSON.stringify(a.body || {}), { status: a.status, headers: a.headers || {} });
  };
  try {
    answers.push({ status: 429, headers: { 'retry-after': '1' } }, 'timeout', { status: 200, body: { data: { ok: 1 } } });
    assert.deepEqual(await frameio.api('/accounts/x/files/y'), { data: { ok: 1 } });
    assert.equal(n, 3);

    n = 0;
    answers.push({ status: 502 }, { status: 503 }, { status: 504 });
    await assert.rejects(frameio.api('/accounts/x/files/y'), /Frame\.io 504/);
    assert.equal(n, 3);                                                        // two retries, then give up

    n = 0;
    answers.push({ status: 500 });
    await assert.rejects(frameio.api('/accounts/x/folders', { method: 'POST', body: { name: 'x' } }), /Frame\.io 500/);
    assert.equal(n, 1);
  } finally {
    db.query = keep.q; global.fetch = keep.fetch;
    frameio._setRetryWait((attempt, ra) => (ra ? Math.min(ra, 4) * 1000 : 700 * (attempt + 1)));
  }
});
