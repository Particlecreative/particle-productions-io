/**
 * Nightly database backup to Dropbox (/CP Panel Backup/Database/cp-YYYY-MM-DD.sql.gz.enc).
 * The finance log is finance's record now — the database needs a copy outside the server.
 * Cached media / uploaded ticket files are left out (they can be rebuilt).
 *
 * 31 Dec 2026: the file is locked with CP's own key (lib/vault.js) once the recovery key is saved; until then it's a plain .sql.gz.
 * It also goes up while it is being made, a piece at a time: the file is over 330 MB now and used to be held in memory whole.
 */
const { spawn } = require('child_process');
const { pipeline } = require('stream/promises');
const zlib = require('zlib');
const db = require('../../db');
const vault = require('../vault');
const W = require('../creative/week');

const EXCLUDE_DATA = ['creative_media_cache', 'studio_ticket_files'];
const CHUNK = 32 * 1024 * 1024;

/** One Dropbox call for a piece, tried three times. "I already have that piece" counts as done. */
async function send(token, what, arg, body, after) {
  for (let go = 1; ; go++) {
    let status = 0, text = '';
    try {
      const r = await fetch(`https://content.dropboxapi.com/2/files/${what}`, {
        method: 'POST', body, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream', 'Dropbox-API-Arg': JSON.stringify(arg) },
      });
      if (r.ok) return r.json().catch(() => null);
      status = r.status; text = (await r.text()).slice(0, 300);
      if (status === 409 && after != null && new RegExp(`"correct_offset":\\s*${after}\\b`).test(text)) return null;
    } catch (e) { text = e.message; }
    if (go >= 3 || (status && status !== 429 && status < 500)) throw new Error(`Dropbox ${what} ${status || 'failed'}: ${text.slice(0, 200)}`);
    await new Promise((ok) => setTimeout(ok, go * 2000));
  }
}

/** Everything the stream gives, to one Dropbox file. The file appears only at the end, after `complete()` said the source was whole. */
async function uploadStream(token, path, source, { complete = async () => {}, chunk = CHUNK } = {}) {
  let held = [], size = 0, offset = 0, session = null;
  const push = async () => {
    const buf = Buffer.concat(held); held = []; size = 0;
    if (!session) session = (await send(token, 'upload_session/start', {}, buf)).session_id;
    else await send(token, 'upload_session/append_v2', { cursor: { session_id: session, offset } }, buf, offset + buf.length);
    offset += buf.length;
  };
  for await (const c of source) { held.push(c); size += c.length; if (size >= chunk) await push(); }
  await complete();
  if (size || !session) await push();
  await send(token, 'upload_session/finish', { cursor: { session_id: session, offset }, commit: { path, mode: 'overwrite', mute: true } }, Buffer.alloc(0));
  return offset;
}

async function run({ timeoutMs = 25 * 60 * 1000 } = {}) {
  const token = await require('../../routes/drive').getDropboxToken();
  if (!token) throw new Error('Dropbox is not connected');
  const upkeep = require('../vaultUpkeep');
  await upkeep.sealAll().catch((e) => console.error('[vault] locking before the backup failed:', e.message));
  const locked = await upkeep.lockBackups();
  const path = `/CP Panel Backup/Database/cp-${W.localDate(Date.now())}.sql.gz${locked ? '.enc' : ''}`;

  const target = new URL(process.env.DATABASE_URL), password = decodeURIComponent(target.password);
  target.password = '';   // the password goes in the environment: a command line can be read by anyone on the server
  const p = spawn('pg_dump', ['--no-owner', '--no-acl', ...EXCLUDE_DATA.map(t => `--exclude-table-data=${t}`), target.toString()], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PGPASSWORD: password } });
  let err = '';
  p.stderr.on('data', d => { err += d.toString(); });
  const exited = new Promise((resolve, reject) => {
    p.on('error', reject);
    p.on('close', code => (code === 0 ? resolve() : reject(new Error(`pg_dump exited ${code}: ${err.slice(0, 300)}`))));
  });
  exited.catch(() => {});   // reported through complete()
  const timer = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
  let bytes = 0;
  try {
    await pipeline(p.stdout, zlib.createGzip({ level: 6 }), ...(locked ? [vault.lockStream()] : []),
      async (source) => { bytes = await uploadStream(token, path, source, { complete: () => exited }); });
  } finally { clearTimeout(timer); if (p.exitCode === null) p.kill('SIGKILL'); }
  await db.query(`INSERT INTO app_config (key, value) VALUES ('db_backup_last', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [JSON.stringify({ at: new Date().toISOString(), path, bytes, locked })]);
  return { path, bytes, locked };
}

module.exports = { run, uploadStream };
