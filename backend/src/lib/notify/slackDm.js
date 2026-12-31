/**
 * Slack direct messages for CP notifications (Tomer, 2 Dec 2026: "build the rest" — mentions, assignments and client
 * approvals should reach people in Slack too, not only CP's bell).
 *
 * Uses the workspace bot (SLACK_BOT_TOKEN — the same one Contracts already DMs with). A CP user is matched to their Slack
 * account by their CP e-mail (users.lookupByEmail, cached a day). If the bot can't look people up (missing scope) or a
 * person isn't in Slack, nothing is sent and nothing breaks — the bell still has it.
 */
const db = require('../../db');

const API = 'https://slack.com/api';
const DAY = 24 * 3600 * 1000;
const cache = new Map();          // email → { id, at }
let disabled = null;              // a reason, once the bot shows it can't look people up
const SITE = process.env.PUBLIC_APP_URL || 'https://particlepdio.particleface.com';

async function call(method, body, { get = false } = {}) {
  const token = process.env.SLACK_BOT_TOKEN;
  if (!token) return { ok: false, error: 'no_token' };
  const url = get ? `${API}/${method}?${new URLSearchParams(body)}` : `${API}/${method}`;
  const r = await fetch(url, {
    method: get ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${token}`, ...(get ? {} : { 'Content-Type': 'application/json; charset=utf-8' }) },
    body: get ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  return r.json().catch(() => ({ ok: false, error: `http_${r.status}` }));
}

/** A CP e-mail → the person's Slack user id (or null). */
async function slackIdFor(email) {
  const key = String(email || '').trim().toLowerCase();
  if (!key || disabled) return null;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < DAY) return hit.id;
  const r = await call('users.lookupByEmail', { email: key }, { get: true });
  if (!r.ok && ['missing_scope', 'not_allowed_token_type', 'invalid_auth', 'no_token', 'account_inactive'].includes(r.error)) {
    disabled = r.error;
    console.warn('[slack-dm] off:', r.error, '— the bot needs users:read.email to find people');
    return null;
  }
  const id = r.ok ? r.user?.id || null : null;
  cache.set(key, { id, at: Date.now() });
  return id;
}

/** The text Slack shows: the message, and a link back to CP. (pure) */
function format(message, link) {
  const url = link ? (link.startsWith('http') ? link : `${SITE}${link.startsWith('/') ? '' : '/'}${link}`) : null;
  return url ? `${message}\n<${url}|Open in CP>` : String(message);
}

/** DM these CP users (ids). → how many messages went out. Never throws. */
async function dmUsers(userIds, message, link = null) {
  const ids = [...new Set((userIds || []).filter(Boolean).map(String))];
  if (!ids.length || !message || !process.env.SLACK_BOT_TOKEN || disabled) return 0;
  try {
    const { rows } = await db.query('SELECT id, email FROM users WHERE id::text = ANY($1::text[])', [ids]);
    let sent = 0;
    for (const u of rows) {
      const slackId = await slackIdFor(u.email);
      if (!slackId) continue;
      const open = await call('conversations.open', { users: slackId });
      if (!open.ok) continue;
      const r = await call('chat.postMessage', { channel: open.channel.id, text: format(message, link), unfurl_links: false });
      if (r.ok) sent++;
    }
    return sent;
  } catch (e) {
    console.warn('[slack-dm]', e.message);
    return 0;
  }
}

/** One message to CP's owner by their Slack id: needs no people look-up, so it works while dmUsers can't. → true when it went. */
const OWNER = process.env.CONTRACTS_APPROVER_SLACK_ID || 'U07466D6Y9E';
async function dmOwner(message, link = null) {
  try {
    const open = await call('conversations.open', { users: OWNER });
    if (!open.ok) return false;
    return !!(await call('chat.postMessage', { channel: open.channel.id, text: format(message, link), unfurl_links: false })).ok;
  } catch { return false; }
}

module.exports = { dmUsers, dmOwner, slackIdFor, format, _reset: () => { cache.clear(); disabled = null; } };
