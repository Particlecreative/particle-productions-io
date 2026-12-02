// The script start box (2 Dec 2026): what was typed or dropped, Fountain / Final Draft, DOCX pictures → frames,
// the preview's scene edits, the title and production guesses, Claude writing (stubbed — no paid calls).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const { pathToFileURL } = require('url');

const { parseFountain, parseFdx } = require('../src/lib/scriptCreate/screenplay');
const { analyze, anchorImages, driveViewLink } = require('../src/lib/scriptCreate/analyze');
const writer = require('../src/lib/scriptCreate/writer');
const { itemIdFrom, shapeBrief } = require('../src/lib/scriptCreate/mondayBrief');
const jobs = require('../src/lib/scriptCreate/jobs');
const core = require('../src/lib/scriptImportCore');

const logic = () => import(pathToFileURL(path.join(__dirname, '../../src/components/scripts/create/logic.js')).href);

/** A stand-in Anthropic client: answers every request with `answer` (JSON) and records what was asked. */
function stubClient(answer) {
  const calls = [];
  return {
    calls,
    beta: { messages: { stream: (params) => { calls.push(params); return { finalMessage: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(answer) }] }) }; } } },
  };
}

// ── What's in the box ────────────────────────────────────────────────────────
test('detect: a brief, a script, links, a file', async () => {
  const L = await logic();
  assert.equal(L.detectInput({ text: '' }).action, null);
  assert.equal(L.detectInput({ file: { name: 'Gravite 30s.docx' } }).kind, 'file');
  assert.equal(L.detectInput({ file: { name: 'x.fdx' } }).label, 'Final Draft file');
  const brief = L.detectInput({ text: 'A 30 second Gravité spot: a guy keeps getting compliments at a wedding. Funny, warm.' });
  assert.deepEqual([brief.kind, brief.action], ['brief', 'brief']);
  const script = L.detectInput({ text: 'SCENE 1 — INT. BATHROOM - DAY\nA man looks in the mirror.\nVO: Tired skin?\nSCENE 2 — INT. KITCHEN\nSUPER: Face Cream\nVO: Meet Face Cream.' });
  assert.deepEqual([script.kind, script.action], ['script', 'import']);
  const v = L.detectInput({ text: 'V1\nMIKE: Hey.\nSARAH: Hi.\nV2\nMIKE: Hello.\nSARAH: Oh hi.' });
  assert.equal(v.kind, 'script', 'V1 / V2 and speaker labels read as a script');
  assert.equal(L.detectInput({ text: 'https://docs.google.com/document/d/abc123/edit' }).kind, 'gdoc');
  assert.equal(L.detectInput({ text: 'https://docs.google.com/presentation/d/abc123/edit' }).kind, 'gslides');
  const mon = L.detectInput({ text: 'https://acme.monday.com/boards/111/pulses/2222222222' });
  assert.deepEqual([mon.kind, mon.action, mon.itemId], ['monday', 'brief', '2222222222']);
  assert.equal(L.detectInput({ text: 'https://claude.ai/artifact/abc' }).kind, 'claude');
  assert.equal(L.detectInput({ text: 'https://example.com/page' }).action, null);
});

// ── Titles, product, length, production ─────────────────────────────────────
test('title from a file name, from pasted text', async () => {
  const L = await logic();
  assert.equal(L.titleFromFileName('Gravite_TV_30s_v3_FINAL (1).docx'), 'Gravite TV 30s v3');
  assert.equal(L.titleFromFileName('Copy of NeoRoot - Hair Story.pdf'), 'NeoRoot — Hair Story');
  assert.equal(L.titleFromText('The Compliment\nSCENE 1\nA man walks in.'), 'The Compliment');
  assert.equal(L.titleFromText('SCENE 1 — INT. BATHROOM\nA man.'), '');
  assert.equal(L.titleFromText('VO: Your skin is tired.'), '');
});

test('guess product, length and production', async () => {
  const L = await logic();
  assert.equal(L.guessProduct('new gravite spot for TV'), 'Gravité');
  assert.equal(L.guessProduct('Gravité Deodorant summer push'), 'Gravité Deodorant', 'the longer name wins');
  assert.equal(L.guessProduct('a nice day'), '');
  assert.equal(L.guessLength('a 60-second spot'), 60);
  assert.equal(L.guessLength('cut a :15'), 15);
  assert.equal(L.guessLength('about 45 seconds'), 30, 'nearest of 15/30/60/90 (ties go to the shorter)');
  assert.equal(L.guessLength('no length here'), null);
  const prods = [
    { id: 'PRD26-09', project_name: 'Particle Gravité Full Production Campaign', product_type: ['Gravité'], stage: 'Completed', planned_start: '2026-05-01' },
    { id: 'PRD26-14', project_name: 'Particle Gravité June Main Production', product_type: ['Gravité'], stage: 'Pending', planned_start: '2026-06-01' },
    { id: 'PRD26-11', project_name: 'Particle Face Cream July Campaign', product_type: ['Face Cream'], stage: 'Pending', planned_start: '2026-07-01' },
  ];
  assert.equal(L.guessProduction('Gravité June TV 30s', prods)?.id, 'PRD26-14');
  assert.equal(L.guessProduction('Face Cream — The Mirror', prods)?.id, 'PRD26-11');
  assert.equal(L.guessProduction('Something else entirely', prods), null);
  assert.equal(L.guessProduction('', prods), null);
});

// ── The preview's edits ─────────────────────────────────────────────────────
test('merge, split, move text, reorder, delete', async () => {
  const L = await logic();
  const d = L.toDraft([
    { id: 'a', location: 'INT. BATHROOM', what_we_see: 'Mirror.<br>He frowns.', what_we_hear: 'VO: Tired &amp; dull?', duration: '4s', images: [{ id: 'i1' }] },
    { id: 'b', location: '', what_we_see: 'Jar close-up.', what_we_hear: 'VO: Meet Face Cream.', duration: '3s', images: [{ id: 'i2' }] },
    { id: 'c', location: 'EXT. STREET', what_we_see: 'He walks.', what_we_hear: '', duration: '' },
  ]);
  assert.equal(d[0].see, 'Mirror.\nHe frowns.');
  assert.equal(d[0].hear, 'VO: Tired & dull?');

  const m = L.mergeWithNext(d, 0);
  assert.equal(m.length, 2);
  assert.deepEqual([m[0].location, m[0].see, m[0].hear, m[0].duration], ['INT. BATHROOM', 'Mirror.\nHe frowns.\nJar close-up.', 'VO: Tired & dull?\nVO: Meet Face Cream.', '7s']);
  assert.deepEqual(m[0].images.map((x) => x.id), ['i1', 'i2']);
  assert.equal(L.mergeWithNext(d, 2), d, 'the last scene has nothing to merge with');

  const s = L.splitScene(d, 0);
  assert.deepEqual([s.length, s[0].see, s[1].see, s[1].location], [4, 'Mirror.', 'He frowns.', 'INT. BATHROOM']);
  const sc = L.splitScene(d, 0, { field: 'see', at: 'Mirror.'.length });
  assert.deepEqual([sc[0].see, sc[1].see, sc[0].hear, sc[1].hear], ['Mirror.', 'He frowns.', 'VO: Tired & dull?', '']);

  const mv = L.moveText(d, 0, 'see', { start: 0, end: 'Mirror.'.length });
  assert.deepEqual([mv[0].see, mv[0].hear], ['He frowns.', 'VO: Tired & dull?\nMirror.']);
  const all = L.moveText(d, 1, 'hear');
  assert.deepEqual([all[1].see, all[1].hear], ['Jar close-up.\nVO: Meet Face Cream.', '']);

  assert.deepEqual(L.moveScene(d, 2, 0).map((x) => x.id), ['c', 'a', 'b']);
  assert.deepEqual(L.removeScene(d, 1).map((x) => x.id), ['a', 'c']);
  assert.equal(L.totalSeconds(d.slice(0, 2)), 7);
  assert.equal(L.totalSeconds(d), null);

  const out = L.fromDraft(d);
  assert.equal(out[0].what_we_see, 'Mirror.<br>He frowns.');
  assert.equal(out[0].what_we_hear, 'VO: Tired &amp; dull?', 'back to the app’s HTML, escaped');
  assert.deepEqual(out.map((x) => x.order), [0, 1, 2]);
  assert.equal(L.fromDraft([{ id: 'x', location: ' ', see: '', hear: '', images: [] }]).length, 0, 'empty scenes are dropped');
});

// ── Fountain and Final Draft ────────────────────────────────────────────────
test('Fountain: title page, headings, action, character + dialogue, notes and transitions left out', () => {
  const src = [
    'Title: The Compliment',
    'Credit: Written by',
    'Author: Studio',
    '',
    'INT. WEDDING HALL - NIGHT',
    '',
    'MIKE (30s) straightens his tie. *Everyone* turns. [[make it slow-mo]]',
    '',
    'SARAH',
    '(whispering)',
    'Is that the guy with the skin?',
    '',
    'MIKE (V.O.)',
    'It’s the cream.',
    '',
    'CUT TO:',
    '',
    '.CLOSE ON THE JAR',
    '',
    '>SUPER: PARTICLE FACE CREAM<',
    '',
    '~La la la',
  ].join('\n');
  const { title, scenes } = parseFountain(src);
  assert.equal(title, 'The Compliment');
  assert.equal(scenes.length, 2);
  assert.equal(scenes[0].location, 'INT. WEDDING HALL - NIGHT');
  assert.equal(scenes[0].what_we_see, 'MIKE (30s) straightens his tie. Everyone turns.');
  assert.equal(scenes[0].what_we_hear, 'SARAH: (whispering) Is that the guy with the skin?<br>MIKE (V.O.): It’s the cream.');
  assert.equal(scenes[1].location, 'CLOSE ON THE JAR');
  assert.equal(scenes[1].what_we_see, 'SUPER: PARTICLE FACE CREAM');
  assert.equal(scenes[1].what_we_hear, '♪ La la la');
});

test('Fountain without headings is one scene; HTML is escaped', () => {
  const { title, scenes } = parseFountain('A man & his mirror.\n\nVO\nYou look <tired>.');
  assert.equal(title, '');
  assert.deepEqual(scenes, [{ location: '', what_we_see: 'A man &amp; his mirror.', what_we_hear: 'VO: You look &lt;tired&gt;.', duration: '' }]);
});

test('Final Draft: paragraphs by type, title page, styled text runs, dual dialogue', () => {
  const fdx = `<?xml version="1.0" encoding="UTF-8"?>
<FinalDraft DocumentType="Script" Template="No" Version="5">
<Content>
  <Paragraph Type="Scene Heading"><SceneProperties Length="1"/><Text>INT. BATHROOM - DAY</Text></Paragraph>
  <Paragraph Type="Action"><Text>A man looks in the </Text><Text Style="Bold">mirror</Text><Text>.</Text></Paragraph>
  <Paragraph Type="Character"><Text>MIKE</Text></Paragraph>
  <Paragraph Type="Parenthetical"><Text>(to himself)</Text></Paragraph>
  <Paragraph Type="Dialogue"><Text>Not again &amp; again.</Text></Paragraph>
  <Paragraph Type="Transition"><Text>CUT TO:</Text></Paragraph>
  <Paragraph Type="Scene Heading"><Text>EXT. STREET - DAY</Text></Paragraph>
  <DualDialogue>
    <Paragraph Type="Character"><Text>SARAH</Text></Paragraph>
    <Paragraph Type="Dialogue"><Text>Wow.</Text></Paragraph>
    <Paragraph Type="Character"><Text>MIKE</Text></Paragraph>
    <Paragraph Type="Dialogue"><Text>Thanks.</Text></Paragraph>
  </DualDialogue>
  <Paragraph Type="Shot"><Text>CLOSE ON THE JAR</Text></Paragraph>
</Content>
<TitlePage><Content><Paragraph Type="Title"><Text/></Paragraph><Paragraph Type="Title"><Text>Mirror, Mirror</Text></Paragraph></Content></TitlePage>
</FinalDraft>`;
  const { title, scenes } = parseFdx(fdx);
  assert.equal(title, 'Mirror, Mirror');
  assert.equal(scenes.length, 2);
  assert.deepEqual(scenes[0], { location: 'INT. BATHROOM - DAY', what_we_see: 'A man looks in the mirror.', what_we_hear: 'MIKE: (to himself) Not again &amp; again.', duration: '' });
  assert.deepEqual([scenes[1].what_we_see, scenes[1].what_we_hear], ['CLOSE ON THE JAR', 'SARAH: Wow.<br>MIKE: Thanks.']);
  assert.throws(() => parseFdx('<html></html>'), /Final Draft/);
});

// ── DOCX pictures → frames ──────────────────────────────────────────────────
test('pictures anchor to their table row, else the next text, else the text before', () => {
  const lines = [{ text: 'h' }, { text: 'a' }, { text: 'pic cell', table: 1, row: 2, col: 1 }, { text: 'sound', table: 1, row: 2, col: 2 }, { text: 'z' }];
  const lineScene = [-1, 0, -1, 1, 2];
  assert.deepEqual(anchorImages([
    { src: 'x', at: 0 },                       // before the heading → the first text after it
    { src: 'y', at: 2, table: 1, row: 2 },     // in a row whose sound cell is in scene 1
    { src: 'z', at: 5 },                       // at the very end → the text before
  ], lines, lineScene), [0, 1, 2]);
  assert.deepEqual(anchorImages([{ src: 'q', at: 0 }], [{ text: 'a' }], [-1]), [-1]);
});

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xFFFFFFFF; for (const x of b) c = CRC[(c ^ x) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
/** A tiny store-only zip — enough for mammoth to read a hand-made .docx. */
function zip(files) {
  const parts = []; const central = []; let off = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content);
    const n = Buffer.from(name); const crc = crc32(data);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt32LE(crc, 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26);
    parts.push(h, n, data);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(off, 42);
    central.push(c, n); off += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(central);
  const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(central.length / 2, 8); e.writeUInt16LE(central.length / 2, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, e]);
}
const pic = (id) => `<w:r><w:drawing><wp:inline><wp:extent cx="100" cy="100"/><wp:docPr id="${id}" name="Picture ${id}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="p"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rImg${id}"/></pic:blipFill><pic:spPr/></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
const para = (inner) => `<w:p>${inner}</w:p>`;
const run = (t) => `<w:r><w:t xml:space="preserve">${t}</w:t></w:r>`;
function docx() {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), require("crypto").randomBytes(3000)]);
  const body = [
    para(run('SCENE 1 - INT. BATHROOM')),
    para(pic(1)),
    para(run('A man looks in the mirror.')),
    para(run('VO: Tired skin?')),
    para(run('SCENE 2 - INT. KITCHEN')),
    para(pic(2) + run('He smiles.')),
    para(run('VO: Meet Face Cream.')),
  ].join('');
  return zip({
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    '_rels/.rels': '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    'word/_rels/document.xml.rels': '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/><Relationship Id="rImg2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image2.png"/></Relationships>',
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body}</w:body></w:document>`,
    'word/media/image1.png': png,
    'word/media/image2.png': png,
  });
}

test('a DOCX: Claude splits the lines (stubbed), its pictures land in their scenes, the original is kept on Drive', async () => {
  const client = stubClient({ scenes: [
    { location: 'INT. BATHROOM', duration: '', see: [2], hear: [3] },
    { location: 'INT. KITCHEN', duration: '', see: [5], hear: [6] },
  ] });
  const uploads = [];
  const deps = {
    client,
    upload: async ({ name, subfolder }) => { uploads.push({ name, subfolder }); return `https://drive.google.com/thumbnail?id=F${uploads.length}&sz=w2000`; },
    importScenes: async () => { throw new Error('not used for a docx'); },
  };
  const out = await analyze({ fileBase64: docx().toString('base64'), fileName: 'Face Cream 30s.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }, { deps });
  assert.match(client.calls[0].messages[0].content, /1: SCENE 1 - INT\. BATHROOM\n2: A man looks in the mirror\./);
  assert.equal(out.format, 'docx');
  assert.deepEqual(out.scenes.map((s) => [s.location, s.what_we_see, s.what_we_hear]), [
    ['INT. BATHROOM', 'A man looks in the mirror.', 'VO: Tired skin?'],
    ['INT. KITCHEN', 'He smiles.', 'VO: Meet Face Cream.'],
  ]);
  assert.deepEqual(out.scenes.map((s) => s.images.map((i) => [i.name, i.source])), [[['Picture 1', 'import']], [['Picture 2', 'import']]]);
  assert.ok(out.scenes[0].images[0].url.startsWith('https://drive.google.com/thumbnail?id='));
  assert.ok(uploads.some((u) => u.subfolder === 'Scripts/Source files' && u.name === 'Face Cream 30s.docx'));
  assert.equal(uploads.filter((u) => u.subfolder === 'Scripts/Imported Pictures').length, 2);
  assert.equal(out.source_file.name, 'Face Cream 30s.docx');
  assert.match(out.source_file.url, /^https:\/\/drive\.google\.com\/file\/d\/F\d+\/view$/);
  assert.match(out.notes.join(' '), /2 pictures from the document became frames/);
});

test('Drive down: the import still works, pictures and the original are skipped, with a note', async () => {
  const client = stubClient({ scenes: [{ location: '', duration: '', see: [2, 5], hear: [3, 6] }] });
  const deps = { client, upload: async () => { throw new Error('Google Drive not connected'); } };
  const out = await analyze({ fileBase64: docx().toString('base64'), fileName: 'x.docx' }, { deps });
  assert.equal(out.scenes.length, 1);
  assert.equal(out.scenes[0].images.length, 0);
  assert.equal(out.source_file, null);
  assert.match(out.notes.join(' '), /Google Drive isn’t connected/);
});

test('analyze: Fountain locally, text and links through the old import, .doc refused kindly', async () => {
  const calls = [];
  const deps = {
    upload: async () => 'https://drive.google.com/thumbnail?id=S1&sz=w2000',
    importScenes: async (body) => { calls.push(body); return { scenes: core.ensureScenes([{ location: 'L', what_we_see: 'see' }]) }; },
    docTitle: async () => 'Gravité — Wedding v2',
  };
  const f = await analyze({ fileBase64: Buffer.from('Title: Jar Day\n\nINT. BATHROOM - DAY\n\nHe opens the jar.').toString('base64'), fileName: 'jar.fountain' }, { deps });
  assert.deepEqual([f.format, f.title, f.scenes[0].location, f.source_file.url], ['fountain', 'Jar Day', 'INT. BATHROOM - DAY', 'https://drive.google.com/file/d/S1/view']);
  assert.equal(calls.length, 0, 'no AI for Fountain');

  const t = await analyze({ text: 'SCENE 1\nVO: hi\nSCENE 2\nVO: bye' }, { deps });
  assert.deepEqual([t.format, t.source_file, calls[0]], ['text', null, { text: 'SCENE 1\nVO: hi\nSCENE 2\nVO: bye' }]);

  const g = await analyze({ url: 'https://docs.google.com/document/d/AbC_123/edit' }, { deps });
  assert.deepEqual([g.format, g.title, g.source_file.url, g.source_file.mime], ['gdoc', 'Gravité — Wedding v2', 'https://docs.google.com/document/d/AbC_123/edit', 'application/vnd.google-apps.document']);

  await assert.rejects(analyze({ fileBase64: 'AAAA', fileName: 'old.doc' }, { deps }), (e) => e.expose && /\.docx/.test(e.message));
  await assert.rejects(analyze({}, { deps }), (e) => e.expose && e.status === 400);
});

test('analyze: a PDF goes to Claude as a document (stubbed); the page it read is used for pictures, then dropped', async () => {
  const client = stubClient({ title: 'The Mirror', scenes: [{ location: 'INT. BATHROOM', duration: '5s', what_we_see: 'A man.\nHe frowns.', what_we_hear: 'VO: Tired & dull?', page: 1 }] });
  const out = await analyze({ fileBase64: Buffer.from('%PDF-1.4 fake').toString('base64'), fileName: 'mirror.pdf', mimeType: 'application/pdf' }, { deps: { client, upload: async () => { throw new Error('no drive'); } } });
  assert.equal(client.calls[0].messages[0].content[0].type, 'document');
  assert.deepEqual([out.title, out.scenes[0].what_we_see, out.scenes[0].what_we_hear, out.scenes[0].duration], ['The Mirror', 'A man.<br>He frowns.', 'VO: Tired &amp; dull?', '5s']);
  assert.equal(out.scenes[0].page, undefined, 'the page number isn’t saved on the scene');
  assert.doesNotMatch(out.notes.join(' '), /aren’t brought over/);
});

test('driveViewLink turns the thumbnail link into an open link', () => {
  assert.equal(driveViewLink('https://drive.google.com/thumbnail?id=Ab-1_x&sz=w2000'), 'https://drive.google.com/file/d/Ab-1_x/view');
});

// ── Claude writing (stubbed) ────────────────────────────────────────────────
test('writeOptions: the prompt carries the choices; options come back as scenes in the app’s HTML', async () => {
  const client = stubClient({ options: [
    { title: 'The Compliment', hook: '“Did you do something?”', angle: 'Social proof', length_seconds: 30, why: 'Everyone wants to hear it.', scenes: [
      { location: 'INT. WEDDING - NIGHT', what_we_see: 'Heads turn.\nSUPER: Gravité', what_we_hear: 'SARAH: Did you do something?', duration: '5s' },
    ] },
    { title: 'Empty', hook: '', angle: '', length_seconds: 30, why: '', scenes: [] },
    { title: 'Mirror Talk', hook: 'Talk to yourself.', angle: 'Humor', length_seconds: 30, why: 'Funny.', scenes: [
      { location: 'INT. BATHROOM', what_we_see: 'He winks at himself.', what_we_hear: 'VO: You & you.', duration: '30s' },
    ] },
  ] });
  const out = await writer.writeOptions({ brief: 'Gravité at a wedding', product: 'Gravité', length: 30, angle: '', cta: 'Shop now', brand: 'particle', client });
  const req = client.calls[0];
  assert.equal(req.model, 'claude-opus-5-5');
  assert.equal(req.output_config.format.type, 'json_schema');
  assert.match(req.system, /3 genuinely different options/);
  assert.match(req.messages[0].content, /Product: Gravité\nLength: 30 seconds\nAngle: your call/);
  assert.match(req.messages[0].content, /Call to action: Shop now/);
  assert.equal(out.options.length, 2, 'an option without scenes is dropped');
  assert.equal(out.options[0].scenes[0].what_we_see, 'Heads turn.<br>SUPER: Gravité');
  assert.equal(out.options[1].scenes[0].what_we_hear, 'VO: You &amp; you.');
  await assert.rejects(writer.writeOptions({ brief: ' ', client }), (e) => e.expose);
});

test('writeVersion: the original goes in as plain text with the direction', async () => {
  const client = stubClient({ title: 'The Compliment 15', changes: 'Cut to 15s.', length_seconds: 15, scenes: [{ location: 'INT. WEDDING', what_we_see: 'Heads turn.', what_we_hear: 'VO: Gravité.', duration: '15s' }] });
  const script = { title: 'The Compliment', scenes: [{ location: 'INT. WEDDING', what_we_see: 'Heads<br>turn &amp; stare.', what_we_hear: 'VO: Hi.', duration: '5s' }] };
  const out = await writer.writeVersion({ script, direction: 'Shorter — 15 seconds', client });
  assert.match(client.calls[0].messages[0].content, /Scene 1 — INT\. WEDDING \(5s\)\nWE SEE: Heads\nturn & stare\.\nWE HEAR: VO: Hi\.\n\nDirection for the new version: Shorter — 15 seconds/);
  assert.deepEqual([out.title, out.changes, out.length_seconds, out.scenes.length], ['The Compliment 15', 'Cut to 15s.', 15, 1]);
  await assert.rejects(writer.writeVersion({ script, direction: '', client }), (e) => e.expose);
});

// ── Monday brief, source file, jobs ─────────────────────────────────────────
test('Monday: item id from a link; the brief from columns and the first update', () => {
  assert.equal(itemIdFrom('https://acme.monday.com/boards/111/pulses/2222222222'), '2222222222');
  assert.equal(itemIdFrom('https://acme.monday.com/boards/111/views/9?item_id=3333333'), '3333333');
  assert.equal(itemIdFrom('https://example.com/pulses/123456'), null);
  const b = shapeBrief({
    id: '42', name: 'Gravité Wedding 30s', url: 'https://acme.monday.com/boards/1/pulses/42', board: { name: 'Video Projects' }, group: { title: 'This week' },
    column_values: [
      { id: 'dropdown1', type: 'dropdown', text: 'Gravité, Face Cream', column: { title: 'Product' } },
      { id: 'person', type: 'people', text: 'Someone', column: { title: 'Owner' } },
      { id: 'status', type: 'status', text: 'Working on it', column: { title: 'Status' } },
      { id: 'long', type: 'long_text', text: 'Make it warm.', column: { title: 'Concept' } },
      { id: 'empty', type: 'text', text: '', column: { title: 'Notes' } },
    ],
    updates: [
      { text_body: 'Second note', created_at: '2026-11-02T10:00:00Z', creator: { name: 'B' } },
      { text_body: 'The brief: a guy at a wedding.', created_at: '2026-11-01T10:00:00Z', creator: { name: 'A' } },
    ],
  });
  assert.equal(b.product, 'Gravité');
  assert.deepEqual(b.fields.map((f) => f.title), ['Product', 'Concept']);
  assert.match(b.brief, /^Ticket: Gravité Wedding 30s\nProduct: Gravité, Face Cream\nConcept: Make it warm\.\n\nBrief \(first update, by A\):\nThe brief: a guy at a wedding\.$/);
});

test('source file: only an https Google link is kept', () => {
  const { cleanSourceFile } = require('../src/routes/scriptsCreate');
  assert.deepEqual(cleanSourceFile({ name: 'a.docx', url: 'https://drive.google.com/file/d/x/view', mime: 'm' }), { name: 'a.docx', url: 'https://drive.google.com/file/d/x/view', mime: 'm' });
  assert.equal(cleanSourceFile({ url: 'javascript:alert(1)' }), null);
  assert.equal(cleanSourceFile({ url: 'https://evil.example.com/x' }), null);
  assert.equal(cleanSourceFile(null), null);
});

test('jobs: only the owner sees a job; done and failed both report', async () => {
  const ok = jobs.start('u1', 'test', (j) => { j.stage = 'working on it'; return { n: 1 }; });
  const bad = jobs.start('u1', 'test', () => { throw Object.assign(new Error('Nope'), { expose: true }); });
  await new Promise((r) => setImmediate(r));
  assert.equal(jobs.get(ok.id, 'u2'), null);
  assert.deepEqual([jobs.view(jobs.get(ok.id, 'u1')).status, jobs.view(ok).result], ['done', { n: 1 }]);
  assert.deepEqual([bad.status, bad.error], ['failed', 'Nope']);
});

test('the import core: htmlToLines is unchanged by the picture finder', () => {
  const html = '<p>a</p><table><tr><td><img src="x1"/>Pic</td><td>Sound</td></tr></table><p>b</p><img src="x2">';
  const both = core.htmlToLinesWithImages(html);
  assert.deepEqual(core.htmlToLines(html), both.lines);
  assert.deepEqual(both.images, [{ src: 'x1', at: 1, table: 1, row: 1 }, { src: 'x2', at: 4 }]);
});
