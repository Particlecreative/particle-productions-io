/**
 * Looks after what CP keeps locked (31 Dec 2026):
 *   check()    at every start: is DATA_KEY still the key the data was locked with? If not, this process locks nothing new
 *   sealAll()  after a start and before every nightly backup: anything still readable, or locked the old way, gets CP's own key
 *   unlockAll() the way back before an older version is put on the server (tools/vault.js unlock)
 *   saved      Tomer has the recovery key in a safe place. Only then are the backup files locked: a backup nobody can open is worse
 * Every change is "only if it's still the value I read", so a connection renewed at the same moment is never overwritten.
 */
const db = require('../db');
const vault = require('./vault');
const { COLUMNS, isSealed } = require('./sealedColumns');

const LOCK_ID = 7311226;
const JSON_BOXES = [['studio_settings', 'secrets'], ['medium_upspring_auth', 'sealed'], ['medium_upspring_auth', 'pending']];
const okName = (s) => /^[a-z0-9_]+$/.test(s);
const sealedWith = (v) => (typeof v === 'string' ? (/^(v[12]):[\w+/=]+:[\w+/=]+:[\w+/=]*$/.exec(v)?.[1] || null) : null);

async function getCfg(key) {
  const { rows } = await db.query('SELECT value FROM app_config WHERE key = $1', [key]);
  return rows[0]?.value ?? null;
}
const setCfg = (key, value) => db.query('INSERT INTO app_config (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [key, value]);

/** true = fine (or nothing to check yet). The first process with a key writes down its fingerprint. */
async function check() {
  let want = await getCfg('vault_key_check');
  const have = vault.fingerprint();
  if (!want && have) {
    await db.query("INSERT INTO app_config (key, value) VALUES ('vault_key_check', $1) ON CONFLICT (key) DO NOTHING", [have]);
    want = await getCfg('vault_key_check');
  }
  const ok = !want || want === have;
  vault.block(ok ? null : have ? 'DATA_KEY isn’t the key CP’s data was locked with' : 'DATA_KEY is missing on this server');
  if (!ok) console.error(`[vault] STOP: ${vault.blocked()}. Put the recovery key back as DATA_KEY in .env and restart. Until then connections read as "not connected".`);
  return ok;
}

/** Every locked text in a JSON value, passed through fn. Returns the same reference when nothing changed. */
function deep(v, fn) {
  if (typeof v === 'string') return fn(v);
  if (!v || typeof v !== 'object') return v;
  let changed = false;
  const out = Array.isArray(v) ? [] : {};
  for (const [k, x] of Object.entries(v)) { const y = deep(x, fn); if (y !== x) changed = true; out[k] = y; }
  return changed ? out : v;
}

async function columnsOf(c) {
  const { rows } = await c.query("SELECT table_name AS t, column_name AS c, data_type AS d FROM information_schema.columns WHERE table_schema = 'public'");
  const has = new Set(rows.map((r) => `${r.t}.${r.c}`));
  return {
    settings: COLUMNS.filter((x) => has.has(`settings.${x}`)),
    text: rows.filter((r) => /_sealed$/.test(r.c) && /text|character/.test(r.d) && okName(r.t) && okName(r.c)).map((r) => [r.t, r.c]),
    json: JSON_BOXES.filter(([t, x]) => has.has(`${t}.${x}`)),
  };
}

async function walk({ connection, text, count }) {
  const c = await db.connect();   // a plain client: it sees the table as it really is, without the lock in db.js
  const n = { changed: 0, unreadable: 0 };
  const swap = async (sql, args) => { if ((await c.query(sql, args)).rowCount) n.changed++; };
  const turn = (v) => { try { return text(v); } catch { n.unreadable++; return v; } };
  try {
    if (!count) {
      const { rows } = await c.query('SELECT pg_try_advisory_lock($1) AS ok', [LOCK_ID]);
      if (!rows[0].ok) return { ...n, busy: true };
    }
    const cols = await columnsOf(c);
    for (const col of cols.settings) {
      for (const r of (await c.query(`SELECT brand_id, ${col} AS v FROM settings WHERE ${col} IS NOT NULL`)).rows) {
        let next;
        try { next = connection(r.v); } catch { n.unreadable++; continue; }
        if (!count && next !== r.v) await swap(`UPDATE settings SET ${col} = $1::jsonb WHERE brand_id = $2 AND ${col} = $3::jsonb`, [JSON.stringify(next), r.brand_id, JSON.stringify(r.v)]);
      }
    }
    for (const [t, col] of cols.text) {
      for (const { v } of (await c.query(`SELECT DISTINCT ${col} AS v FROM ${t} WHERE ${col} IS NOT NULL`)).rows) {
        const next = turn(v);
        if (!count && next !== v) await swap(`UPDATE ${t} SET ${col} = $1 WHERE ${col} = $2`, [next, v]);
      }
    }
    for (const [t, col] of cols.json) {
      for (const r of (await c.query(`SELECT ctid::text AS at, ${col} AS v FROM ${t} WHERE ${col} IS NOT NULL`)).rows) {
        const next = deep(r.v, turn);
        if (!count && next !== r.v) await swap(`UPDATE ${t} SET ${col} = $1::jsonb WHERE ctid = $2::tid AND ${col} = $3::jsonb`, [JSON.stringify(next), r.at, JSON.stringify(r.v)]);
      }
    }
    return n;
  } finally {
    if (!count) await c.query('SELECT pg_advisory_unlock($1)', [LOCK_ID]).catch(() => {});
    c.release();
  }
}

/** Lock everything with CP's own key. Safe to run again and again. */
async function sealAll() {
  if (!vault.on() || vault.blocked()) return { changed: 0, unreadable: 0, off: true };
  const again = (v) => (sealedWith(v) === 'v1' ? vault.seal(vault.unseal(v)) : v);
  return walk({ connection: (v) => (isSealed(v) ? (sealedWith(v.sealed) === 'v1' ? { sealed: again(v.sealed) } : v) : { sealed: vault.seal(JSON.stringify(v)) }), text: again });
}
/** Back to how it was before 31 Dec 2026: connections readable, the rest locked with the sign-in secret. */
async function unlockAll() {
  const back = (v) => (sealedWith(v) === 'v2' ? vault.sealOld(vault.unseal(v)) : v);
  return walk({ connection: (v) => (isSealed(v) ? JSON.parse(vault.unseal(v.sealed)) : v), text: back });
}

/** What is locked with what: { readable, old, locked, unreadable } — counts only. */
async function status() {
  const n = { readable: 0, old: 0, locked: 0 };
  const see = (v) => { const w = sealedWith(v); if (w) { n[w === 'v2' ? 'locked' : 'old']++; vault.unseal(v); } return v; };
  const r = await walk({ count: true, connection: (v) => { if (isSealed(v)) see(v.sealed); else n.readable++; return v; }, text: see });
  return { on: vault.on(), problem: vault.blocked(), ...n, unreadable: r.unreadable };
}

// ── the recovery key ────────────────────────────────────────────────────────
async function savedInfo() {
  const v = await getCfg('vault_saved');
  if (!v) return null;
  const s = JSON.parse(v);
  return s.check === vault.fingerprint() ? s : null;   // a new key has to be saved again
}
/** They typed the end of the key back, so it really is written down somewhere. */
async function markSaved(typed, by) {
  const key = vault.recoveryKey();
  if (!key || vault.blocked()) throw Object.assign(new Error('The lock isn’t on yet'), { status: 409 });
  if (String(typed || '').replace(/[\s-]+/g, '').toLowerCase() !== key.slice(-6).toLowerCase()) throw Object.assign(new Error('That isn’t the end of the key. Copy it again and check the last 6 characters'), { status: 400 });
  const s = { at: new Date().toISOString(), by: by || null, check: vault.fingerprint() };
  await setCfg('vault_saved', JSON.stringify(s));
  return s;
}
const lockBackups = async () => vault.on() && !vault.blocked() && !!(await savedInfo());

/** The API's start: check now, lock what's left a minute later (the workers are on the new version by then). */
function start({ delayMs = 60000 } = {}) {
  check().then((ok) => {
    if (!ok || !vault.on()) return;
    setTimeout(() => sealAll().then((r) => { if (r.changed || r.unreadable) console.log(`[vault] locked ${r.changed}${r.unreadable ? `, ${r.unreadable} can't be opened` : ''}`); })
      .catch((e) => console.error('[vault] locking failed:', e.message)), delayMs).unref?.();
  }).catch((e) => console.error('[vault] check failed:', e.message));
}

module.exports = { check, sealAll, unlockAll, status, savedInfo, markSaved, lockBackups, start, deep, sealedWith };
