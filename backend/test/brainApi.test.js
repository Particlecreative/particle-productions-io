// 15 Dec 2026 — Particle Brain reads CP: productions, TV commercials, brand kit, product images (REST + MCP, its own key).
//   cd backend && node --test test/brainApi.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');

const db = require('../src/db');
const M = require('../src/lib/brain/match');
const A = require('../src/lib/brain/access');
const Lk = require('../src/lib/brain/links');
const D = require('../src/lib/brain/data');
const MCP = require('../src/lib/brain/mcp');

const NAMES = ['Face Cream', 'Gravité', 'Gravite', 'Anti-Gray Serum', 'Instant Eye Firming Cream', 'Face Cream Box', 'Neck Cream', 'Other', 'Hand Cream'];

test('Products: names, initials, accents and plurals all find the product', () => {
  const idx = M.productIndex(NAMES);
  assert.equal(idx.nameOf('fc'), 'Face Cream');
  assert.equal(idx.nameOf('FACE CREAMS'), 'Face Cream');
  assert.equal(idx.nameOf('gravite'), 'Gravité');           // one product, the accented spelling shown
  assert.equal(idx.nameOf('ags'), 'Anti-Gray Serum');
  assert.equal(idx.nameOf('anti grey serum'), 'Anti-Gray Serum');
  assert.equal(idx.nameOf('iefc'), 'Instant Eye Firming Cream');
  assert.equal(idx.nameOf('other'), null);
  assert.equal(idx.matches('Face Cream Box', 'facecream'), false);
  assert.equal(idx.matches('Face Cream Box', 'facecream', { loose: true }), true);
  assert.equal(idx.matches(['Gravite'], idx.keyOf('Gravité')), true);
  assert.deepEqual(idx.list().find(p => p.name === 'Face Cream').aliases, ['fc', 'facecream']);
});

test('Questions: product, kind of thing, leftover words, year, "latest"', () => {
  const idx = M.productIndex(NAMES);
  assert.deepEqual(M.parseQuery('give me all fc commercials files we did', idx),
    { product: 'Face Cream', productKey: 'facecream', types: ['commercials'], words: [], latest: false, year: null });
  const logo = M.parseQuery('link to latest logo', idx);
  assert.deepEqual([logo.types, logo.words, logo.latest], [['brand'], ['logo'], true]);
  const fonts = M.parseQuery('what are our fonts', idx);
  assert.deepEqual([fonts.product, fonts.types, fonts.words], [null, ['brand'], ['font']]);
  const g = M.parseQuery('Gravite productions 2026', idx);
  assert.deepEqual([g.product, g.types, g.words, g.year], ['Gravité', ['productions'], [], 2026]);
  const nc = M.parseQuery('neck cream packshot', idx);
  assert.deepEqual([nc.product, nc.types, nc.words], ['Neck Cream', ['images'], ['packshot']]);
  const lie = M.parseQuery('your wife is lying tv spot', idx);
  assert.deepEqual([lie.product, lie.types, lie.words], [null, ['commercials'], ['your', 'wife', 'lying']]);
  assert.equal(M.hasWords('Your Wife Is Lying 60s V2', ['wife', 'lying']), true);
  assert.equal(M.hasWords('Programmatic', ['ram']), false);
});

test('Commercials: one per spot, its files per market, on air if any file is', () => {
  const rows = [
    { id: 'a', title: 'The Math 60s', product: 'Face Cream', specs: { group: 'g1', duration: 60 }, market: 'US', on_air: true, code: 'FC1', file_name: 'math_us.mov', size_bytes: '104857600', file_modified: new Date('2026-11-26T10:00:00Z'), url: 'https://www.dropbox.com/scl/fi/x', production_id: 'PRD26-18', project_name: 'The Math' },
    { id: 'b', title: 'The Math 60s', product: 'Face Cream', specs: { group: 'g1', duration: 60 }, market: 'AUS', on_air: false, file_name: 'math_aus.mov', file_modified: new Date('2026-12-02T10:00:00Z'), url: 'https://www.dropbox.com/scl/fi/y', production_id: 'PRD26-18', project_name: 'The Math' },
    { id: 'c', title: 'Mystery 60s', product: 'Face Cream', specs: { group: 'g2' }, market: 'US', file_name: 'mystery.mov', file_modified: new Date('2026-12-08T10:00:00Z'), url: 'https://drive.google.com/file/d/z' },
  ];
  const out = D.groupCommercials(rows);
  assert.equal(out.length, 2);
  assert.equal(out[0].title, 'Mystery 60s');                       // newest first
  const math = out[1];
  assert.deepEqual([math.on_air, math.markets, math.codes, math.files.length, math.newest], [true, ['US', 'AUS'], ['FC1'], 2, '2026-12-02']);
  assert.deepEqual(math.production, { id: 'PRD26-18', name: 'The Math' });
  assert.equal(math.files[0].size_mb, 100);
});

// ── The tools on made-up data (the loaders' cache filled by hand: no database, no Monday) ─────────────────────────────
function seed() {
  const now = Date.now();
  const put = (k, v) => D._cache.set(k, { at: now + 3600e3, value: Promise.resolve(v) });
  put('prod:particle', [
    { id: 'PRD26-80', project_name: 'Infomercial 2026', product_type: ['Face Cream'], producer: 'Omer Barak', stage: 'Production', production_type: 'AI', production_year: 2026, planned_start: new Date('2026-11-25T00:00:00Z'), shoot_dates: [], _links: [{ category: 'Deliverables', title: 'Finals', url: 'https://www.dropbox.com/scl/fo/a' }, { category: 'Contracts', title: 'Talent contract', url: 'https://www.dropbox.com/scl/fo/b' }], _scripts: [{ id: 's1', title: 'Infomercial', status: 'draft', updated_at: new Date('2026-12-10T00:00:00Z') }], _tracker: null },
    { id: 'PRD26-60', project_name: 'Gravité Wife', product_type: ['Gravité'], stage: 'Completed', production_type: 'Shoot', production_year: 2026, _links: [], _scripts: [], _tracker: null },
  ]);
  put('lib:particle', [
    { id: 'l1', title: 'Infomercial 120s', product: 'Face Cream', specs: { group: 'g1' }, market: 'US', file_name: 'info.mov', url: 'https://www.dropbox.com/scl/fi/1', production_id: 'PRD26-80', project_name: 'Infomercial 2026', file_modified: new Date('2026-12-14T00:00:00Z') },
    { id: 'l2', title: 'Your Wife Is Lying 30s', product: 'Gravité', specs: { group: 'g2' }, market: 'US', on_air: true, file_name: 'wife.mov', url: 'https://www.dropbox.com/scl/fi/2', file_modified: new Date('2026-12-09T00:00:00Z') },
  ]);
  put('brand:particle', {
    kit: {
      kit: { general: { fonts: 'Neue Haas', colors: [], links: {}, notes: '' }, products: { 'Face Cream': { fonts: '', colors: [{ name: 'Navy', hex: '#030b2e' }], links: {}, notes: '' } }, sources: [], guide: { palette: [{ name: 'Dark Blue', hex: '#030b2e' }], typefaces: [{ name: 'Neue Haas Grotesk Display' }], rules: [], taglines: [], brandbook: null } },
      products: [{ name: 'Face Cream' }, { name: 'Gravité' }], copy: { terms: [{ text: 'Gravité' }], rules: [] }, updated_at: null,
    },
    assets: {
      sources: [{ id: 's1', section: 'logos', title: 'Logos' }, { id: 's2', section: 'products', title: 'Packshots' }, { id: 's3', section: 'fonts', title: 'Fonts' }],
      files: [
        { id: 'aaaaaaaaaaaaaaaaaaa1', src: 's1', path: '/Logo/old/Particle_Logo_2023.svg', name: 'Particle_Logo_2023.svg', kind: 'vector', ready: true, modified: '2025-01-01T00:00:00Z', tags: ['Old'], ext: 'svg', size: 1000 },
        { id: 'aaaaaaaaaaaaaaaaaaa2', src: 's1', path: '/Logo/Particle_Logo_Primary.svg', name: 'Particle_Logo_Primary.svg', kind: 'vector', ready: true, modified: '2025-09-09T00:00:00Z', ext: 'svg', size: 1000 },
        { id: 'aaaaaaaaaaaaaaaaaaa3', src: 's2', path: '/Products/Face Cream/fc_front.png', name: 'fc_front.png', kind: 'image', ready: true, product: 'Face Cream', modified: '2026-03-01T00:00:00Z', ext: 'png', size: 2e6 },
        { id: 'aaaaaaaaaaaaaaaaaaa5', src: 's2', path: '/TV/CTA/CTA_logo_url.mp4', name: 'CTA_logo_url.mp4', kind: 'video', ready: true, modified: '2026-12-14T00:00:00Z', ext: 'mp4', size: 5e6 },
        { id: 'aaaaaaaaaaaaaaaaaaa4', src: 's3', path: '/Fonts/NeueHaasGrotDisp-55Roman.otf', name: 'NeueHaasGrotDisp-55Roman.otf', kind: 'font', ready: true, font: { family: 'Neue Haas Grotesk Display', style: 'Roman' }, ext: 'otf', size: 1e5 },
      ],
    },
  });
  put('swipe', [{ key: 'facecream', label: 'Face Cream', has_sheet: true, cutout_id: 42, cutout_status: 'done', cutout_from: 'photo' }, { key: 'gravite', label: 'Gravite', has_sheet: true, cutout_id: null }]);
}

test('Tools: "fc commercials", the latest logo, fonts, product images, one production — and no money', async () => {
  seed();
  const s = await D.TOOLS.search.run('particle', { query: 'give me all fc commercials files we did' });
  assert.deepEqual(s.understood.looking_for, ['commercials']);
  assert.deepEqual(s.commercials.commercials.map(c => c.title), ['Infomercial 120s']);
  assert.equal(s.commercials.commercials[0].files[0].url, 'https://www.dropbox.com/scl/fi/1');

  const logo = await D.TOOLS.search.run('particle', { query: 'link to latest logo' }, { keyId: 3 });
  assert.equal(logo.brand_files.files[0].name, 'Particle_Logo_Primary.svg');   // the old one goes last
  assert.ok(!logo.brand_files.files.some(f => f.name === 'CTA_logo_url.mp4'));   // a video called "logo" is not the logo
  const words = await D.TOOLS.search.run('particle', { query: 'infomercial' });
  assert.equal(words.product_images, undefined);                                // no product named, no pictures asked for
  assert.equal(words.commercials.commercials[0].title, 'Infomercial 120s');
  const few = await D.TOOLS.search.run('particle', { query: 'commercials', limit: 1 });
  assert.match(few.note, /2 commercials \(list_tv_commercials limit=200\)/);
  assert.match(logo.brand_files.files[0].download_url, /\/api\/brain\/b\/aaaaaaaaaaaaaaaaaaa2\/download\?k=3&s=[\w-]{32}$/);
  assert.equal(logo.brand_files.links_expire, undefined);                         // links don't expire
  const again = await D.TOOLS.find_brand_files.run('particle', { kind: 'logo' }, { keyId: 3 });
  assert.equal(again.files.find(f => f.name === 'Particle_Logo_Primary.svg').view_url, logo.brand_files.files[0].view_url);   // same file, same link

  const fonts = await D.TOOLS.search.run('particle', { query: 'what are our fonts' });
  assert.equal(fonts.brand_kit.typefaces[0].name, 'Neue Haas Grotesk Display');
  assert.equal(fonts.brand_kit.font_files[0].styles[0].style, 'Roman');

  const pics = await D.TOOLS.get_product_images.run('particle', { product: 'fc' }, { keyId: 3 });
  assert.equal(pics.products.length, 1);
  assert.match(pics.products[0].cutout.url, /\/api\/brain\/f\/cutout\/facecream\?k=3&s=[\w-]{32}$/);
  assert.equal(pics.links_expire, undefined);
  assert.equal(pics.products[0].photos[0].name, 'fc_front.png');

  const p = await D.TOOLS.get_production.run('particle', { id: 'prd26-80' });
  assert.equal(p.found, true);
  assert.deepEqual(p.production.links.map(l => l.title), ['Finals']);          // the contract link is left out
  assert.equal(p.production.commercials[0].title, 'Infomercial 120s');
  assert.equal(p.production.scripts[0].title, 'Infomercial');
  const json = JSON.stringify(p);
  for (const word of ['budget', 'spent', 'payment', 'supplier', 'Talent contract']) assert.ok(!json.toLowerCase().includes(word.toLowerCase()), word);

  const g = await D.TOOLS.list_productions.run('particle', { product: 'gravite', year: 2026 });
  assert.deepEqual(g.productions.map(x => x.id), ['PRD26-60']);
  const none = await D.TOOLS.list_tv_commercials.run('particle', { product: 'shampoo-x' });
  assert.match(none.note, /list_products/);
  D._cache.clear();
});

test('MCP: initialize, tools/list, tools/call, notifications, errors', async () => {
  const init = await MCP.handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'brain' } } }, { brandId: 'particle' });
  assert.equal(init.result.protocolVersion, '2025-03-26');
  assert.deepEqual(init.result.capabilities, { tools: { listChanged: false } });
  const unknownVersion = await MCP.handle({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } }, {});
  assert.equal(unknownVersion.result.protocolVersion, MCP.VERSIONS[0]);
  assert.equal(await MCP.handle({ jsonrpc: '2.0', method: 'notifications/initialized' }, {}), null);

  const list = await MCP.handle({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, {});
  assert.equal(list.result.tools.length, 8);
  assert.ok(list.result.tools.every(t => t.annotations.readOnlyHint === true && t.inputSchema.type === 'object'));

  const keep = D.TOOLS.search.run;
  const calls = [];
  D.TOOLS.search.run = async (brandId, args) => ({ brandId, args, commercials: [1, 2] });
  try {
    const r = await MCP.handle({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'search', arguments: { query: 'fc', evil: { $ne: 1 }, limit: 3 } } }, { brandId: 'particle', onCall: c => calls.push(c) });
    assert.equal(r.result.isError, false);
    assert.deepEqual(r.result.structuredContent.args, { query: 'fc', limit: 3 });     // undeclared arguments dropped
    assert.deepEqual(JSON.parse(r.result.content[0].text), r.result.structuredContent);
    assert.deepEqual([calls[0].tool, calls[0].status, calls[0].results], ['search', 200, 2]);
    D.TOOLS.search.run = async () => { throw new Error('db down'); };
    const bad = await MCP.handle({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'search', arguments: { query: 'x' } } }, { brandId: 'particle' });
    assert.equal(bad.result.isError, true);
  } finally { D.TOOLS.search.run = keep; }
  assert.equal((await MCP.handle({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'delete_everything' } }, {})).error.code, -32602);
  assert.equal((await MCP.handle({ jsonrpc: '2.0', id: 7, method: 'resources/read' }, {})).error.code, -32601);
  assert.equal((await MCP.handle({ id: 8, method: 'ping' }, {})).error.code, -32600);
  const batch = await MCP.respond([{ jsonrpc: '2.0', id: 9, method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/initialized' }], {});
  assert.deepEqual([batch.status, batch.body.length], [200, 1]);
  assert.deepEqual(await MCP.respond({ jsonrpc: '2.0', method: 'notifications/initialized' }, {}), { status: 202, body: null });
});

test('Keys: header only, a minute\'s budget; file links never expire, always the same, signed for one key', () => {
  const key = `pcp_${'x'.repeat(32)}`;
  assert.equal(A.keyFrom({ headers: { authorization: `Bearer ${key}` } }), key);
  assert.equal(A.keyFrom({ headers: { 'x-api-key': key } }), key);
  assert.equal(A.keyFrom({ headers: { authorization: 'Bearer eyJhbGciOi.jwt.token' } }), null);   // a CP login token is not a key
  A._windows.clear();
  let allowed = 0;
  for (let i = 0; i < A.RATE_PER_MIN + 5; i++) if (A.allow(7, 1000)) allowed++;
  assert.equal(allowed, A.RATE_PER_MIN);
  assert.equal(A.allow(7, 62000), true);                                     // the next minute

  const url = new URL(Lk.productImageUrl('cutout', 'facecream', 3));
  assert.equal(Lk.productImageUrl('cutout', 'facecream', 3), url.href);          // the same link every time (no date in it)
  const [kind, key2] = url.pathname.split('/').slice(-2);
  const sg = url.searchParams.get('s');
  assert.equal(Lk.verifyLink(kind, key2, url.searchParams.get('k'), sg), 3);
  assert.equal(Lk.verifyLink('sheet', key2, '3', sg), null);                     // another picture
  assert.equal(Lk.verifyLink(kind, 'gravite', '3', sg), null);
  assert.equal(Lk.verifyLink(kind, key2, '4', sg), null);                        // signed for key 3 only
  const brand = new URL(Lk.brandFileLinker(3)('aaaaaaaaaaaaaaaaaaa2').download);
  assert.equal(Lk.verifyLink('brand', 'aaaaaaaaaaaaaaaaaaa2', brand.searchParams.get('k'), brand.searchParams.get('s')), 3);
  assert.equal(Lk.verifyLink('brand', 'bbbbbbbbbbbbbbbbbbb2', '3', brand.searchParams.get('s')), null);
  assert.equal(Lk.productImageUrl('cutout', '../etc', 3), null);
  assert.equal(Lk.productImageUrl('cutout', 'facecream'), null);                 // no key, no link
  assert.equal(Lk.brandFileLinker(null)('aaaaaaaaaaaaaaaaaaa2').view, null);
});

test('HTTP: no key → 401; a real key → MCP answers; an unknown or revoked key → 401; every call logged', async () => {
  const good = `pcp_${'g'.repeat(32)}`;
  const logged = [];
  const keep = db.query;
  let revoked = false;
  A._active.clear();
  db.query = async (sql, params = []) => {
    if (/SELECT id, brand_id FROM brain_api_keys WHERE id = \$1 AND revoked_at IS NULL/.test(sql)) return { rows: params[0] === 3 && !revoked ? [{ id: 3, brand_id: 'particle' }] : [] };
    if (/UPDATE brain_api_keys SET revoked_at/.test(sql)) { revoked = true; return { rows: [{ id: 3 }] }; }
    if (/SELECT sheet_jpeg/.test(sql)) return { rows: params[0] === 'facecream' ? [{ bytes: Buffer.from('JPEGBYTES'), label: 'Face Cream' }] : [] };
    if (/SELECT id, label, brand_id, key_hash FROM brain_api_keys/.test(sql)) {
      return { rows: params[0] === A.hashKey(good) ? [{ id: 3, label: 'Brain', brand_id: 'particle', key_hash: A.hashKey(good) }] : [] };
    }
    if (/INSERT INTO brain_api_log/.test(sql)) logged.push(params);
    return { rows: [] };
  };
  const app = express();
  app.use(express.json());
  app.use('/api/brain', require('../src/routes/brain'));
  const server = http.createServer(app);
  await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}/api/brain`;
  try {
    const noKey = await fetch(`${base}/v1/products`);
    assert.equal(noKey.status, 401);
    const wrong = await fetch(`${base}/mcp`, { method: 'POST', headers: { Authorization: `Bearer pcp_${'w'.repeat(32)}`, 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(wrong.status, 401);
    const init = await fetch(`${base}/mcp`, { method: 'POST', headers: { Authorization: `Bearer ${good}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }) });
    assert.equal(init.status, 200);
    assert.equal((await init.json()).result.serverInfo.name, 'particle-cp');
    const note = await fetch(`${base}/mcp`, { method: 'POST', headers: { Authorization: `Bearer ${good}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) });
    assert.equal(note.status, 202);
    assert.equal((await fetch(`${base}/mcp`, { headers: { Authorization: `Bearer ${good}` } })).status, 405);
    const pic = await fetch(`${base}/f/cutout/facecream?k=3&s=x`);
    assert.equal(pic.status, 403);                                                  // a made-up signature
    const sheetUrl = Lk.productImageUrl('sheet', 'facecream', 3).replace(/^https?:\/\/[^/]+\/api\/brain/, base);
    const sheet = await fetch(sheetUrl);
    assert.equal(sheet.status, 200);
    assert.equal(await sheet.text(), 'JPEGBYTES');
    assert.equal(sheet.headers.get('cache-control'), 'no-cache');                  // always the picture as it is now
    assert.equal(await A.revokeKey(3, { name: 'Tomer' }), true);
    assert.equal((await fetch(sheetUrl)).status, 403);                              // revoked → its links stop at once
    await new Promise(r => setTimeout(r, 20));
    assert.ok(logged.some(p => p[2] === 'auth' && p[4] === 401));
  } finally {
    server.close();
    db.query = keep;
  }
});
