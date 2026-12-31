// Contracts and invoices open for the company only, the signer's own copy, who may change a contract, the backup header
// (31 Dec 2026). Google Drive and the database are stand-ins; the people are made up.
//   cd backend && node --test test/drivePrivacy.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { Readable } = require('node:stream');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.APP_URL = 'https://cp.example.com';
const jwt = require('jsonwebtoken');
const express = require('express');
const db = require('../src/db');
const Share = require('../src/lib/driveShare');
const PDF = require('../src/lib/signedPdf');
const gate = require('../src/lib/contractsGate');
const { readerMay } = require('../src/middleware/auth');
const { headerJson } = require('../src/lib/creative/providers/dropbox');
const driveRoute = require('../src/routes/drive');

const C = '11111111-1111-4111-8111-111111111111', EARLY = '22222222-2222-4222-8222-222222222222';
const FILE = 'FILEIDabcdefghij123';

test('who may open a new file: contracts, invoices, proofs and anything unknown → the company; the logo and shared pictures → anyone', async () => {
  for (const p of ['Contracts/2026/PRD', 'Invoices/2026', 'Payment Proofs/x', 'Links/2026', '', null, 'Something new']) assert.equal(Share.audience(p), 'company', String(p));
  for (const p of ['Brand Assets', 'Scripts/2026/x', 'Cast Photos/2026', 'weekly-reports/2026']) assert.equal(Share.audience(p), 'open', p);
  const made = [];
  const drive = { permissions: { create: async (a) => { made.push(a); } } };
  await Share.share(drive, 'f1', 'Contracts/2026'); await Share.share(drive, 'f2', 'Brand Assets');
  assert.deepEqual(made[0].resource, { role: 'reader', type: 'domain', domain: Share.COMPANY_DOMAIN, allowFileDiscovery: false });
  assert.equal(made[1].resource.type, 'anyone');
  const tried = [];
  await Share.share({ permissions: { create: async (a) => { tried.push(a.resource.type); throw new Error('no'); } } }, 'f3', 'Invoices');
  assert.deepEqual(tried, ['domain']);                                  // refused → stays closed, never "anyone"
});

test('the file id from Drive’s different links', () => {
  assert.equal(Share.fileIdOf(`https://drive.google.com/file/d/${FILE}/view?usp=drivesdk`), FILE);
  assert.equal(Share.fileIdOf(`https://drive.google.com/open?id=${FILE}`), FILE);
  assert.equal(Share.fileIdOf(`https://drive.google.com/thumbnail?id=${FILE}&sz=w800`), FILE);
  assert.equal(Share.fileIdOf(`https://evil.example.com/file/d/${FILE}/view`), null);
  assert.equal(Share.fileIdOf(null), null);
});

test('the Dropbox header is plain letters for a Hebrew name and a long dash, and reads back the same', () => {
  const h = headerJson({ path: '/CP Panel Backup/Invoices/חשבונית — 12.pdf' });
  assert.match(h, /^[\x20-\x7e]+$/);
  assert.equal(JSON.parse(h).path, '/CP Panel Backup/Invoices/חשבונית — 12.pdf');
});

test('closing the main folder: “anyone” goes before the open folders get their own share; a dry run changes nothing; a second run has nothing to do', async () => {
  const perms = { ROOT: [{ id: 'any', type: 'anyone', role: 'fileOrganizer' }, { id: 'm', type: 'user', role: 'organizer' }] };
  const did = [];
  const drive = {
    permissions: {
      list: async ({ fileId }) => ({ data: { permissions: perms[fileId] || [] } }),
      create: async ({ fileId, resource }) => { did.push(`+${fileId}:${resource.type}:${resource.role}`); (perms[fileId] = perms[fileId] || []).push({ id: `n${did.length}`, ...resource }); },
      delete: async ({ fileId, permissionId }) => { did.push(`-${fileId}:${permissionId}`); perms[fileId] = perms[fileId].filter((p) => p.id !== permissionId); },
    },
    files: { list: async () => ({ data: { files: [{ id: 'B', name: 'Brand Assets' }, { id: 'S', name: 'Scripts' }, { id: 'C', name: 'Contracts' }, { id: 'I', name: 'Invoices' }] } }) },
  };
  const dry = await Share.closeRoot(drive, 'ROOT');
  assert.equal(did.length, 0); assert.equal(dry.steps.length, 4);
  const r = await Share.closeRoot(drive, 'ROOT', { apply: true });
  assert.deepEqual(did, ['+ROOT:domain:reader', '-ROOT:any', '+B:anyone:reader', '+S:anyone:reader']);
  assert.deepEqual(r.undo, [{ fileId: 'ROOT', resource: { type: 'anyone', role: 'fileOrganizer' } }]);
  assert.deepEqual((await Share.closeRoot(drive, 'ROOT', { apply: true })).steps, []);
});

function standIns() {
  const keep = { query: db.query, client: driveRoute.driveClient };
  const asked = [];
  db.query = async (sql, p = []) => {
    const s = String(sql);
    if (/SELECT drive_url FROM contracts/.test(s)) return { rows: p[0] === C ? [{ drive_url: `https://drive.google.com/file/d/${FILE}/view` }] : p[0] === EARLY ? [{ drive_url: null }] : [] };
    if (/FROM contract_signatures WHERE contract_id/.test(s)) return { rows: p[0] === C ? [{ token: 'tok-p', signed_at: 1 }, { token: 'tok-i', signed_at: 1 }] : p[0] === EARLY ? [{ token: 'tok-e', signed_at: null }] : [] };
    if (/FROM contract_signatures s JOIN contracts/.test(s)) return { rows: p[0] === 'dana@outside.example' ? [{ id: C, drive_url: `https://drive.google.com/file/d/${FILE}/view`, token: 'tok-p' }] : [] };
    return { rows: [] };
  };
  driveRoute.driveClient = async () => ({ files: { get: async (a) => { asked.push(a.fileId); return a.alt === 'media' ? { data: Readable.from([Buffer.from('%PDF-demo')]) } : { data: { name: 'חוזה "a".pdf', mimeType: 'application/pdf' } }; } } });
  return { asked, restore: () => { db.query = keep.query; driveRoute.driveClient = keep.client; } };
}
async function serve(app, fn) {
  const srv = http.createServer(app); await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try { return await fn(`http://127.0.0.1:${srv.address().port}`); } finally { srv.close(); srv.closeAllConnections?.(); }
}

test('a signer downloads their own signed contract; a wrong link, another contract or an unfinished one gives nothing', async () => {
  const st = standIns();
  const app = express(); app.get('/api/contracts/sign/:contractId/:token/pdf', PDF.download);
  try {
    await serve(app, async (u) => {
      const ok = await fetch(`${u}/api/contracts/sign/${C}/tok-p/pdf`);
      assert.equal(ok.status, 200); assert.equal(await ok.text(), '%PDF-demo');
      assert.match(ok.headers.get('content-disposition'), /^inline; filename="[\x20-\x7e]+"; filename\*=UTF-8''/); assert.match(ok.headers.get('cache-control'), /no-store/);
      const n = st.asked.length;
      for (const [c, t, s] of [[C, 'wrong', 404], [C, 'tok-e', 404], ['33333333-3333-4333-8333-333333333333', 'tok-p', 404], ['x', 'tok-p', 404], [EARLY, 'tok-e', 409]]) assert.equal((await fetch(`${u}/api/contracts/sign/${c}/${t}/pdf`)).status, s, `${c} ${t}`);
      assert.equal(st.asked.length, n);
    });
  } finally { st.restore(); }
});

test('the mail to an outside signer carries their own link; mails to the company or about other files stay as they are', async () => {
  const st = standIns();
  const html = `<a href="https://drive.google.com/file/d/${FILE}/view?usp=drivesdk">View Signed PDF in Google Drive</a>`;
  try {
    const out = await PDF.forSigner(html, 'Dana <Dana@outside.example>');
    assert.equal(out, `<a href="https://cp.example.com/api/contracts/sign/${C}/tok-p/pdf">View Signed PDF</a>`);
    assert.equal(await PDF.forSigner(html, `boss@${Share.COMPANY_DOMAIN}`), html);
    assert.equal(await PDF.forSigner(html, 'dana@outside.example, x@y.example'), html);
    assert.equal(await PDF.forSigner(html, 'other@outside.example'), html);
    const other = html.replace(FILE, 'ANOTHERFILE1234567');
    assert.equal(await PDF.forSigner(other, 'dana@outside.example'), other);
    db.query = async () => { throw new Error('down'); };
    assert.equal(await PDF.forSigner(html, 'dana@outside.example'), html);
  } finally { st.restore(); }
});

test('contracts: the signer’s doors stay open without a sign-in, everything else needs one, and changes need an Editor', async () => {
  require('../src/lib/liveUser').setLookup(() => ({ active: true }));
  const app = express(); app.use('/api/contracts', gate, (q, r) => r.json({ through: true }));
  const as = (role) => ({ authorization: `Bearer ${jwt.sign({ id: `u-${role}`, role }, process.env.JWT_SECRET)}` });
  await serve(app, async (u) => {
    const st = async (method, path, headers = {}) => (await fetch(`${u}/api/contracts${path}`, { method, headers })).status;
    for (const [m, p] of [['GET', `/sign/${C}/tok`], ['POST', `/sign/${C}/tok`], ['GET', `/sign/${C}/tok/completed`], ['GET', `/sign/${C}/tok/pdf`], ['POST', `/${C}/upload-signed-pdf`]]) assert.equal(await st(m, p), 200, `${m} ${p}`);
    for (const [m, p] of [['GET', '/'], ['GET', '/PRD26-01/signatures'], ['DELETE', `/${C}`], ['POST', '/notify-slack'], ['GET', `/${C}/upload-signed-pdf`], ['DELETE', '/sign'], ['POST', `/sign/${C}/tok/other`]]) assert.equal(await st(m, p), 401, `${m} ${p}`);
    for (const role of ['Viewer', 'Accounting', 'Studio']) { assert.equal(await st('GET', '/', as(role)), 200); assert.equal(await st('DELETE', `/${C}`, as(role)), 403, role); assert.equal(await st('PUT', '/PRD26-01', as(role)), 403, role); }
    for (const role of ['Growth', 'Creative', 'Brand']) assert.equal(await st('GET', '/', as(role)), 403, role);
    for (const role of ['Editor', 'Admin']) for (const m of ['GET', 'PUT', 'DELETE']) assert.equal(await st(m, `/${C}`, as(role)), 200, `${role} ${m}`);
  });
});

test('roles below Editor read but don’t change — except their own things', () => {
  for (const role of ['Viewer', 'Accounting', 'Studio', 'Nobody', undefined, '__proto__', 'toString']) {
    assert.equal(readerMay(role, 'GET', '/api/line-items'), true);
    assert.equal(readerMay(role, 'DELETE', '/api/line-items/1'), false, String(role));
    assert.equal(readerMay(role, 'POST', '/api/auth/change-password'), true);
    assert.equal(readerMay(role, 'POST', '/api/hr/me/clock-in'), true);
    assert.equal(readerMay(role, 'POST', '/api/hr/team/timesheets/approve'), false);
    assert.equal(readerMay(role, 'POST', '/api/meta'), false);
  }
  assert.equal(readerMay('Accounting', 'PATCH', '/api/finance/invoices/1'), true);
  assert.equal(readerMay('Viewer', 'PATCH', '/api/finance/invoices/1'), false);
  assert.equal(readerMay('Studio', 'POST', '/api/studio/items/1/updates'), true);
});
