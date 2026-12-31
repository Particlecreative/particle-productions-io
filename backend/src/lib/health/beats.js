/**
 * "I ran" marks (31 Dec 2026). CP's workers and scheduled jobs leave one here each time, so the Connection health page can tell
 * when one stopped. A mark never holds the job up and never fails it.
 */
const db = require('../../db');

let ready = null;
function ensure() {
  ready = ready || db.query(`CREATE TABLE IF NOT EXISTS job_beats (name TEXT PRIMARY KEY, at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      ok BOOLEAN NOT NULL DEFAULT TRUE, ok_at TIMESTAMPTZ, error TEXT)`).catch((e) => { ready = null; throw e; });
  return ready;
}

async function mark(name, error = null) {
  try {
    await ensure();
    await db.query(`INSERT INTO job_beats (name, at, ok, ok_at, error) VALUES ($1, NOW(), $2, CASE WHEN $2 THEN NOW() END, $3)
      ON CONFLICT (name) DO UPDATE SET at = NOW(), ok = EXCLUDED.ok, ok_at = COALESCE(EXCLUDED.ok_at, job_beats.ok_at), error = EXCLUDED.error`,
    [name, !error, error ? String(error.message || error).slice(0, 300) : null]);
  } catch (e) { console.warn('[beats]', name, e.message); }
}

/** A worker says it's alive: now, then every minute. */
function alive(name) {
  mark(name);
  setInterval(() => mark(name), 60 * 1000).unref?.();
}

async function read() {
  await ensure();
  const { rows } = await db.query('SELECT * FROM job_beats');
  return Object.fromEntries(rows.map(r => [r.name, r]));
}

module.exports = { mark, alive, read };
