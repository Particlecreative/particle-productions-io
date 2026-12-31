/**
 * Every service and job CP depends on, and one cheap way to ask each "do you still work?" (31 Dec 2026). They only read.
 *
 * run(prev) gets the facts it kept last time and → { state: 'ok' | 'warn' | 'off', says, quiet } or throws. `says` is what the person reads. quiet: shown on the page, no alert.
 * A thrown error is sorted by reason(): 'refused' (the sign-in or key no longer works — someone has to act) or 'unreachable'
 * (no answer — usually passes by itself). needs = what to do when it's refused.
 */
const crypto = require('crypto');
const fs = require('fs');
const db = require('../../db');
const beats = require('./beats');

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const fail = (message, kind) => Object.assign(new Error(message), { kind });
const ok = (says = null) => ({ state: 'ok', says });
const warn = (says, more = {}) => ({ state: 'warn', says, ...more });
const off = (says = 'Not set up') => ({ state: 'off', says });
const age = (t) => (t ? Date.now() - new Date(t).getTime() : Infinity);
const num = (n) => Math.round(Number(n)).toLocaleString('en-US');

/** Refused (someone has to act) or unreachable (wait)? From the error's own words. (pure) */
function reason(e) {
  if (e?.kind) return e.kind;
  const status = Number(e?.status || e?.statusCode || e?.code || e?.response?.status) || 0;
  const text = `${e?.message || e} ${e?.response?.data?.error || ''}`;
  if (/credit balance|billing|payment required|quota exceeded|insufficient.{0,12}(credit|fund|quota)|RESOURCE_EXHAUSTED|prepay/i.test(text) || status === 402) return 'credit';
  if (status === 429 || status >= 500 || /timed? ?out|ECONN|ENOTFOUND|EAI_AGAIN|fetch failed|socket|network|unreachable|\b(429|5\d\d)\b/i.test(text)) return 'unreachable';
  if ([401, 403].includes(status) || /invalid_grant|invalid_auth|unauthori[sz]ed|not authenticated|invalid.{0,12}(token|key|grant|credential)|expired|revoked|not connected|no longer|forbidden|permission|account_inactive|\b40[13]\b/i.test(text)) return 'refused';
  return 'unreachable';
}
/** A technical message without anything secret in it. (pure) */
const tidy = (e) => String(e?.message || e || '').replace(/\s+/g, ' ').replace(/([?&](?:key|token|access_token|api_key)=)[^&\s"]+/gi, '$1…')
  .replace(/\b(?:Bearer|Basic)\s+\S+/gi, '…').replace(/\b(?:sk|pk|xox[a-z]|figd|AIza|ya29|eyJ)[A-Za-z0-9_\-.]{4,}/g, '…').replace(/[A-Za-z0-9_\-.]{32,}/g, '…').trim().slice(0, 240);

async function http(url, init = {}) {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(20000) });
  const body = await r.json().catch(() => null);
  if (!r.ok) throw Object.assign(new Error(`${r.status} ${body?.error?.message || body?.message || body?.detail?.status || ''}`.trim()), { status: r.status });
  return { body, headers: r.headers };
}
/** The status() shape most of CP's own clients answer with. */
function fromStatus(s, says = null) {
  if (s?.configured === false) return off();
  if (!s?.connected || s.error) throw fail(s?.error || s?.reason || s?.last_error || 'Not connected', s?.connected === false && !s?.error && !s?.reason && !s?.last_error ? 'refused' : undefined);
  return ok(says);
}

const SETTINGS = { label: 'Open Integrations', to: '/settings?tab=integrations' };
const STUDIO = { label: 'Open Studio connections', to: '/studio?tab=connections' };
const CAPTAIN = { label: 'Open the Captain’s settings', to: '/captain?tab=settings' };
const KEY = (name) => `CP needs a new ${name} key on the server.`;

const GROUPS = [
  { id: 'work', label: 'Tickets and files' },
  { id: 'team', label: 'Messages and team' },
  { id: 'ai', label: 'AI' },
  { id: 'data', label: 'Ads, TV and rates' },
  { id: 'cp', label: 'CP itself' },
];

const CHECKS = [
  // ── Tickets and files
  { id: 'monday', group: 'work', name: 'Monday', what: 'Studio, tickets, Time tracking, new tickets', every: 10, needs: KEY('Monday'),
    run: async () => { await require('../monday').mondayQuery('query { me { id } }', {}, { retries: 1, timeoutMs: 20000 }); return ok(); } },
  { id: 'monday_captain', group: 'work', name: 'Monday: Captain Caption', what: 'His notes on tickets', every: 30, needs: KEY('Captain Monday'),
    run: async () => fromStatus(await require('../captain/monday').status()) },
  { id: 'frameio', group: 'work', name: 'Frame.io', what: 'Videos in Creative Weekly, Studio and My reel', every: 30, needs: 'Connect Frame.io again.', fix: { label: 'Open Creative Weekly', to: '/creative-reports' },
    run: async () => fromStatus(await require('../creative/providers/frameio').status()) },
  { id: 'frameio_captain', group: 'work', name: 'Frame.io: Captain Caption', what: 'Checking videos and leaving comments', every: 30, needs: 'Connect his Frame.io again.', fix: CAPTAIN,
    run: async () => fromStatus(await require('../captain/frameio').status()) },
  { id: 'figma', group: 'work', name: 'Figma', what: 'Captain Caption on designs, and Swipe', every: 30, needs: KEY('Figma'),
    run: figma },
  { id: 'dropbox', group: 'work', name: 'Dropbox', what: 'Ticket folders, Brand kit, backups', every: 15, needs: 'Connect Dropbox again.', fix: SETTINGS,
    run: async () => {
      const token = await require('../../routes/drive').getDropboxToken();
      if (!token) throw fail('Not connected', 'refused');
      const { body } = await http('https://api.dropboxapi.com/2/users/get_space_usage', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
      const all = Number(body?.allocation?.allocated) || 0;
      const used = Number(body?.allocation?.used ?? body?.used) || 0;
      if (all && used / all > 0.95) return warn(`Almost full: ${Math.round((used / all) * 100)}% used`);
      return ok(all ? `${Math.round((used / all) * 100)}% full` : null);
    } },
  { id: 'drive', group: 'work', name: 'Google Drive', what: 'Contracts, invoices, script pictures', every: 15, needs: 'Connect Google again.', fix: SETTINGS,
    run: async () => {
      const d = await require('../../routes/drive').driveClient();
      if (!d) throw fail('Not connected', 'refused');
      const { storageQuota: q = {} } = (await d.about.get({ fields: 'storageQuota(limit,usage)' })).data;
      const used = Number(q.limit) ? Number(q.usage) / Number(q.limit) : 0;
      return used > 0.95 ? warn(`Almost full: ${Math.round(used * 100)}% used`) : ok();
    } },

  // ── Messages and team
  { id: 'gmail', group: 'team', name: 'Gmail', what: 'Finance e-mails, contracts, the TV agency’s reports', every: 15, needs: 'Connect Google again.', fix: SETTINGS,
    run: async () => { const g = await require('../../routes/gmail').getGmailClient(); await g.users.getProfile({ userId: 'me' }); return ok(); } },
  { id: 'slack', group: 'team', name: 'Slack', what: 'Alerts and direct messages', every: 30, needs: KEY('Slack'), fix: { label: 'Open the Slack app', href: 'https://api.slack.com/apps' },
    run: async () => {
      if (!process.env.SLACK_BOT_TOKEN) return off();
      const { body, headers } = await http('https://slack.com/api/auth.test', { method: 'POST', headers: { Authorization: `Bearer ${process.env.SLACK_BOT_TOKEN}` } });
      if (!body?.ok) throw fail(`Slack says ${body?.error}`, /ratelimited|internal|unavailable/.test(body?.error || '') ? 'unreachable' : 'refused');
      const scopes = String(headers.get('x-oauth-scopes') || '').split(',');
      return scopes.includes('users:read.email') ? ok() : warn('Can’t send the team direct messages. The Slack app needs the permission users:read.email.', { quiet: true, fix: true });
    } },
  { id: 'bamboohr', group: 'team', name: 'BambooHR', what: 'Clock in and out, time off, timesheets', every: 30, needs: 'Paste a new BambooHR key.', fix: STUDIO,
    run: async () => {
      const b = require('../studio/bamboohr');
      const c = await b.creds();
      if (!c) return off();
      const n = (await b.testConnection(c)).employees_visible;
      return n ? ok(`${n} people`) : warn('Connected, but it shows no people');
    } },
  { id: 'team_monday', group: 'team', name: 'The team’s Monday sign-ins', what: 'Tickets go out under each person’s own name', every: 360, needs: 'They connect again from their profile menu in CP.',
    run: teamMonday },

  // ── AI
  { id: 'claude', group: 'ai', name: 'Claude', what: 'Medium, script reading, briefs, Captain Caption', every: 240, needs: KEY('Claude'), fix: { label: 'Open Claude billing', href: 'https://console.anthropic.com/settings/billing' },
    run: async () => {   // one word, so an empty balance shows too (a key on its own always looks fine)
      if (!process.env.ANTHROPIC_API_KEY) return off();
      await require('../anthropic').getAnthropic('cp.health').messages.create({ model: 'claude-haiku-5-5', max_tokens: 1, messages: [{ role: 'user', content: 'ok' }] }, { timeout: 20000 });
      return ok();
    } },
  { id: 'gemini', group: 'ai', name: 'Gemini', what: 'Captain Caption watching videos', every: 240, needs: KEY('Gemini'), fix: { label: 'Open Google AI Studio', href: 'https://aistudio.google.com/billing' },
    run: async () => {
      if (!process.env.GEMINI_API_KEY) return off();
      const d = await http('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent', {
        method: 'POST', headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'ok' }] }], generationConfig: { maxOutputTokens: 1 } }),
      });
      await require('../ai/meter').gemini(d?.usageMetadata, { feature: 'cp.health', model: 'gemini-3.8-flash' });
      return ok();
    } },
  { id: 'higgsfield', group: 'ai', name: 'Higgsfield', what: 'Script pictures and Swipe', every: 60, needs: 'Connect Higgsfield again.', fix: SETTINGS,
    run: async () => {
      const s = await require('../higgsfield').status({ live: true });
      if (!s.connected || s.error) throw fail(s.error || 'Not connected', s.connected ? undefined : 'refused');
      if (s.credits == null) return ok();
      return s.credits < 200 ? warn(`Only ${num(s.credits)} credits left`) : ok(`${num(s.credits)} credits left`);
    } },
  { id: 'elevenlabs', group: 'ai', name: 'ElevenLabs', what: 'Voices in Scripts', every: 240, needs: KEY('ElevenLabs'),
    run: async () => {
      if (!process.env.ELEVENLABS_API_KEY) return off();
      await http('https://api.elevenlabs.io/v1/voices', { headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY } });
      return ok();
    } },

  // ── Ads, TV and rates
  { id: 'afterlife', group: 'data', name: 'AfterLife', what: 'Ads Library, winners in Medium, On Air', every: 30, needs: KEY('AfterLife'),
    run: async () => fromStatus(await require('../medium/afterlife').status()) },
  { id: 'brain_tv', group: 'data', name: 'Particle Brain: TV numbers', what: 'On Air, copied every hour', every: 30, needs: KEY('Particle Brain'),
    run: async () => {
      const s = await require('../onair/brain').status();
      if (!s.configured) return off();
      if (s.sync && !s.sync.ok) throw fail(s.sync.error || 'The last copy failed');
      return late(s.sync?.at, 3 * HOUR, 'The numbers were last copied');
    } },
  { id: 'tv_mail', group: 'data', name: 'TV agency reports', what: 'On Air, read from Gmail every day at 17:00', every: 60, needs: 'Connect Google again.', fix: SETTINGS,
    run: async () => {
      const s = await require('../onair/tvMail').getState('tv_sync');
      if (s && s.ok === false) throw fail(s.error || 'The last read failed');
      return late(s?.at, 27 * HOUR, 'The reports were last read');
    } },
  { id: 'upspring', group: 'data', name: 'Upspring', what: 'Market Watch and competitor ads in Medium', every: 120, needs: 'Connect Upspring again.', fix: { label: 'Open Medium', to: '/medium' },
    run: async () => {
      const api = await require('../medium/upspring').status();
      const acc = await require('../medium/upspringAccount').status();
      if (!api.connected) throw fail(api.reason || 'Not connected');
      if (!acc.connected) throw fail(acc.last_error || 'The Upspring account isn’t connected', 'refused');
      return acc.last_error ? warn('Our own ads’ numbers didn’t come through last time') : ok();
    } },
  { id: 'fx', group: 'data', name: 'Bank of Israel', what: 'Dollar rate for budgets', every: 240,
    run: async () => {
      const { rows } = await db.query('SELECT MAX(rate_date)::text AS d FROM fx_rates');
      const d = rows[0]?.d;
      // no rates on Fridays, Saturdays and holidays, so a few days' gap is normal
      return !d || age(`${d}T12:00:00Z`) > 7 * 24 * HOUR ? warn(d ? `The newest rate is from ${day(d)}` : 'No rates yet') : ok(`Rate of ${day(d)}`);
    } },
  { id: 'tmdb', group: 'data', name: 'TMDB', what: 'The film still for the line of the day', every: 720, needs: 'Paste a new TMDB key.', fix: STUDIO,
    run: async () => {
      const key = process.env.TMDB_API_KEY || (await require('../studio/secrets').getSecret('tmdb'))?.api_key;
      if (!key) return off();
      const bearer = key.length > 60;
      await http(`https://api.themoviedb.org/3/configuration${bearer ? '' : `?api_key=${encodeURIComponent(key)}`}`, bearer ? { headers: { Authorization: `Bearer ${key}` } } : {});
      return ok();
    } },

  // ── CP itself
  { id: 'captain_worker', group: 'cp', name: 'Captain Caption and Medium', what: 'The part of CP that checks files, writes briefs and sends notifications', every: 5, needs: 'It has to be restarted on the server.',
    run: async () => worker('captain-worker', 'captain_jobs') },
  { id: 'swipe_worker', group: 'cp', name: 'Swipe', what: 'The part of CP that makes ad drafts', every: 5, needs: 'It has to be restarted on the server.',
    run: async () => worker('swipe-worker', 'swipe_jobs') },
  { id: 'backup_db', group: 'cp', name: 'CP’s nightly backup', what: 'Every night at 03:30, to Dropbox', every: 60, needs: 'Connect Dropbox again.', fix: SETTINGS,
    run: async () => {
      const { rows } = await db.query("SELECT value FROM app_config WHERE key = 'db_backup_last'");
      const b = rows[0] ? JSON.parse(rows[0].value) : null;
      if (age(b?.at) > 26 * HOUR) return warn(b ? `The last one is from ${day(b.at)}` : 'There is no backup yet');
      if (!b.locked) return warn(`Made ${day(b.at)}, but not locked. Save the recovery key to lock the next ones.`, { quiet: true, fix: true });
      return ok(`Made ${day(b.at)}, ${num(b.bytes / 1e6)} MB, locked`);
    } },
  { id: 'backup_files', group: 'cp', name: 'Google Drive backup', what: 'Every night at 21:00, to Dropbox', every: 60, needs: 'Connect Google and Dropbox again.', fix: SETTINGS,
    run: async () => {
      const { rows } = await db.query("SELECT dropbox_backup_at AS at FROM settings WHERE brand_id = 'particle'");
      return late(rows[0]?.at, 26 * HOUR, 'The last one finished');
    } },
  { id: 'mail_out', group: 'cp', name: 'Finance e-mails', what: 'Waiting to go out, or given up on', every: 10,
    run: async () => {
      const { rows } = await db.query(`SELECT COUNT(*) FILTER (WHERE status = 'failed' AND created_at > NOW() - INTERVAL '7 days')::int AS failed,
        COUNT(*) FILTER (WHERE status = 'queued' AND created_at < NOW() - INTERVAL '1 hour')::int AS stuck FROM email_outbox`);
      const { failed, stuck } = rows[0];
      const one = (n, s) => `${n} e-mail${n === 1 ? '' : 's'} ${s}`;
      return failed || stuck ? warn([failed && one(failed, 'never went out this week'), stuck && one(stuck, 'waiting more than an hour')].filter(Boolean).join(', '), { fix: true }) : ok('Nothing waiting');
    }, fix: { label: 'Open Finance', to: '/finance' } },
  { id: 'library', group: 'cp', name: 'TV Library', what: 'The TV Commercials sheet (every 15 minutes) and the digital versions (hourly)', every: 30, needs: 'Connect Google again.', fix: SETTINGS,
    run: async () => {
      const { rows } = await db.query('SELECT MIN(last_synced_at) AS at FROM library_sources');
      const d = (await beats.read())['library-digital'];
      if (d && !d.ok) return warn(`The digital versions didn’t update: ${tidy(d.error)}`);
      return rows[0]?.at ? late(rows[0].at, 2 * HOUR, 'The sheet was last read') : off('No sheet connected');
    } },
  { id: 'disk', group: 'cp', name: 'Server space', what: 'Room for files, backups and updates', every: 60, needs: 'Old files on the server have to be cleaned.',
    run: async () => {
      const s = fs.statfsSync('/');
      const free = (s.bavail * s.bsize) / 1e9;
      const says = `${num(free)} GB free of ${num((s.blocks * s.bsize) / 1e9)}`;
      if (free < 2) throw fail(`Almost no space: ${says}`, 'refused');
      return free < 7 ? warn(`Getting full: ${says}`) : ok(says);
    } },
  { id: 'vault', group: 'cp', name: 'Locked passwords and keys', what: 'CP can open the connections it keeps', every: 360, needs: 'The recovery key has to go back on the server.', fix: SETTINGS,
    run: async () => {
      const s = await require('../vaultUpkeep').status();
      if (s.problem) throw fail(s.problem, 'refused');
      if (s.unreadable) throw fail(`${s.unreadable} can’t be opened`, 'refused');
      if (!s.on) return warn('The lock isn’t on');
      return ok(`${s.locked} locked`);
    } },
];

const day = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Jerusalem' });
const when = (t) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' });
/** Something that should happen on a clock: fine, or how long ago it last did. */
function late(at, max, lead) {
  if (!at) return warn('It hasn’t run yet', { quiet: true });
  return age(at) > max ? warn(`${lead} ${when(at)}`) : ok(`Last ${when(at)}`);
}

/** A worker is well when it said so in the last few minutes and no job has been waiting for half an hour. */
async function worker(name, table) {
  const b = (await beats.read())[name];
  if (!b) return warn('It hasn’t reported yet', { quiet: true });
  if (age(b.at) > 6 * MIN) throw fail(`No sign of life since ${when(b.at)}`, 'refused');
  const { rows } = await db.query(`SELECT COUNT(*)::int AS n FROM ${table} WHERE status = 'queued' AND run_after < NOW() - INTERVAL '30 minutes'`);
  return rows[0].n > 0 ? warn(`${rows[0].n} job${rows[0].n === 1 ? ' has' : 's have'} been waiting for more than half an hour`) : ok('Running');
}

/** Figma keys last 90 days at most, and Figma doesn't say when one ends. So CP remembers when it first saw this one. */
async function figma(prev = {}) {
  const r = fromStatus(await require('../captain/figma').status());
  if (r.state !== 'ok') return r;
  const key = crypto.createHash('sha256').update(`figma:${process.env.CAPTAIN_FIGMA_TOKEN || ''}`).digest('hex').slice(0, 12);
  let since = prev.key === key ? prev.since : null;
  if (!since) {
    // the very first look: the key is as old as his first design check. Later a different key means a new one, from today.
    const { rows } = prev.key ? { rows: [] } : await db.query("SELECT MIN(created_at) AS at FROM captain_checks WHERE discipline = 'design'").catch(() => ({ rows: [] }));
    since = rows[0]?.at && age(rows[0].at) < 90 * 24 * HOUR ? new Date(rows[0].at).toISOString() : new Date().toISOString();
  }
  return { ...figmaLeft(since), facts: { key, since } };
}
/** (pure) */
function figmaLeft(since, now = Date.now()) {
  const ends = new Date(since).getTime() + 90 * 24 * HOUR;
  const days = Math.ceil((ends - now) / (24 * HOUR));
  return days <= 14 ? warn(`Figma keys last 90 days. This one stops around ${day(ends)}: put a new one on the server before then.`) : ok(`Key good until about ${day(ends)}`);
}

/** Each person's Monday sign-in. When Monday refuses one, CP drops it and uses its own account, so nobody notices: here they do. */
async function teamMonday(prev = {}) {
  const mu = require('../mondayUser');
  const list = await mu.connectedUsers();
  const { rows: people } = await db.query("SELECT id::text AS id, name, role FROM users WHERE deleted_at IS NULL AND COALESCE(active, true) AND role <> 'Accounting'");
  const active = new Map(people.map(p => [p.id, p.name]));
  const connected = list.filter(u => active.has(String(u.user_id)));
  const broken = [];
  for (const u of connected) {
    const t = await mu.tokenFor(u.user_id, { touch: false });
    if (!t) { broken.push(active.get(String(u.user_id))); continue; }
    try { await require('../monday').mondayQuery('query { me { id } }', {}, { token: t.token, retries: 1, timeoutMs: 15000 }); } catch (e) { if (reason(e) === 'refused') broken.push(active.get(String(u.user_id))); }
  }
  // someone who was connected in the last two weeks and isn't any more
  const now = Date.now();
  const known = Object.fromEntries(Object.entries(prev.known || {}).filter(([id, t]) => active.has(id) && now - t < 14 * 24 * HOUR));
  for (const u of connected) known[String(u.user_id)] = now;
  const lost = Object.keys(known).filter(id => known[id] !== now);
  const names = [...new Set([...broken, ...lost.map(id => active.get(id))])].filter(Boolean);
  const facts = { known };
  if (names.length) return { ...warn(`${names.join(', ')} ${names.length === 1 ? 'has' : 'have'} to connect Monday again. Until then their tickets go out under CP’s name.`), facts };
  const never = people.length - connected.length;
  return { ...ok(`${connected.length} connected${never ? `, ${never} never did` : ''}`), facts };
}

module.exports = { CHECKS, GROUPS, reason, tidy, figmaLeft, late };
