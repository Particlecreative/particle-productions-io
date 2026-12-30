/**
 * The person behind a sign-in, as they are now (30 Dec 2026). A token lives for days; the account can be switched off,
 * deleted or given another role in the meantime. Every request asks here: answers are kept for 15 seconds, and
 * forget(id) drops one at once when an admin changes that person.
 */
const TTL = 15_000;
const cache = new Map();      // id → { row, at }
let version = 0;              // a change while a look-up is on its way: don't keep that answer

const fromDb = async (id) => (await require('../db').query('SELECT role, active, super_admin, deleted_at FROM users WHERE id::text = $1', [id])).rows[0] || null;
let lookup = fromDb;

const off = (row) => !row || row.active === false || !!row.deleted_at;

/** → the row, null when there's no such person; a promise only when it has to ask the database */
function get(id) {
  const key = String(id);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.row;
  const v = version;
  const keep = (row) => { if (v === version) cache.set(key, { row, at: Date.now() }); return row; };
  const r = lookup(key);
  if (typeof r?.then !== 'function') return keep(r);
  return r.then(keep, (e) => { if (hit) return hit.row; throw e; });      // the database blinked: what we knew a moment ago
}

function forget(id) { version += 1; if (id === undefined) cache.clear(); else cache.delete(String(id)); }

/** The token's person with today's rights */
const merge = (user, row) => ({ ...user, role: row.role ?? user.role, super_admin: row.super_admin === undefined ? user.super_admin : row.super_admin === true });

module.exports = { get, forget, off, merge, TTL, setLookup: (fn) => { lookup = fn || fromDb; forget(); } };
