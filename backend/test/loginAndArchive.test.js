// 30 Dec 2026 — the QR code for the two-step login, a curated role may choose its own password, the archived public forms are
// closed, Monday's board settings load, and Medium writes an own idea in three calls the API accepts.
//   cd backend && node --test test/loginAndArchive.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/lib/liveUser').setLookup(() => ({ active: true }));   // everyone here has a working account
const crypto = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-login';
const jwt = require('jsonwebtoken');
const express = require('express');
const db = require('../src/db');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', '..', f), 'utf8');

test('QR code: the drawing Apple’s scanner read on 30 Dec 2026, square for square', async () => {
  const { qrMatrix, qrPath } = await import('../../src/lib/qr.js');
  const text = 'otpauth://totp/Particle%20CP:someone%40example.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Particle%20CP&algorithm=SHA1&digits=6&period=30';
  const m = qrMatrix(text);
  assert.equal(m.length, 49);
  assert.equal(crypto.createHash('sha256').update(m.map(r => r.map(Number).join('')).join('\n')).digest('hex').slice(0, 16), 'd7818dd16a4f0b2a');
  assert.equal(qrPath(text).size, m.length + 8, 'with the quiet border');
  assert.throws(() => qrMatrix('x'.repeat(300)));
});

const tokenOf = (role) => jwt.sign({ id: '1', role, email: 'x@example.com' }, process.env.JWT_SECRET);
async function serve(mount, router, fn) {
  const app = express(); app.use(express.json()); app.use(mount, router);
  const srv = app.listen(0);
  try { return await fn(`http://127.0.0.1:${srv.address().port}${mount}`); } finally { srv.close(); }
}

test('Growth, Creative and Brand may choose their own password (they were refused)', () => {
  const { verifyJWT } = require('../src/middleware/auth');
  for (const role of ['Growth', 'Creative', 'Brand']) {
    for (const p of ['set-password', 'change-password']) {
      let passed = false;
      verifyJWT({ headers: { authorization: `Bearer ${tokenOf(role)}` }, method: 'POST', originalUrl: `/api/auth/${p}`, baseUrl: '/api/auth', path: `/${p}`, query: {} }, { status() { return this; }, json() { return this; }, set() { return this; } }, () => { passed = true; });
      assert.equal(passed, true, `${role} ${p}`);
    }
  }
});

test('the archived public forms are closed, with a sentence people understand', async () => {
  await serve('/api/public', require('../src/routes/publicForms'), async (u) => {
    for (const [m, p] of [['GET', '/production/PRD26-01'], ['GET', '/form-config/PRD26-01'], ['GET', '/line-items/PRD26-01'], ['POST', '/cc-purchase']]) {
      const r = await fetch(u + p, { method: m });
      assert.equal(r.status, 410, p);
      assert.match((await r.json()).error, /form is closed/);
    }
  });
});

test('both lists of archived things say the same', async () => {
  const { ARCHIVED_FORMS, ARCHIVED_PAGES, notArchived } = await import('../../src/lib/archived.js');
  assert.deepEqual([...ARCHIVED_FORMS].sort(), [...require('../src/lib/archived').CLOSED].sort());
  assert.equal(notArchived({ to: '/suppliers' }), false);
  assert.equal(notArchived({ to: '/scripts' }), true);
  assert.ok(ARCHIVED_PAGES.has('/call-sheets'));
});

test('Monday board settings: the saved values load, and only the four known fields', async () => {
  const real = db.query;
  db.query = async (sql) => (/SELECT monday_config FROM settings/.test(sql) ? { rows: [{ monday_config: { video_board_id: ' 11 ', design_board_id: '22', logo_url: 'x', video_dept_col: 5 } }] } : { rows: [] });
  try {
    await serve('/api/settings', [require('../src/middleware/auth').verifyJWT, require('../src/routes/settings')], async (u) => {
      const r = await fetch(`${u}/monday-config`, { headers: { Authorization: `Bearer ${tokenOf('Admin')}` } });
      assert.deepEqual(await r.json(), { video_board_id: '11', design_board_id: '22' });
    });
  } finally { db.query = real; }
});

test('no screen reads the old, empty session key', () => {
  for (const f of ['src/pages/Login.jsx', 'src/pages/Accounting.jsx']) assert.doesNotMatch(read(f), /getItem\('cp_token'\)/, f);
});

test('Budget Overview: shekels are converted once', () => {
  const s = read('src/pages/Financial.jsx');
  assert.match(s, /const \{ getAmt, getPlanned \} = useMemo\(\(\) => makeHelpers\('USD', rate\)/);
  assert.equal((s.match(/=> makeHelpers\(currency, rate\)/g) || []).length, 1, 'only for the navy overview, which prints numbers as they are');
});
