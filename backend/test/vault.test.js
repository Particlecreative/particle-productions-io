/** CP's own key (31 Dec 2026): what's locked, what still opens, and that a backup comes back exactly — or not at all. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

process.env.JWT_SECRET = 'test-sign-in-secret'; delete process.env.SETTINGS_SECRET;
const KEY = 'a1'.repeat(32), OTHER = 'b2'.repeat(32);
const withKey = (k) => { if (k) process.env.DATA_KEY = k; else delete process.env.DATA_KEY; };
const vault = require('../src/lib/vault');
const S = require('../src/lib/sealedColumns');
const U = require('../src/lib/vaultUpkeep');

test('with its own key CP locks the new way, and what was locked before still opens', () => {
  withKey(null);
  const old = vault.seal('שלום · old');
  assert.match(old, /^v1:/); assert.equal(vault.unseal(old), 'שלום · old'); assert.equal(vault.fingerprint(), null);
  withKey(KEY);
  const now = vault.seal('new');
  assert.match(now, /^v2:/); assert.equal(vault.unseal(now), 'new'); assert.equal(vault.unseal(old), 'שלום · old');
  assert.notEqual(vault.seal('new'), now);
  process.env.JWT_SECRET = 'rotated';                                  // the sign-in secret can change now
  assert.equal(vault.unseal(now), 'new'); assert.throws(() => vault.unseal(old));
  process.env.JWT_SECRET = 'test-sign-in-secret';
  withKey(OTHER); assert.throws(() => vault.unseal(now));
  withKey(null); assert.throws(() => vault.unseal(now), /DATA_KEY not set/);
  withKey('short'); assert.throws(() => vault.seal('x'), /too short/);
  withKey(KEY); assert.ok(!vault.fingerprint().includes(KEY.slice(0, 8)));
  vault.block('wrong key'); assert.throws(() => vault.seal('x'), /wrong key/); vault.block(null);
});

const tokens = { access_token: 'AT-1', refresh_token: 'RT-1', expiry_date: 5 };
test('a saved connection is locked on its way in and open on its way out; everything else passes untouched', async () => {
  withKey(KEY);
  const seen = [];
  let answer = { rows: [] };
  const q = S.wrap(async (text, params) => { seen.push({ text, params }); return answer; });
  await q("UPDATE settings SET google_tokens = $1 WHERE brand_id = 'particle'", [JSON.stringify(tokens)]);
  await q('UPDATE settings SET captain_frameio_tokens=$2::jsonb, updated_at = NOW() WHERE brand_id = $1', ['particle', tokens]);
  for (const v of [seen[0].params[0], seen[1].params[1]]) { assert.ok(!/AT-1|RT-1/.test(v)); assert.deepEqual(S.open(JSON.parse(v)), tokens); }
  assert.equal(seen[1].params[0], 'particle');
  const locked = JSON.parse(seen[0].params[0]);
  answer = { rows: [{ brand_id: 'particle', google_tokens: locked, dropbox_tokens: null, colors: { a: 1 }, logo_url: 'x' }] };
  assert.deepEqual((await q('SELECT * FROM settings WHERE brand_id = $1', ['particle'])).rows[0], { brand_id: 'particle', google_tokens: tokens, dropbox_tokens: null, colors: { a: 1 }, logo_url: 'x' });
  const mine = [null];
  await q('UPDATE settings SET higgsfield_tokens = $1', mine);
  assert.equal(seen.at(-1).params[0], null);
  const again = [JSON.stringify(locked)];
  await q('UPDATE settings SET google_tokens = $1', again);
  assert.equal(seen.at(-1).params[0], again[0]);                       // never locked twice
  answer = { rows: [{ secrets: { sealed: 'v2:a:b:c' } }] };
  assert.deepEqual((await q('SELECT secrets FROM studio_settings', [])).rows[0].secrets, { sealed: 'v2:a:b:c' });
  withKey(OTHER);
  answer = { rows: [{ google_tokens: locked }] };
  assert.equal((await q('SELECT google_tokens FROM settings', [])).rows[0].google_tokens, null);   // wrong key → "not connected"
  withKey(null);
  await q('UPDATE settings SET google_tokens = $1', [JSON.stringify(tokens)]);
  assert.equal(seen.at(-1).params[0], JSON.stringify(tokens));         // no key → as before
  withKey(KEY);
  vault.block('wrong key'); await assert.rejects(q('UPDATE settings SET google_tokens = $1', [JSON.stringify(tokens)]), /wrong key/); vault.block(null);
});

test('no code writes a connection in a way the lock misses, or looks inside one in SQL', () => {
  const src = path.join(__dirname, '../src'), names = S.COLUMNS.join('|');
  const files = fs.readdirSync(src, { recursive: true }).filter((f) => f.endsWith('.js') && !/routes[\\/]contracts\.js$|sealedColumns|vaultUpkeep/.test(f));
  assert.ok(files.length > 200);
  for (const f of files) {
    const text = fs.readFileSync(path.join(src, f), 'utf8');
    assert.ok(!new RegExp(`\\b(${names})\\s*(->|#>|\\|\\|\\s*\\$|\\?\\s*')`).test(text), `${f}: looks inside a locked column in SQL`);
    assert.ok(!new RegExp(`INSERT INTO settings\\s*\\([^)]*\\b(${names})\\b`).test(text), `${f}: INSERT with a connection`);
    assert.ok(!new RegExp(`\\b(${names})\\s*=\\s*(COALESCE|jsonb_set|EXCLUDED)`, 'i').test(text), `${f}: a write the lock doesn't know`);
  }
});

test('admins’ browsers don’t get the connections', () => {
  const text = fs.readFileSync(path.join(__dirname, '../src/routes/settings.js'), 'utf8');
  assert.equal((text.match(/res\.json\(withoutKeys\(rows\[0\]\)/g) || []).length, 2);
});

const pass = async (input, ...steps) => { const out = []; await pipeline(Readable.from(input), ...steps, async (src) => { for await (const c of src) out.push(c); }); return Buffer.concat(out); };
const pieces = (buf, n) => { const out = []; for (let i = 0; i < buf.length; i += n) out.push(buf.subarray(i, i + n)); return out; };
test('a backup comes back exactly, in pieces of any size; a wrong key, a changed byte or a cut file gives an error', async () => {
  const data = crypto.randomBytes(300000);
  const file = await pass(pieces(data, 7001), vault.lockStream(KEY));
  assert.ok(file.subarray(0, 10).equals(vault.MAGIC)); assert.equal(file.length, data.length + 10 + 28 + 16);
  for (const n of [1000, 13, 65536, file.length]) assert.ok((await pass(pieces(file, n), vault.openStream(KEY))).equals(data));
  assert.ok((await pass([file], vault.openStream(` ${KEY.match(/.{1,4}/g).join(' ')} `))).equals(data));   // as shown on the screen
  await assert.rejects(pass([file], vault.openStream(OTHER)), /doesn’t fit/);
  const bent = Buffer.from(file); bent[5000] ^= 1;
  await assert.rejects(pass([bent], vault.openStream(KEY)), /doesn’t fit/);
  await assert.rejects(pass([file.subarray(0, 100000)], vault.openStream(KEY)), /doesn’t fit/);
  await assert.rejects(pass([file.subarray(0, 20)], vault.openStream(KEY)), /cut off/);
  await assert.rejects(pass([crypto.randomBytes(500)], vault.openStream(KEY)), /isn’t a locked CP backup/);
  assert.equal((await pass([], vault.lockStream(KEY), vault.openStream(KEY))).length, 0);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cpv-')), { open } = require('../src/tools/openBackup');
  try {
    fs.writeFileSync(`${dir}/a.enc`, file);
    await assert.rejects(open(`${dir}/a.enc`, `${dir}/a`, OTHER)); assert.deepEqual(fs.readdirSync(dir), ['a.enc']);
    await open(`${dir}/a.enc`, `${dir}/a`, KEY); assert.ok(fs.readFileSync(`${dir}/a`).equals(data));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the backup goes up in pieces, retries a hiccup, and appears only when the dump was whole', async () => {
  const { uploadStream } = require('../src/lib/finance/backup');
  const keep = global.fetch; let calls = [], trip = 1;
  global.fetch = async (url, o) => {
    const what = url.split('/files/')[1], arg = JSON.parse(o.headers['Dropbox-API-Arg']);
    if (what.endsWith('append_v2') && trip-- > 0) return { ok: false, status: 409, text: async () => `{"error":{".tag":"incorrect_offset","correct_offset": ${arg.cursor.offset + o.body.length}}}` };
    calls.push({ what, arg, n: o.body.length });
    return { ok: true, json: async () => ({ session_id: 's1' }) };
  };
  try {
    const parts = pieces(Buffer.alloc(1050, 1), 50);
    assert.equal(await uploadStream('t', '/x.enc', Readable.from(parts), { chunk: 400 }), 1050);
    assert.deepEqual(calls.map((c) => [c.what.split('/')[1], c.n]), [['start', 400], ['append_v2', 250], ['finish', 0]]);
    assert.deepEqual(calls.at(-1).arg, { cursor: { session_id: 's1', offset: 1050 }, commit: { path: '/x.enc', mode: 'overwrite', mute: true } });
    calls = [];
    await assert.rejects(uploadStream('t', '/x.enc', Readable.from(parts), { chunk: 400, complete: async () => { throw new Error('pg_dump exited 1'); } }), /exited 1/);
    assert.ok(!calls.some((c) => c.what.endsWith('finish')));
  } finally { global.fetch = keep; }
});

test('locked texts deep in a value are found, and nothing is copied when nothing changed', () => {
  withKey(null); const v1 = vault.seal('a'); withKey(KEY);
  const v = { bamboohr: { sealed: v1, set_by: 'x' }, list: [1, { t: v1 }] };
  assert.equal(U.deep(v, (s) => s), v);
  const out = U.deep(v, (s) => (U.sealedWith(s) === 'v1' ? 'Z' : s));
  assert.deepEqual(out, { bamboohr: { sealed: 'Z', set_by: 'x' }, list: [1, { t: 'Z' }] });
  assert.equal(U.sealedWith('v1: hello'), null); assert.equal(U.sealedWith(vault.seal('')), 'v2');
});
