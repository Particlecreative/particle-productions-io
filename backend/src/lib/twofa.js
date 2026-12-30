/**
 * Two-step login (Tomer, 30 Dec 2026: "2fa to log into the cp, connected to google authenticator").
 *
 * After the right password, CP asks for the 6-digit code from Google Authenticator (or any TOTP app — RFC 6238, 30 s,
 * SHA-1, 6 digits). Someone who hasn't set it up yet sets it up right there: scan the QR code, type the first code, keep
 * ten recovery codes. Lost phone → a recovery code, or an admin resets it in Users and they set it up again.
 *
 *   · Between the password and the code the browser holds a "ticket", not a session. It's signed with its own key, so no
 *     other part of CP can mistake it for a login (verifyJWT refuses it), and it lasts 10 minutes.
 *   · The secret is stored sealed (lib/studio/secrets.js), recovery codes only as hashes; each code works once.
 *   · 5 wrong codes → locked for 15 minutes, per person.
 *   · Required for everyone. TWOFA_MODE=off on the server is the emergency switch.
 */
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const db = require('../db');
const { seal, unseal } = require('./studio/secrets');

const STEP_SEC = 30;
const WINDOW = 1;               // one step either side — phones drift a little
const MAX_FAILS = 5;
const LOCK_MIN = 15;
const RECOVERY_COUNT = 10;
const ISSUER = 'Particle CP';

// ── the codes themselves (pure) ─────────────────────────────────────────────
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function toBase32(buf) {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
    value &= (1 << bits) - 1;
  }
  if (bits) out += B32[(value << (5 - bits)) & 31];
  return out;
}
function fromBase32(text) {
  const clean = String(text || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, value = 0;
  const out = [];
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
    value &= (1 << bits) - 1;
  }
  return Buffer.from(out);
}
/** The 6-digit code for one 30-second step (RFC 4226). */
function codeAt(secret32, step) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const mac = crypto.createHmac('sha1', fromBase32(secret32)).update(msg).digest();
  const at = mac[mac.length - 1] & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1e6).padStart(6, '0');
}
const stepOf = (ms = Date.now()) => Math.floor(ms / 1000 / STEP_SEC);
/** The step a code belongs to, or null. A step at or before `lastStep` was already used and never matches again. */
function matchStep(secret32, code, { now = Date.now(), lastStep = 0 } = {}) {
  const given = String(code || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(given) || fromBase32(secret32).length < 16) return null;   // no key, or a damaged one → never a match
  for (let d = -WINDOW; d <= WINDOW; d++) {
    const step = stepOf(now) + d;
    if (step <= lastStep) continue;
    if (crypto.timingSafeEqual(Buffer.from(codeAt(secret32, step)), Buffer.from(given))) return step;
  }
  return null;
}
const newSecret = () => toBase32(crypto.randomBytes(20));
const otpauthUrl = (email, secret32) =>
  `otpauth://totp/${encodeURIComponent(ISSUER)}:${encodeURIComponent(email)}?secret=${secret32}&issuer=${encodeURIComponent(ISSUER)}&algorithm=SHA1&digits=6&period=${STEP_SEC}`;

const cleanRecovery = (c) => String(c || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
const hashRecovery = (c) => crypto.createHash('sha256').update(`cp-recovery:${cleanRecovery(c)}`).digest('hex');
/** Ten codes like K7QM-3XRT-P2 (50 random bits each). */
function newRecoveryCodes(n = RECOVERY_COUNT) {
  return Array.from({ length: n }, () => {
    const t = toBase32(crypto.randomBytes(7)).slice(0, 10);
    return `${t.slice(0, 4)}-${t.slice(4, 8)}-${t.slice(8)}`;
  });
}

// ── the ticket between the password and the code ────────────────────────────
const ticketKey = () => {
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET not set');
  return crypto.createHmac('sha256', process.env.JWT_SECRET).update('cp-2fa-ticket').digest('hex');
};
const signTicket = (userId, step) => jwt.sign({ uid: String(userId), step }, ticketKey(), { expiresIn: '10m' });
function readTicket(ticket, step) {
  try {
    const p = jwt.verify(String(ticket || ''), ticketKey());
    if (p.step === step && p.uid) return p.uid;
  } catch { /* below */ }
  throw bad('This took too long. Sign in again with your password', 401, 'ticket');
}

const bad = (msg, status = 400, code = 'bad_request') => Object.assign(new Error(msg), { status, code });
const mode = () => (process.env.TWOFA_MODE === 'off' ? 'off' : 'everyone');

let ready = null;
function ensure() {
  if (!ready) {
    ready = db.query(`CREATE TABLE IF NOT EXISTS user_2fa (user_id TEXT PRIMARY KEY, secret_sealed TEXT, pending_sealed TEXT,
      enabled_at TIMESTAMPTZ, last_step BIGINT NOT NULL DEFAULT 0, recovery JSONB NOT NULL DEFAULT '[]', fails INT NOT NULL DEFAULT 0,
      locked_until TIMESTAMPTZ, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`).catch((e) => { ready = null; throw e; });
  }
  return ready;
}
async function rowOf(userId) {
  await ensure();
  const { rows } = await db.query('SELECT * FROM user_2fa WHERE user_id = $1', [String(userId)]);
  return rows[0] || null;
}

function assertNotLocked(row) {
  const until = row?.locked_until ? new Date(row.locked_until).getTime() : 0;
  if (until > Date.now()) throw bad(`Five wrong codes in a row. Try again in ${Math.max(1, Math.ceil((until - Date.now()) / 60000))} minutes`, 429, 'locked');
}
async function wrongCode(userId, message) {
  const { rows } = await db.query(`UPDATE user_2fa SET
      locked_until = CASE WHEN fails + 1 >= $2 THEN NOW() + make_interval(mins => $3) ELSE locked_until END,
      fails = CASE WHEN fails + 1 >= $2 THEN 0 ELSE fails + 1 END, updated_at = NOW()
    WHERE user_id = $1 RETURNING locked_until`, [String(userId), MAX_FAILS, LOCK_MIN]);
  assertNotLocked(rows[0]);
  throw bad(message, 401, 'wrong_code');
}

/** The stored key, or a clear message when it can't be read (JWT_SECRET / SETTINGS_SECRET changed): an admin resets it. */
function openSecret(sealed) {
  let s = null;
  try { s = unseal(sealed); } catch { /* below */ }
  if (!s) throw bad('CP can’t read your two-step login any more. Ask Tomer to reset it in Users', 409, 'reset_needed');
  return s;
}

/** Start (or restart) the setup: a new secret that counts only once its first code is typed. */
async function startSetup(user) {
  await ensure();
  const secret = newSecret();
  await db.query(`INSERT INTO user_2fa (user_id, pending_sealed) VALUES ($1, $2)
    ON CONFLICT (user_id) DO UPDATE SET pending_sealed = EXCLUDED.pending_sealed, updated_at = NOW()`, [String(user.id), seal(secret)]);
  return { twofa: 'setup', ticket: signTicket(user.id, 'setup'), secret, otpauth: otpauthUrl(user.email, secret), email: user.email };
}

/** Right after a correct password → the next step for this person, or null when none is needed. */
async function begin(user) {
  if (mode() === 'off') return null;
  const row = await rowOf(user.id);
  if (row?.enabled_at && row.secret_sealed) return { twofa: 'code', ticket: signTicket(user.id, 'code'), email: user.email };
  assertNotLocked(row);
  return startSetup(user);
}

/** The first code from the app → it's on. Returns { userId, recovery_codes } (shown once). */
async function confirmSetup({ ticket, code }) {
  const userId = readTicket(ticket, 'setup');
  const row = await rowOf(userId);
  assertNotLocked(row);
  if (!row?.pending_sealed) throw bad('Start the setup again: sign in with your password', 401, 'ticket');
  const step = matchStep(openSecret(row.pending_sealed), code);
  if (!step) await wrongCode(userId, 'That code doesn’t match. Type the newest one from the app');
  const codes = newRecoveryCodes();
  const { rowCount } = await db.query(`UPDATE user_2fa SET secret_sealed = pending_sealed, pending_sealed = NULL, enabled_at = NOW(), last_step = $2,
      recovery = $3::jsonb, fails = 0, locked_until = NULL, updated_at = NOW()
    WHERE user_id = $1 AND pending_sealed = $4`, [userId, step, JSON.stringify(codes.map(hashRecovery)), row.pending_sealed]);
  if (!rowCount) throw bad('Start the setup again: sign in with your password', 401, 'ticket');
  return { userId, recovery_codes: codes };
}

/** A code from the app, or a recovery code. → { userId, recovery: bool, left } */
async function verify({ ticket, code, recovery = false }) {
  const userId = readTicket(ticket, 'code');
  const row = await rowOf(userId);
  assertNotLocked(row);
  if (!row?.enabled_at || !row.secret_sealed) throw bad('Sign in again with your password', 401, 'ticket');   // reset in between
  if (recovery) {
    const h = hashRecovery(code);
    // `recovery ? h` and the removal happen in one statement, so a code can't be used twice at the same moment
    const { rows } = await db.query(`UPDATE user_2fa SET recovery = recovery - $2::text, fails = 0, locked_until = NULL, updated_at = NOW()
      WHERE user_id = $1 AND recovery @> to_jsonb($2::text) RETURNING recovery`, [userId, h]);
    if (!rows[0]) await wrongCode(userId, 'That recovery code isn’t right, or it was already used');
    return { userId, recovery: true, left: rows[0].recovery.length };
  }
  const step = matchStep(openSecret(row.secret_sealed), code, { lastStep: Number(row.last_step) || 0 });
  if (!step) await wrongCode(userId, 'That code doesn’t match. Type the newest one from the app');
  const { rowCount } = await db.query('UPDATE user_2fa SET last_step = $2, fails = 0, locked_until = NULL, updated_at = NOW() WHERE user_id = $1 AND last_step < $2', [userId, step]);
  if (!rowCount) throw bad('That code was just used. Wait for the next one', 401, 'wrong_code');
  return { userId, recovery: false, left: Array.isArray(row.recovery) ? row.recovery.length : 0 };
}

/** Forget someone's phone: the next sign-in sets it up again. */
async function clear(userId) {
  await ensure();
  const { rowCount } = await db.query('DELETE FROM user_2fa WHERE user_id = $1', [String(userId)]);
  return rowCount > 0;
}
/** Who has it on (admins, Users page). */
async function list() {
  await ensure();
  const { rows } = await db.query('SELECT user_id, enabled_at, jsonb_array_length(recovery) AS recovery_left FROM user_2fa WHERE enabled_at IS NOT NULL');
  return { mode: mode(), users: rows.map(r => ({ user_id: r.user_id, since: r.enabled_at, recovery_left: Number(r.recovery_left) || 0 })) };
}

/** Who may reset whom: a super admin anyone; an admin anyone who isn't an admin. Pure. */
function mayReset(actor, target) {
  if (!actor || !target) return false;
  if (actor.super_admin) return true;
  return actor.role === 'Admin' && target.role !== 'Admin' && !target.super_admin;
}

module.exports = { begin, startSetup, confirmSetup, verify, clear, list, mayReset, mode, codeAt, matchStep, stepOf, toBase32, fromBase32, newSecret, newRecoveryCodes, hashRecovery, otpauthUrl, signTicket, MAX_FAILS };
