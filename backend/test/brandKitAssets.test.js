// 29 Nov 2026 — the brand kit's assets: Dropbox links indexed, sorted into tabs, matched to products, previewed and
// downloaded (one file or a .zip of many).
//   cd backend && node --test test/brandKitAssets.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { PassThrough } = require('stream');

test('Files are sorted: kind, ready-to-use vs working files, a readable folder group, tags', () => {
  const { classify } = require('../src/lib/studio/brandAssets');
  const logo = classify('/SVG/NEW Particle Logo White - Transparent Background.svg', 'NEW Particle Logo White - Transparent Background.svg');
  assert.equal(logo.kind, 'vector');
  assert.equal(logo.ready, true);
  assert.equal(logo.group, '');                                   // the SVG / PNG / PDF folders are dropped
  assert.deepEqual(logo.tags, ['White', 'Transparent']);
  const cta = classify('/3_TV/CTA/Render/Face Cream/FaceCream_CTA_9x16_v2.mp4', 'FaceCream_CTA_9x16_v2.mp4');
  assert.equal(cta.kind, 'video');
  assert.equal(cta.ready, true);
  assert.equal(cta.group, 'TV › CTA › Render › Face Cream');
  assert.deepEqual(cta.tags, ['9x16']);
  const aep = classify('/3_TV/Bottom Bar Animation/03. AE/Footer Animation.aep', 'Footer Animation.aep');
  assert.equal(aep.kind, 'project');
  assert.equal(aep.ready, false);
  assert.equal(aep.group, 'TV › Bottom Bar Animation › AE');
  assert.equal(classify('/Products/Face Cream/tex/label.png', 'label.png').ready, false);          // textures
  assert.equal(classify('/Products/Shampoo/Old (Bagus)/a.png', 'a.png').ready, false);             // old versions
  assert.equal(classify('/Logo Animation InOut/02_Assets/03_Fonts/Sofia sans/SofiaSans-Bold.ttf', 'SofiaSans-Bold.ttf').kind, 'font');
  assert.equal(classify('/x/render.exr', 'render.exr').kind, '3d');
  // Live data, 29 Nov: a "9x16" folder kept its name; texture / C4D folders are working files
  assert.equal(classify('/9x16/BIO_FC_CTA_9x16_V1.mp4', 'BIO_FC_CTA_9x16_V1.mp4').group, '9x16');
  assert.equal(classify('/Bundles/Essential Bundle/Face Mask/Face Mask C4D/face mask tex/si-1.png', 'si-1.png').ready, false);
  assert.equal(classify('/Products/Face Cream/Face Cream C4D/render.png', 'render.png').ready, false);
  assert.equal(classify('/Products/Face Cream/01_12.png', '01_12.png').ready, true);
  assert.equal(classify('/Products/Texas Edition/a.png', 'a.png').ready, true);
});

test('Junk never reaches the index: After Effects auto-saves, render queues, logs, Finder files', () => {
  const { skipDir, skipFile } = require('../src/lib/studio/brandAssets');
  assert.equal(skipDir('/a/Adobe After Effects Auto-Save', 'Adobe After Effects Auto-Save'), true);
  assert.equal(skipDir('/a/CTA (converted).aep_AME', 'CTA (converted).aep_AME'), true);
  assert.equal(skipDir('/a/CTA.aep Logs', 'CTA.aep Logs'), true);
  assert.equal(skipDir('/a/Catalog', 'Catalog'), false);
  assert.equal(skipDir('/a/Render', 'Render'), false);
  for (const n of ['.DS_Store', 'Icon\r', 'x.pek', 'x.cfa', 'Testemonial graphicsReport.txt', 'CTA auto-save 3.aep']) assert.equal(skipFile(n), true, n);
  for (const n of ['logo.png', 'CTA.aep', 'Particle_LUT.cube']) assert.equal(skipFile(n), false, n);
});

test('Products are matched from folders (aliases, accents, partial names) and file names', () => {
  const { productOf, productIndex } = require('../src/lib/studio/brandAssets');
  const idx = productIndex([{ name: 'Face Cream', color: '#e2445c' }, { name: 'Anti Gray Serum', color: '#a25ddc' }, { name: 'Gravité', color: '#579bfc' },
    { name: 'Face Wash Cleanser', color: '#00c875' }, { name: 'Instant Eye Firming Cream', color: '#ff7a00' }]);
  assert.equal(productOf('/Products/Anti-Gray Serum/front.png', 'front.png', idx).name, 'Anti Gray Serum');
  assert.equal(productOf('/3_TV/CTA/Render/AGS/a.mp4', 'a.mp4', idx).name, 'Anti Gray Serum');
  assert.equal(productOf('/3_TV/CTA/Render/IEFC/a.mp4', 'a.mp4', idx).name, 'Instant Eye Firming Cream');
  assert.equal(productOf('/Products/Gravite/g.png', 'g.png', idx).name, 'Gravité');
  assert.equal(productOf('/Products/Face Wash/w.png', 'w.png', idx).name, 'Face Wash Cleanser');
  assert.deepEqual(productOf("/Bundles/Golfer's Bundle/b.png", 'b.png', idx), { name: "Golfer's Bundle", color: null });
  assert.equal(productOf('/02_Marketing/CTA/IMAGES/Particle_FaceCream_9x16.png', 'Particle_FaceCream_9x16.png', idx).name, 'Face Cream');
  assert.equal(productOf('/Backgrounds/blue.jpg', 'blue.jpg', idx), null);
});

test('Fonts read their family and style from the file name', () => {
  const { fontInfo } = require('../src/lib/studio/brandAssets');
  assert.deepEqual(fontInfo('NeueHaasGrotDisp-55Roman.otf'), { family: 'Neue Haas Grotesk Display', style: 'Roman' });
  assert.deepEqual(fontInfo('SofiaSans-SemiBoldItalic.ttf'), { family: 'Sofia Sans', style: 'Semi Bold Italic' });
  assert.deepEqual(fontInfo('SofiaSansExtraCondensed-VariableFont_wght.ttf'), { family: 'Sofia Sans Extra Condensed', style: 'Variable' });
  assert.deepEqual(fontInfo('helvetica-rounded-bold-5871d05ead8de.otf'), { family: 'Helvetica', style: 'Rounded Bold' });
  assert.deepEqual(fontInfo('Helvetica.ttf'), { family: 'Helvetica', style: 'Regular' });
});

test('A font named "24462414922.ttf" is named from inside the file (its OpenType name table)', () => {
  const { fontNames } = require('../src/lib/studio/brandAssets');
  // A minimal font: one table ("name") with Windows UTF-16 family + style, and a Mac family that must lose to it
  const utf16 = (t) => { const b = Buffer.from(t, 'utf16le'); b.swap16(); return b; };
  const strs = [utf16('Roboto'), utf16('Bold'), Buffer.from('Roboto Mac', 'latin1')];
  const recs = [[3, 1, 0x409, 1, strs[0]], [3, 1, 0x409, 2, strs[1]], [1, 0, 0, 1, strs[2]]];
  const nameHead = Buffer.alloc(6 + recs.length * 12);
  nameHead.writeUInt16BE(0, 0); nameHead.writeUInt16BE(recs.length, 2); nameHead.writeUInt16BE(nameHead.length, 4);
  let off = 0;
  recs.forEach(([pl, enc, lang, id, str], i) => {
    const r = 6 + i * 12;
    [pl, enc, lang, id, str.length, off].forEach((v, k) => nameHead.writeUInt16BE(v, r + k * 2));
    off += str.length;
  });
  const nameTable = Buffer.concat([nameHead, ...strs]);
  const head = Buffer.alloc(12 + 16);
  head.writeUInt32BE(0x00010000, 0); head.writeUInt16BE(1, 4);
  head.write('name', 12, 'latin1'); head.writeUInt32BE(28, 20); head.writeUInt32BE(nameTable.length, 24);
  assert.deepEqual(fontNames(Buffer.concat([head, nameTable])), { family: 'Roboto', style: 'Bold' });
  assert.equal(fontNames(Buffer.from('not a font at all')), null);
  assert.equal(fontNames(null), null);
});

test('Only Dropbox shared-folder links are taken, in one canonical form', () => {
  const { cleanSourceUrl, sourceIdOf } = require('../src/lib/studio/brandAssets');
  const a = cleanSourceUrl('https://www.dropbox.com/scl/fo/abc123/XYZ?rlkey=k1&dl=0');
  assert.equal(a, 'https://www.dropbox.com/scl/fo/abc123/XYZ?rlkey=k1&dl=0');
  assert.equal(cleanSourceUrl('https://dropbox.com/scl/fo/abc123/XYZ?rlkey=k1&dl=1&st=zz'), a);
  assert.equal(sourceIdOf('https://dropbox.com/scl/fo/abc123/XYZ?rlkey=k1&dl=1'), sourceIdOf(a));
  assert.equal(cleanSourceUrl('http://www.dropbox.com/scl/fo/abc/XYZ?rlkey=k'), '');
  assert.equal(cleanSourceUrl('https://www.dropbox.com/scl/fi/abc/file.png?rlkey=k'), '');     // a file link, not a folder
  assert.equal(cleanSourceUrl('https://evil.example/scl/fo/abc'), '');
  const { cleanKit } = require('../src/lib/studio/brandKit');
  const k = cleanKit({ sources: [{ url: a, title: 'Logos', section: 'logos' }, { url: a, title: 'dupe' }, { url: 'https://x.y/z', title: 'bad' }, { url: 'https://www.dropbox.com/sh/q/w', section: 'nope' }] });
  assert.deepEqual(k.sources.map(s => [s.title, s.section]), [['Logos', 'logos'], ['Dropbox folder', 'other']]);
  assert.equal(k.guide, null);                                                   // no guide saved → the page uses the brand book defaults
});

test('The brand book guide: colours must be #hex, links https, and the defaults carry the brand book', () => {
  const { cleanGuide, DEFAULT_GUIDE } = require('../src/lib/studio/brandKit');
  const g = cleanGuide({ palette: [{ name: 'Navy', hex: '#030B2E', role: 'primary' }, { name: 'Bad', hex: 'navy' }], typefaces: [{ name: 'Roboto', link: 'javascript:alert(1)' }], brandbook: { url: 'https://drive.google.com/file/d/x/view', updated: 'yesterday' } });
  assert.deepEqual(g.palette.map(c => c.hex), ['#030b2e']);
  assert.equal(g.typefaces[0].link, '');
  assert.equal(g.brandbook.url, 'https://drive.google.com/file/d/x/view');
  assert.equal(g.brandbook.updated, '');
  assert.deepEqual(DEFAULT_GUIDE.palette.slice(0, 2).map(c => c.hex), ['#030b2e', '#0808f8']);
  assert.ok(DEFAULT_GUIDE.typefaces.some(t => t.name === 'Neue Haas Grotesk Display'));
});

test('Brand token: verifies, expires, and can’t be forged', () => {
  const { brandToken, verifyToken } = require('../src/lib/studio/brandAssets');
  const { token } = brandToken('particle');
  assert.deepEqual(verifyToken(token), { brandId: 'particle' });
  const [body] = token.split('.');
  assert.equal(verifyToken(`${body}.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`), null);
  const forged = Buffer.from(JSON.stringify({ b: 'other', e: Date.now() + 1e6 })).toString('base64url');
  assert.equal(verifyToken(`${forged}.${token.split('.')[1]}`), null);
  const old = brandToken('particle', Date.now() - 13 * 3600 * 1000).token;
  assert.equal(verifyToken(old), null);
});

test('Walking a shared folder: every level, junk folders pruned', async () => {
  const dbx = require('../src/lib/creative/providers/dropbox');
  const { skipDir } = require('../src/lib/studio/brandAssets');
  const tree = {
    '': [{ '.tag': 'folder', name: 'SVG' }, { '.tag': 'folder', name: 'Adobe After Effects Auto-Save' }, { '.tag': 'file', name: 'all.zip', size: 10 }],
    '/SVG': [{ '.tag': 'file', name: 'a.svg', size: 1 }, { '.tag': 'folder', name: 'deep' }],
    '/SVG/deep': [{ '.tag': 'file', name: 'b.svg', size: 2 }],
    '/Adobe After Effects Auto-Save': [{ '.tag': 'file', name: 'x.aep', size: 3 }],
  };
  const keep = global.fetch;
  dbx._setTokenSource(async () => 'test-token');
  const asked = [];
  global.fetch = async (url, opts) => {
    const body = JSON.parse(opts.body);
    asked.push(body.path);
    return new Response(JSON.stringify({ entries: tree[body.path] || [], has_more: false }), { status: 200 });
  };
  try {
    const { files, folders } = await dbx.walkSharedFolder('https://www.dropbox.com/scl/fo/x/y?rlkey=z&dl=0', { skipDir });
    assert.deepEqual(files.map(f => f.path).sort(), ['/SVG/a.svg', '/SVG/deep/b.svg', '/all.zip']);
    assert.equal(folders, 2);
    assert.ok(!asked.includes('/Adobe After Effects Auto-Save'));
  } finally {
    global.fetch = keep;
    dbx._setTokenSource(null);
  }
});

test('Zip: a valid archive (names, contents, CRCs) that any unzip tool reads; duplicate names get (2)', async () => {
  const { ZipWriter, crc32, jsCrc32 } = require('../src/lib/studio/zipStream');
  const sample = Buffer.from('PARTICLE '.repeat(5000));
  assert.equal(crc32(sample, 0), jsCrc32(sample, 0));
  const out = new PassThrough();
  const chunks = [];
  out.on('data', c => chunks.push(c));
  const zip = new ZipWriter(out);
  await zip.add('Logos/logo.svg', [Buffer.from('<svg/>')]);
  await zip.add('Logos/logo.svg', [Buffer.from('<svg id="2"/>')]);
  await zip.add('3D Models/Gravité.png', [sample.subarray(0, 20000), sample.subarray(20000)]);
  await zip.finish();
  out.end();
  const unzipper = require('unzipper');
  const dir = await unzipper.Open.buffer(Buffer.concat(chunks));
  const byName = Object.fromEntries(await Promise.all(dir.files.map(async f => [f.path, (await f.buffer()).toString()])));
  assert.deepEqual(Object.keys(byName).sort(), ['3D Models/Gravité.png', 'Logos/logo (2).svg', 'Logos/logo.svg']);
  assert.equal(byName['Logos/logo (2).svg'], '<svg id="2"/>');
  assert.equal(byName['3D Models/Gravité.png'], sample.toString());
});

test('Zip names keep the folders that tell files apart and drop the ones they all share', () => {
  const { zipNames } = require('../src/lib/studio/brandAssets');
  assert.deepEqual(zipNames([{ title: '3D Models', path: '/Products/Face Cream/a.png' }, { title: '3D Models', path: '/Products/Gravite/b.png' }]), ['Face Cream/a.png', 'Gravite/b.png']);
  assert.deepEqual(zipNames([{ title: 'Logos', path: '/SVG/a.svg' }, { title: 'Motion', path: '/CTA/b.mp4' }]), ['Logos/SVG/a.svg', 'Motion/CTA/b.mp4']);
  assert.deepEqual(zipNames([{ title: 'Logos', path: '/SVG/a.svg' }]), ['a.svg']);
});

test('Access: the creative team browses and downloads the kit; only the studio refreshes it or replaces the pages', () => {
  const { creativeMay } = require('../src/middleware/auth');
  assert.equal(creativeMay('GET', '/api/studio/brand-kit/assets'), true);
  assert.equal(creativeMay('POST', '/api/studio/brand-kit/zip'), true);
  assert.equal(creativeMay('POST', '/api/studio/brand-kit/reindex'), false);
  assert.equal(creativeMay('PUT', '/api/studio/brand-kit/pages'), false);
  const A = require('../src/lib/activity');
  assert.equal(A.labelFor('POST', '/api/studio/brand-kit/reindex').label, 'Refreshed the brand kit from Dropbox');
  assert.equal(A.labelFor('PUT', '/api/studio/brand-kit/pages').label, 'Updated the brand book pages');
});
