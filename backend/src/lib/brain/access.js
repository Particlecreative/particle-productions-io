/**
 * Particle Brain → CP access keys (Tomer, 15 Dec 2026: "give Particle Brain API access to our productions, TV commercials
 * files, brand kit and product images").
 *
 * A key is made in Settings → Integrations (super admins), shown once, and only its SHA-256 is stored. It reads; it never
 * writes. Each key belongs to one brand (Particle by default). Every request is logged (brain_api_log: which key, which
 * tool, the arguments, how many results, how long) and a key answers at most RATE_PER_MIN requests a minute.
 */
const crypto = require('crypto');
const db = require('../../db');

const PREFIX = 'pcp_';
const RATE_PER_MIN = 120;
const LOG_DAYS = 180;

let ready = null;
function ensure() {
  if (!ready) {
    ready = db.query(`
      CREATE TABLE IF NOT EXISTS brain_api_keys (id SERIAL PRIMARY KEY, label TEXT NOT NULL, brand_id TEXT NOT NULL DEFAULT 'particle',
        key_hash TEXT NOT NULL UNIQUE, key_hint TEXT NOT NULL, created_by TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        revoked_at TIMESTAMPTZ, revoked_by TEXT, last_used_at TIMESTAMPTZ, uses INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS brain_api_log (id BIGSERIAL PRIMARY KEY, key_id INTEGER, at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        via TEXT NOT NULL, tool TEXT NOT NULL, args JSONB, status INTEGER NOT NULL, results INTEGER, ms INTEGER);
      CREATE INDEX IF NOT EXISTS brain_api_log_at ON brain_api_log (at DESC);
    `).catch((e) => { ready = null; throw e; });
  }
  return ready;
}

const hashKey = (key) => crypto.createHash('sha256').update(String(key)).digest('hex');
const looksLikeKey = (k) => typeof k === 'string' && k.startsWith(PREFIX) && /^[A-Za-z0-9_-]{30,80}$/.test(k);

/** The key from the request: Authorization: Bearer <key>, or X-API-Key. Never from the URL (it would land in logs). */
function keyFrom(req) {
  const auth = String(req.headers.authorization || '');
  const m = auth.match(/^Bearer\s+(\S+)$/i);
  const k = m ? m[1] : req.headers['x-api-key'];
  return looksLikeKey(k) ? k : null;
}

async function createKey({ label, brandId = 'particle', user }) {
  await ensure();
  const name = String(label || '').trim().slice(0, 60) || 'Particle Brain';
  const key = `${PREFIX}${crypto.randomBytes(24).toString('base64url')}`;
  const { rows } = await db.query(`INSERT INTO brain_api_keys (label, brand_id, key_hash, key_hint, created_by)
    VALUES ($1, $2, $3, $4, $5) RETURNING id, label, brand_id, key_hint, created_by, created_at`,
  [name, brandId, hashKey(key), `${key.slice(0, 8)}…${key.slice(-4)}`, user?.name || user?.email || null]);
  return { ...rows[0], key };   // the only time the key itself is returned
}

async function listKeys() {
  await ensure();
  const { rows } = await db.query(`SELECT k.id, k.label, k.brand_id, k.key_hint, k.created_by, k.created_at, k.revoked_at, k.revoked_by,
      k.last_used_at, k.uses,
      (SELECT COUNT(*)::int FROM brain_api_log l WHERE l.key_id = k.id AND l.at > NOW() - INTERVAL '7 days') AS week
    FROM brain_api_keys k ORDER BY k.revoked_at IS NOT NULL, k.created_at DESC`);
  return rows;
}

async function revokeKey(id, user) {
  await ensure();
  const { rows } = await db.query(`UPDATE brain_api_keys SET revoked_at = NOW(), revoked_by = $2 WHERE id = $1 AND revoked_at IS NULL
    RETURNING id`, [Number(id) || 0, user?.name || user?.email || null]);
  active.delete(Number(id));   // its file links stop now, not in a minute
  return rows.length > 0;
}

/** A file link's key (by id) when it's still active → { id, brandId }, else null. Cached a minute: a page of thumbnails
 *  is many requests. Revoking clears it at once (revokeKey). */
const active = new Map();
async function activeKey(id, now = Date.now()) {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) return null;
  const hit = active.get(n);
  if (hit && now - hit.at < 60e3) return hit.key;
  await ensure();
  const { rows } = await db.query('SELECT id, brand_id FROM brain_api_keys WHERE id = $1 AND revoked_at IS NULL', [n]);
  const key = rows[0] ? { id: rows[0].id, brandId: rows[0].brand_id } : null;
  active.set(n, { at: now, key });
  return key;
}

/** The key's row when it's real and not revoked, else null. Constant-time compare on the stored hash. */
async function verify(key) {
  if (!looksLikeKey(key)) return null;
  await ensure();
  const h = hashKey(key);
  const { rows } = await db.query('SELECT id, label, brand_id, key_hash FROM brain_api_keys WHERE key_hash = $1 AND revoked_at IS NULL', [h]);
  const r = rows[0];
  if (!r || !crypto.timingSafeEqual(Buffer.from(r.key_hash), Buffer.from(h))) return null;
  db.query('UPDATE brain_api_keys SET last_used_at = NOW(), uses = uses + 1 WHERE id = $1', [r.id]).catch(() => {});
  return { id: r.id, label: r.label, brandId: r.brand_id };
}

// ── A minute's budget per key (in memory: one API process) ──────────────────────────────────────────────────────────
const windows = new Map();   // keyId → { start, n }
function allow(keyId, now = Date.now()) {
  const w = windows.get(keyId);
  if (!w || now - w.start >= 60000) { windows.set(keyId, { start: now, n: 1 }); return true; }
  w.n += 1;
  return w.n <= RATE_PER_MIN;
}

/** One line per request. Arguments are cut short; nothing in them is secret (the key is never logged). */
let lastPrune = 0;
function log({ keyId, via, tool, args, status, results = null, ms = null }) {
  const a = args && typeof args === 'object' ? JSON.stringify(args).slice(0, 1000) : null;
  ensure().then(() => db.query('INSERT INTO brain_api_log (key_id, via, tool, args, status, results, ms) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [keyId || null, via, String(tool).slice(0, 60), a, status, results, ms])).catch(() => {});
  if (Date.now() - lastPrune > 24 * 3600e3) {
    lastPrune = Date.now();
    db.query(`DELETE FROM brain_api_log WHERE at < NOW() - INTERVAL '${LOG_DAYS} days'`).catch(() => {});
  }
}

async function recentLog(limit = 50) {
  await ensure();
  const { rows } = await db.query(`SELECT l.at, l.via, l.tool, l.args, l.status, l.results, l.ms, k.label
    FROM brain_api_log l LEFT JOIN brain_api_keys k ON k.id = l.key_id ORDER BY l.at DESC LIMIT $1`, [Math.min(200, Math.max(1, Number(limit) || 50))]);
  return rows;
}

module.exports = { ensure, keyFrom, createKey, listKeys, revokeKey, activeKey, verify, allow, log, recentLog, hashKey, looksLikeKey, RATE_PER_MIN, _windows: windows, _active: active };
