/**
 * Two people (or two tabs) on one script can't write over each other any more (30 Dec 2026).
 * Every write to a script's scenes is noted in scripts.save_log: [{ r: number, t: tab id, n: name, at }], newest last.
 * The editor sends the number it last saw (base_rev) and its tab id with each save. If another tab wrote after that, the
 * save is refused (409 "conflict"), and the refused text is kept in Versions, so nothing is lost either way. "Use mine"
 * sends replace: true with the number of the save they were told about; what it replaces goes to Versions first.
 * A page opened before this existed sends no base_rev: it saves as before.
 */
const crypto = require('crypto');
const db = require('../db');

const KEEP = 40;
let ready = null;
const ensure = () => (ready ||= db.query('ALTER TABLE scripts ADD COLUMN IF NOT EXISTS save_log JSONB').catch((e) => { ready = null; throw e; }));

const list = (log) => (Array.isArray(log) ? log : []);
const revOf = (log) => Number(list(log).at(-1)?.r) || 0;
const cleanTab = (t) => (typeof t === 'string' && /^[A-Za-z0-9-]{6,64}$/.test(t) ? t : null);
const cleanName = (n) => String(n || '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Someone';

/** The log with one more write on it. */
const next = (log, { tab = null, name = '' } = {}) => [...list(log), { r: revOf(log) + 1, t: cleanTab(tab), n: cleanName(name), at: new Date().toISOString() }].slice(-KEEP);

/** The last write by someone else after `base`, or null. A write without a tab counts as someone else's. */
function foreignSince(log, base, tab) {
  if (!Number.isInteger(base) || base < 0) return null;            // a page from before 30 Dec 2026
  const l = list(log);
  if (!l.length) return null;
  const me = cleanTab(tab);
  const others = l.filter((e) => e.r > base && (!e.t || e.t !== me));
  if (others.length) return others.at(-1);
  return l[0].r > base + 1 ? l[0] : null;                          // so old that the log no longer reaches back: can't be sure
}

/** A script row as the page gets it: the number, never the log (it holds names). */
function strip(row) {
  if (!row) return row;
  const { save_log, ...out } = row;
  return { ...out, scenes_rev: revOf(save_log) };
}

const addVersion = (client, scriptId, { scenes = null, title = null, by, why }) => client.query(
  `INSERT INTO script_versions (id, script_id, version_number, scenes, title, changed_by_name, change_summary)
   SELECT $1, s.id, (SELECT COALESCE(MAX(version_number), 0) + 1 FROM script_versions WHERE script_id = s.id), COALESCE($3::jsonb, s.scenes), COALESCE($4, s.title), $5, $6
     FROM scripts s WHERE s.id = $2 RETURNING version_number`,
  [crypto.randomUUID(), scriptId, scenes ? JSON.stringify(scenes) : null, title || null, cleanName(by), why]);

/**
 * Save scenes, unless someone else changed them since base_rev. `write(client, log)` does the UPDATE and returns the row.
 * → { row } · { missing: true } · { conflict: { by, at, rev, kept_version } }
 */
async function save({ scriptId, scenes, title, body = {}, name, write }) {
  await ensure();
  const base = Number.isInteger(body.base_rev) ? body.base_rev : null;
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const { rows: [cur] } = await client.query('SELECT save_log FROM scripts WHERE id = $1 FOR UPDATE', [scriptId]);
    if (!cur) { await client.query('ROLLBACK'); return { missing: true }; }
    const other = foreignSince(cur.save_log, base, body.tab);
    if (other) {
      const { rows: [v] } = await addVersion(client, scriptId, { scenes, title, by: name, why: `Not saved over ${other.n}’s changes` });
      await client.query('COMMIT');
      return { conflict: { by: other.n, at: other.at, rev: revOf(cur.save_log), kept_version: v?.version_number || null } };
    }
    // "Use mine": base_rev is then the save they were told about, and the text it replaces always goes to Versions first
    if (body.replace === true) await addVersion(client, scriptId, { by: list(cur.save_log).at(-1)?.n, why: `Before ${cleanName(name)} saved their own text over it` });
    const row = await write(client, JSON.stringify(next(cur.save_log, { tab: body.tab, name })));
    if (!row) { await client.query('ROLLBACK'); return { missing: true }; }
    await client.query('COMMIT');
    return { row: strip(row) };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

const conflictBody = (c) => ({ error: `${c.by} changed this script after you opened it, so your last changes were not saved over theirs.`, code: 'conflict', ...c });

module.exports = { ensure, revOf, next, foreignSince, strip, save, conflictBody, cleanTab, KEEP };
