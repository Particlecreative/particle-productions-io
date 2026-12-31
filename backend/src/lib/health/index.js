/**
 * Connection health (31 Dec 2026): asks every service and job whether it works, remembers the answer, and tells the admins once when
 * one stops and once when it's back. A single failed try is never an alert: a refused sign-in has to fail for ~5 minutes, a service
 * that doesn't answer for ~15. Alerts: CP's bell for admins and a Slack message to CP's owner; if Slack fails, an e-mail.
 */
const db = require('../../db');
const { CHECKS, GROUPS, reason, tidy } = require('./checks');

const MIN = 60 * 1000;
const PAGE = '/settings?tab=health';
const WAIT = { unreachable: 12 * MIN, refused: 4 * MIN, credit: 4 * MIN };   // looked at every 5 minutes
const REMIND = 24 * 60 * MIN;

let ready = null;
function ensure() {
  ready = ready || db.query(`CREATE TABLE IF NOT EXISTS connection_health (
      id TEXT PRIMARY KEY, state TEXT NOT NULL, says TEXT, quiet BOOLEAN NOT NULL DEFAULT FALSE, fix BOOLEAN NOT NULL DEFAULT FALSE,
      kind TEXT, error TEXT, facts JSONB, checked_at TIMESTAMPTZ NOT NULL, since TIMESTAMPTZ NOT NULL, failing_since TIMESTAMPTZ, told_state TEXT, told_at TIMESTAMPTZ)`)
    .then(() => db.query(`CREATE TABLE IF NOT EXISTS connection_incidents (
      id SERIAL PRIMARY KEY, check_id TEXT NOT NULL, kind TEXT, started_at TIMESTAMPTZ NOT NULL, ended_at TIMESTAMPTZ)`))
    .catch((e) => { ready = null; throw e; });
  return ready;
}

const ms = (t) => (t ? new Date(t).getTime() : 0);

/** What we knew + what we just heard → the new row, and what to tell people: 'down' | 'warn' | 'back' | 'still' | null. (pure) */
function step(prev, heard, now = Date.now()) {
  const at = new Date(now).toISOString();
  const row = {
    says: heard.says || null, quiet: !!heard.quiet, fix: !!heard.fix, kind: heard.kind || null, error: heard.error || null,
    facts: heard.facts || prev?.facts || null, checked_at: at, failing_since: null, told_state: prev?.told_state || null, told_at: prev?.told_at || null,
  };
  if (heard.state === 'down') {
    row.failing_since = prev?.failing_since || at;
    // not sure yet: keep what we had and look again in a few minutes
    if (prev?.state !== 'down' && now - ms(row.failing_since) < (WAIT[heard.kind] ?? WAIT.unreachable)) {
      return { row: { ...row, state: prev?.state || 'trying', says: prev?.says || null, quiet: !!prev?.quiet, fix: !!prev?.fix, since: prev?.since || at }, tell: null, incident: null };
    }
    row.state = 'down';
    row.since = prev?.state === 'down' ? prev.since : row.failing_since;
  } else {
    row.state = heard.state;
    row.since = prev?.state === heard.state ? prev.since : at;
  }
  const was = row.told_state;
  let tell = null;
  if (row.state === 'down') tell = was !== 'down' ? 'down' : now - ms(row.told_at) >= REMIND ? 'still' : null;
  else if (was === 'down') tell = 'back';   // back but running low: the warning follows on the next look
  else if (row.state === 'warn' && !row.quiet && was !== 'warn') tell = 'warn';
  if (tell) { row.told_state = tell === 'back' ? null : row.state; row.told_at = at; } else if (['ok', 'off'].includes(row.state) || row.quiet) row.told_state = null;
  const incident = row.state === 'down' && prev?.state !== 'down' ? 'open' : row.state !== 'down' && prev?.state === 'down' ? 'close' : null;
  return { row, tell, incident };
}

/** Time for another look? A failing one every few minutes, the rest each at its own pace. (pure) */
function due(check, prev, now = Date.now()) {
  if (!prev) return true;
  const gap = prev.failing_since ? (prev.state === 'down' ? 9 : 4) : check.every - 1;
  return now - ms(prev.checked_at) >= gap * MIN;
}

const long = (t) => { const m = Math.max(1, Math.round(t / MIN)); return m < 90 ? `${m} minute${m === 1 ? '' : 's'}` : m < 48 * 60 ? `${Math.round(m / 60)} hours` : `${Math.round(m / 1440)} days`; };
/** What to do about it, in words. (pure) */
function todo(check, row) {
  if (row.kind === 'credit') return `${check.name}’s credit is used up. Add credit to its account.`;
  if (row.kind === 'refused') return check.needs || null;
  return `${check.name} isn’t answering. This usually passes by itself.`;
}
/** Everything there is to say this time, as one message. (pure) */
function message(list, now = Date.now()) {
  const line = ({ check, row, tell, prev }) => ({
    down: `⚠️ ${check.name} stopped working. It affects: ${check.what}. ${todo(check, row) || ''}`.trim(),
    still: `⚠️ ${check.name} still isn’t working, for ${long(now - ms(row.since))} now. ${todo(check, row) || ''}`.trim(),
    warn: `🔸 ${check.name}: ${row.says}`,
    back: `✅ ${check.name} works again. It was down for ${long(now - ms(prev?.since))}.`,
  }[tell]);
  return list.map(line).join('\n');
}

async function tell(list) {
  if (!list.length) return;
  const text = message(list);
  const { rows } = await db.query("SELECT id, email, super_admin FROM users WHERE role = 'Admin' AND deleted_at IS NULL AND COALESCE(active, true)");
  await require('../notify/store').notify({ userIds: rows.map(r => r.id), type: 'connection', message: text, link: PAGE,
    meta: { good: list.every(x => x.tell === 'back') } }).catch(e => console.warn('[health] bell:', e.message));
  if (await require('../notify/slackDm').dmOwner(text, PAGE)) return;
  const to = rows.filter(r => r.super_admin && r.email).map(r => r.email);
  const mailer = require('../finance/mailer');
  const first = list[0];
  if (to.length) await mailer.queue({ kind: 'connection', to, noShadow: true, subject: list.length === 1 ? `CP: ${first.check.name} ${first.tell === 'back' ? 'works again' : 'needs attention'}` : `CP: ${list.length} connections changed`,
    html: `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.6">${mailer.esc(text).replace(/\n/g, '<br>')}</div>` }).catch(e => console.warn('[health] mail:', e.message));
}

async function ask(check, prev) {
  let timer;
  try {
    return await Promise.race([check.run(prev?.facts || {}), new Promise((_, no) => { timer = setTimeout(() => no(Object.assign(new Error('No answer in 45 seconds'), { kind: 'unreachable' })), 45000); })]);
  } catch (e) { return { state: 'down', kind: reason(e), error: tidy(e) }; } finally { clearTimeout(timer); }
}

const COLS = ['state', 'says', 'quiet', 'fix', 'kind', 'error', 'facts', 'checked_at', 'since', 'failing_since', 'told_state', 'told_at'];
async function save(id, row) {
  await db.query(`INSERT INTO connection_health (id, ${COLS.join(', ')}) VALUES ($1, ${COLS.map((_, i) => `$${i + 2}`).join(', ')})
    ON CONFLICT (id) DO UPDATE SET ${COLS.map(c => `${c} = EXCLUDED.${c}`).join(', ')}`, [id, ...COLS.map(c => (c === 'facts' ? (row.facts ? JSON.stringify(row.facts) : null) : row[c] ?? null))]);
}

let running = null;
/** Look at what's due (or everything), four at a time. One run at a time. */
function run({ all = false, only = null } = {}) {
  if (running) return running;
  running = (async () => {
    await ensure();
    const { rows } = await db.query('SELECT * FROM connection_health');
    const before = new Map(rows.map(r => [r.id, r]));
    const queue = CHECKS.filter(c => (only ? c.id === only : all || due(c, before.get(c.id))));
    const news = [];
    const total = queue.length;
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let c = queue.shift(); c; c = queue.shift()) {
        const prev = before.get(c.id) || null;
        const r = step(prev, await ask(c, prev));
        if (r.incident === 'open') await db.query('INSERT INTO connection_incidents (check_id, kind, started_at) VALUES ($1, $2, $3)', [c.id, r.row.kind, r.row.since]);
        if (r.incident === 'close') await db.query('UPDATE connection_incidents SET ended_at = NOW() WHERE check_id = $1 AND ended_at IS NULL', [c.id]);
        await save(c.id, r.row);
        if (r.tell) news.push({ check: c, row: r.row, tell: r.tell, prev });
      }
    }));
    await tell(news);
    return { looked: total, told: news.length };
  })().finally(() => { running = null; });
  return running;
}

/** For the page: every check with its answer, and the last 30 days' problems. */
async function overview() {
  await ensure();
  const [{ rows }, { rows: past }] = await Promise.all([
    db.query('SELECT * FROM connection_health'),
    db.query("SELECT check_id, kind, started_at, ended_at FROM connection_incidents WHERE COALESCE(ended_at, NOW()) > NOW() - INTERVAL '30 days' ORDER BY started_at DESC LIMIT 20"),
  ]);
  const by = new Map(rows.map(r => [r.id, r]));
  const name = new Map(CHECKS.map(c => [c.id, c.name]));
  return {
    groups: GROUPS,
    checks: CHECKS.map((c) => {
      const r = by.get(c.id);
      const down = r?.state === 'down';
      return {
        id: c.id, group: c.group, name: c.name, what: c.what, every: c.every, state: r?.state || 'waiting', says: down ? todo(c, r) : r?.says || null,
        fix: (down && r.kind !== 'unreachable') || (r?.state === 'warn' && r.fix) ? c.fix || null : null, trying: !!r?.failing_since && !down,
        since: r?.since || null, checked_at: r?.checked_at || null, detail: r?.error || null,
      };
    }),
    past: past.filter(p => name.has(p.check_id)).map(p => ({ name: name.get(p.check_id), kind: p.kind, started_at: p.started_at, ended_at: p.ended_at })),
  };
}

/** The API's clock: every 5 minutes, and a minute after CP starts. */
function schedule(cron) {
  const go = () => run().catch(e => console.warn('[health]', e.message));
  cron.schedule('*/5 * * * *', go);
  setTimeout(go, 60 * 1000).unref?.();
}

module.exports = { run, overview, schedule, step, due, message, todo };
