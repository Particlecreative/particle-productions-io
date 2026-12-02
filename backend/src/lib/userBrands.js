/**
 * Per-person settings for growth managers (2 Dec 2026). hr_off: they don't use BambooHR (Tomer: "they don't need bamboo
 * features") — no My HR, no clock in / out, no BambooHR step after the invite.
 *
 * The studio brands a person works on (Tomer, 2 Dec 2026: Efi & Roei, growth managers for Clearstep, Levitas, Blurr and
 * Biomella — "like Anton and Tom's growth view but filters first the 4 brands").
 *
 * users.studio_brands (TEXT[], lazy) holds the Studio's brand labels (lib/studio/brand.js — the Monday Brands column):
 * the Growth pages start filtered to them, and the ticket creator asks among them. Empty / null = every brand.
 * Not a permission: they can still switch to All brands. CP brand access (user_brand_access) is separate.
 */
const db = require('../db');
const { BRANDS } = require('./studio/brand');

let ready = null;
function ensure() {
  if (!ready) ready = db.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS studio_brands TEXT[]; ALTER TABLE users ADD COLUMN IF NOT EXISTS hr_off BOOLEAN').catch((e) => { ready = null; throw e; });
  return ready;
}

/** Any list → the known brand labels, in the Studio's order, no repeats. (pure — tested) */
function clean(list) {
  const want = new Set((Array.isArray(list) ? list : []).map(x => String(x || '').trim().toLowerCase()).filter(Boolean));
  return BRANDS.filter(b => want.has(b.name.toLowerCase()) || b.match.some(m => want.has(m))).map(b => b.name);
}

/** A person's brands ([] = every brand). Never throws. */
async function of(userId) {
  if (!userId) return [];
  try {
    const { rows } = await db.query("SELECT to_jsonb(u)->'studio_brands' AS b FROM users u WHERE id::text = $1", [String(userId)]);
    return clean(rows[0]?.b || []);
  } catch { return []; }
}

async function set(userId, list) {
  await ensure();
  const b = clean(list);
  await db.query('UPDATE users SET studio_brands = $2 WHERE id::text = $1', [String(userId), b.length ? b : null]);
  return b;
}

/** True when the person doesn't use BambooHR. Never throws. */
async function hrOff(userId) {
  if (!userId) return false;
  try {
    const { rows } = await db.query("SELECT to_jsonb(u)->'hr_off' AS h FROM users u WHERE id::text = $1", [String(userId)]);
    return rows[0]?.h === true;
  } catch { return false; }
}
async function setHrOff(userId, off) {
  await ensure();
  await db.query('UPDATE users SET hr_off = $2 WHERE id::text = $1', [String(userId), off ? true : null]);
  return !!off;
}

/** Everyone with role Brand and their brands → [{ id, brands }] (for notifications; cached 5 minutes). */
let teamCache = { at: 0, list: [] };
async function brandUsers() {
  if (Date.now() - teamCache.at < 5 * 60 * 1000) return teamCache.list;
  const { rows } = await db.query(`SELECT id, to_jsonb(u)->'studio_brands' AS b FROM users u
    WHERE role = 'Brand' AND COALESCE(active, true) AND deleted_at IS NULL`);
  teamCache = { at: Date.now(), list: rows.map(r => ({ id: String(r.id), brands: clean(r.b || []) })).filter(u => u.brands.length) };
  return teamCache.list;
}

module.exports = { ensure, clean, of, set, hrOff, setHrOff, brandUsers, LABELS: BRANDS.map(b => b.name) };
