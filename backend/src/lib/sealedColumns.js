/**
 * The connections in the settings table (Google, Dropbox, Frame.io twice, Higgsfield) are locked on their way into the database and
 * opened on their way out (31 Dec 2026). About thirty places read or renew them; doing it here means none of them can forget.
 *
 * In the table: { "sealed": "v2:…" }. Code sees the same object as always. `IS NOT NULL` keeps working in SQL; a JSON path into one
 * (google_tokens->>'x') doesn't, so read the column and look inside in code.
 */
const vault = require('./vault');

const COLUMNS = ['google_tokens', 'dropbox_tokens', 'frameio_tokens', 'captain_frameio_tokens', 'higgsfield_tokens'];
const ABOUT = /\bsettings\b/i;
const WRITES = /^\s*(?:with|update|insert)\b/i;
const names = COLUMNS.join('|');
const setTo = () => new RegExp(`\\b(${names})\\b\\s*=\\s*\\$(\\d+)`, 'gi');

const isSealed = (v) => !!v && typeof v === 'object' && !Array.isArray(v) && typeof v.sealed === 'string' && /^v\d:/.test(v.sealed) && Object.keys(v).length === 1;
/** The value for the database: locked when CP has its own key, as it was when it doesn't. */
function lock(value) {
  if (value == null || !vault.on()) return value;
  const obj = typeof value === 'string' ? JSON.parse(value) : value;
  if (obj == null || isSealed(obj)) return value;
  return JSON.stringify({ sealed: vault.seal(JSON.stringify(obj)) });
}
let told = 0;
function open(value) {
  if (!isSealed(value)) return value;
  try { return JSON.parse(vault.unseal(value.sealed)); } catch (e) {
    if (Date.now() - told > 60000) { told = Date.now(); console.error('[vault] a saved connection can’t be opened:', e.message); }
    return null;   // reads as "not connected"
  }
}

function lockParams(text, params) {
  if (!vault.on() || !WRITES.test(text) || !new RegExp(`\\b(${names})\\b`, 'i').test(text)) return params;
  const out = Array.isArray(params) ? [...params] : params;
  let hit = false;
  for (const m of text.matchAll(setTo())) { const i = Number(m[2]) - 1; if (out && i < out.length) { out[i] = lock(out[i]); hit = true; } }
  if (!hit && !new RegExp(`\\b(${names})\\b\\s*=\\s*NULL`, 'i').test(text)) console.warn('[vault] a connection is saved in a way the lock doesn’t know; tonight’s run locks it');
  return out;
}
function openRows(result) {
  for (const r of Array.isArray(result) ? result : [result]) {
    for (const row of r?.rows || []) for (const k of Object.keys(row)) if (isSealed(row[k])) row[k] = open(row[k]);
  }
  return result;
}

/** pool.query, with the lock. Everything that isn't about the settings table goes straight through. */
function wrap(query) {
  return function lockedQuery(text, params, ...rest) {
    if (typeof text !== 'string' || typeof params === 'function' || rest.length || !ABOUT.test(text)) return query(text, params, ...rest);
    let p;
    try { p = lockParams(text, params); } catch (e) { return Promise.reject(e); }
    return query(text, p).then(openRows);
  };
}

module.exports = { wrap, lock, open, isSealed, COLUMNS };
