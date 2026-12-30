/**
 * The "state" of CP's Google and Dropbox connections (30 Dec 2026). It is signed, names the admin who started it, works
 * once and for 15 minutes. Before this the callback took any code, so an outsider could plug in an account of their own.
 */
const crypto = require('crypto');
const db = require('../db');

const TTL = 15 * 60 * 1000;
const used = new Map();
const key = () => {
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET not set');
  return crypto.createHmac('sha256', process.env.JWT_SECRET).update('cp-oauth-state').digest();
};
const mac = (body) => crypto.createHmac('sha256', key()).update(body).digest('base64url');

function make(kind, userId, now = Date.now()) {
  const body = Buffer.from(JSON.stringify({ k: kind, u: String(userId), e: now + TTL, n: crypto.randomBytes(9).toString('base64url') })).toString('base64url');
  return `${body}.${mac(body)}`;
}

/** → the user id, or null when it's missing, forged, for the other service, too old, or used before. */
function read(kind, state, now = Date.now()) {
  const [body, sig, extra] = String(state || '').split('.');
  if (!body || !sig || extra !== undefined) return null;
  const good = Buffer.from(mac(body)); const given = Buffer.from(sig);
  if (good.length !== given.length || !crypto.timingSafeEqual(good, given)) return null;
  let p; try { p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { return null; }
  if (p.k !== kind || !(p.e > now)) return null;
  for (const [n, e] of used) if (e <= now) used.delete(n);
  if (used.has(p.n)) return null;
  used.set(p.n, p.e);
  return p.u;
}

/** The admin who started this connection, if they still are one. */
async function starter(kind, state) {
  const id = read(kind, state);
  if (!id) return null;
  const { rows } = await db.query("SELECT id, name, email FROM users WHERE id::text = $1 AND role = 'Admin' AND active AND deleted_at IS NULL", [id]);
  return rows[0] || null;
}

module.exports = { make, read, starter };
