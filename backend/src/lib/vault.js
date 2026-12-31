/**
 * CP's own key (31 Dec 2026, phase 2 of the plan: "encrypt the stored keys and the backups").
 *
 * DATA_KEY lives in .env on the server and nowhere else in the system. Everything CP keeps locked in the database is sealed with
 * it, and so are the nightly database backups. Before, the locked things hung on JWT_SECRET (the sign-in secret), which therefore
 * could never be changed; the Google / Dropbox / Frame.io / Higgsfield connections weren't locked at all.
 *
 *   sealed text:  v2:iv:tag:text  (AES-256-GCM, own key)   ·   v1 = the old way (SETTINGS_SECRET or JWT_SECRET), still readable
 *   backup file:  CPBACKUP1\n + salt(16) + iv(12) + data + tag(16)
 *
 * No DATA_KEY (a developer's machine) → everything works as before, with v1. Only Node's own crypto here, on purpose: the
 * recovery tool (tools/openBackup.js) must run on any computer, without a database.
 */
const crypto = require('crypto');
const { Transform } = require('stream');

const MAGIC = Buffer.from('CPBACKUP1\n');
const HEAD = MAGIC.length + 28;
const TAG = 16;

let blocked = null;   // why this process may not lock anything new (the key isn't the one the data was locked with)
const block = (why) => { blocked = why || null; };

/** The key as typed or pasted: spaces and dashes don't matter. Null when there is none. */
function clean(key) {
  const k = String(key || '').replace(/[\s-]+/g, '');
  if (!k) return null;
  if (k.length < 32) throw new Error('DATA_KEY is too short: it needs at least 32 characters');
  return k;
}
const ownKey = () => clean(process.env.DATA_KEY);
const on = () => !!ownKey();
const derive = (key, label, salt = '') => Buffer.from(crypto.hkdfSync('sha256', key, salt, `cp-vault:${label}`, 32));

function oldKey() {
  const s = process.env.SETTINGS_SECRET || process.env.JWT_SECRET;
  if (!s) throw new Error('SETTINGS_SECRET / JWT_SECRET not set');
  return crypto.createHash('sha256').update(`cp-studio-settings:${s}`).digest();
}

function box(version, key, plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return `${version}:${iv.toString('base64')}:${c.getAuthTag().toString('base64')}:${ct.toString('base64')}`;
}

function seal(plain) {
  if (blocked) throw new Error(`Can't lock this: ${blocked}`);
  const k = ownKey();
  return k ? box('v2', derive(k, 'seal'), plain) : sealOld(plain);
}
/** The old way — for a machine without its own key, and for going back (tools/vault.js unlock). */
const sealOld = (plain) => box('v1', oldKey(), plain);

function unseal(sealed) {
  const [v, iv, tag, ct] = String(sealed || '').split(':');
  if (v !== 'v1' && v !== 'v2') throw new Error('Unknown secret format');
  const own = v === 'v2' ? ownKey() : null;
  if (v === 'v2' && !own) throw new Error('DATA_KEY not set');
  const d = crypto.createDecipheriv('aes-256-gcm', own ? derive(own, 'seal') : oldKey(), Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(ct || '', 'base64')), d.final()]).toString('utf8');
}

/** Recognises the key without saying anything about it. */
const fingerprint = () => { const k = ownKey(); return k ? derive(k, 'check').toString('hex').slice(0, 16) : null; };
/** The key itself, for the one screen that shows it to a super admin (routes/vault.js). */
const recoveryKey = () => ownKey();

// ── backup files ────────────────────────────────────────────────────────────
/** A stream that locks what passes through it. */
function lockStream(key = ownKey()) {
  const k = clean(key);
  if (!k) throw new Error('DATA_KEY not set');
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', derive(k, 'backup', salt), iv);
  let started = false;
  const head = (s) => { if (!started) { started = true; s.push(Buffer.concat([MAGIC, salt, iv])); } };
  return new Transform({
    transform(chunk, _enc, cb) { head(this); cb(null, c.update(chunk)); },
    flush(cb) { head(this); this.push(c.final()); this.push(c.getAuthTag()); cb(); },
  });
}
/**
 * The way back. It fails at the end when the key is wrong or the file was changed or cut, so whoever writes the result to disk
 * must throw it away on an error (tools/openBackup.js does).
 */
function openStream(key) {
  const k = clean(key);
  if (!k) throw new Error('No recovery key given');
  let held = Buffer.alloc(0), d = null;
  return new Transform({
    transform(chunk, _enc, cb) {
      held = held.length ? Buffer.concat([held, chunk]) : chunk;
      if (!d) {
        if (held.length < HEAD) return cb();
        if (!held.subarray(0, MAGIC.length).equals(MAGIC)) return cb(new Error('This isn’t a locked CP backup'));
        d = crypto.createDecipheriv('aes-256-gcm', derive(k, 'backup', held.subarray(MAGIC.length, MAGIC.length + 16)), held.subarray(MAGIC.length + 16, HEAD));
        held = held.subarray(HEAD);
      }
      if (held.length <= TAG) return cb();
      const out = d.update(held.subarray(0, held.length - TAG));   // the last 16 bytes may be the seal, so they wait
      held = Buffer.from(held.subarray(held.length - TAG));
      return cb(null, out);
    },
    flush(cb) {
      if (!d || held.length !== TAG) return cb(new Error('The file is cut off'));
      try { d.setAuthTag(held); this.push(d.final()); return cb(); } catch { return cb(new Error('The recovery key doesn’t fit this file, or the file was changed')); }
    },
  });
}

module.exports = { on, seal, sealOld, unseal, block, blocked: () => blocked, fingerprint, recoveryKey, clean, lockStream, openStream, MAGIC };
