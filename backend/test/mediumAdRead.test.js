// A brief is built on what the winning ad shows and says, not only on its name and numbers (31 Dec 2026).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const db = require('../src/db');
const acct = require('../src/lib/medium/upspringAccount');
const A = require('../src/lib/medium/adRead');

const ANSWER = { creative: { id: 'k1' }, content: { copies: ['Smell clean all day. https://example.com/x'], headlines: ['Smell Great', ''], landing_pages: ['https://www.example.com/deodorant?utm_source=meta'] },
  properties: [{ label: 'Hook Style', tags: [{ label: 'Pain Point Highlight', bgColor: 'x' }] }, { label: 'Offer Type', tags: [] }], descriptors: 'A man stands in a rubbish tip.  He sprays the product.', scene_count: 4 };
const W = (key, extra = {}) => ({ key, label: `Ad ${key}`, account_id: 'act_1', format: 'video', product: 'Gravité', spend: 4744.4, roas: 4.218, percentile: 97, winner: true, ...extra });

test('an Upspring answer becomes what the writer needs: no links, no tracking, no empty tags', () => {
  const r = A.shape(ANSWER);
  assert.deepEqual(r, { shows: 'A man stands in a rubbish tip. He sprays the product.', copy: 'Smell clean all day.', headlines: ['Smell Great'], leads_to: 'example.com/deodorant', tags: [{ label: 'Hook Style', tags: ['Pain Point Highlight'] }], scenes: 4 });
  assert.equal(A.shape({}).shows, '');
  const t = A.adText(W('k1'), r);
  assert.match(t, /97th percentile · spend \$4,744 · ROAS 4\.22/);
  assert.match(t, /What it shows: A man stands/);
  assert.match(t, /Style: Hook Style: Pain Point Highlight/);
});

test('the block: the ad to build on in full, two others in short, read once; a failed read never stops the brief', async () => {
  const real = { q: db.query, c: acct.callTool }; const calls = [], shelf = new Map();
  db.query = async (sql, p) => {
    if (/SELECT data FROM medium_ad_reads/.test(sql)) return { rows: shelf.has(p[0]) ? [{ data: shelf.get(p[0]) }] : [] };
    if (/INSERT INTO medium_ad_reads/.test(sql)) shelf.set(p[0], JSON.parse(p[1]));
    return { rows: [] };
  };
  acct.callTool = async (name, args) => { calls.push(args.creative_id); if (args.creative_id === 'bad') throw new Error('Upspring 500'); return ANSWER; };
  try {
    const b = await A.adBlock({ source: W('k1'), others: [W('k1'), W('k2'), W('bad'), W('k4')] });
    assert.equal(b.built_on, 'k1');
    assert.match(b.text, /^THE AD TO BUILD ON/);
    assert.match(b.text, /OTHER WINNERS, for contrast/);
    assert.deepEqual(calls.sort(), ['bad', 'k1', 'k2']);                       // two others at most, never the same ad twice
    calls.length = 0;
    await A.adBlock({ source: W('k1'), others: [W('k2')] });
    assert.deepEqual(calls, []);                                              // already read
    const none = await A.adBlock({ source: W('bad'), others: [] });
    assert.deepEqual(none, { text: null, built_on: null });
    assert.match((await A.adBlock({ source: null, others: [W('k2')] })).text, /^WHAT THE BEST ADS SHOW AND SAY/);
  } finally { db.query = real.q; acct.callTool = real.c; }
});

test('new statics get their description in batches of 15 per account', async () => {
  const real = acct.callTool; const sizes = [];
  acct.callTool = async (name, args) => { assert.equal(name, 'get_my_creative_descriptors'); sizes.push([args.ad_account, args.creative_ids.length]); return { creatives: args.creative_ids.map(id => ({ creative_id: id, descriptor: `text ${id}` })) }; };
  try {
    const rows = [...Array.from({ length: 17 }, (_, i) => ({ key: `a${i}`, account_id: 'A' })), { key: 'b0', account_id: 'B' }];
    assert.equal(await A.describe(rows), 18);
    assert.deepEqual(sizes, [['A', 15], ['A', 2], ['B', 1]]);
    assert.equal(rows[16].descriptors, 'text a16');
  } finally { acct.callTool = real; }
});
