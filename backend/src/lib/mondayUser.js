/**
 * Each person's own Monday (Tomer, 17 Nov 2026). Once someone connects, the tickets and brief updates they create
 * from CP — Medium briefs and New ticket — are created AS them: Monday shows them as the creator, the notifications
 * and activity are theirs. Not connected → CP's account creates it and the brief says who submitted it.
 * Two ways in: "Connect Monday" (OAuth through the company's Monday app — its client id/secret pasted once by an admin
 * in Studio → Connections, sealed) or a personal API token pasted on the welcome page. Only the company's Monday
 * account is accepted. The token is sealed (AES-GCM, lib/studio/secrets) and never goes back to the browser.
 */
const crypto = require('crypto');
const db = require('../db');
const { seal, unseal, getSecret } = require('./studio/secrets');
const monday = require('./monday');

// The company's Monday account is "Particle For Men", slug particle-for-men (seen 18 Nov 2026 — the old 'particleformen'
// default turned away Tomer's own token). A token is accepted when it belongs to the same account as CP's own token.
const ACCOUNT_SLUG = process.env.MONDAY_ACCOUNT_SLUG || 'particle-for-men';
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });

let ready = null;
function ensure() {
  ready = ready || db.query(`CREATE TABLE IF NOT EXISTS user_monday (
      user_id TEXT PRIMARY KEY, token_sealed TEXT NOT NULL, monday_user_id TEXT, name TEXT, email TEXT, account_slug TEXT,
      method TEXT, connected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), last_used_at TIMESTAMPTZ)`)
    // People who connected from the public request link (28 Dec 2026) — by their Monday id; many have no CP account
    .then(() => db.query(`CREATE TABLE IF NOT EXISTS link_monday (
      monday_user_id TEXT PRIMARY KEY, token_sealed TEXT NOT NULL, name TEXT, email TEXT, account_slug TEXT,
      connected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), last_used_at TIMESTAMPTZ)`))
    // Monday app sign-ins (OAuth 2.1, 30 Dec 2026) expire about daily and are renewed with a refresh token
    .then(() => db.query(`ALTER TABLE user_monday ADD COLUMN IF NOT EXISTS refresh_sealed TEXT, ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ`))
    .then(() => db.query(`ALTER TABLE link_monday ADD COLUMN IF NOT EXISTS refresh_sealed TEXT, ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ`))
    .catch((e) => { ready = null; throw e; });
  return ready;
}

const call = (token, query, variables = {}) => monday.mondayQuery(query, variables, { token, retries: 1, timeoutMs: 20000 });

async function whoAmI(token) {
  const d = await call(token, 'query { me { id name email account { id slug name } } }');
  if (!d?.me?.id) throw bad('Monday didn’t say who this is');
  return d.me;
}

/** CP's own Monday account ({ id, slug, name }) — the account everyone's token must belong to. Cached; null if unknown. */
let company = null;
async function companyAccount() {
  if (company) return company;
  try {
    const d = await monday.mondayQuery('query { me { account { id slug name } } }', {}, { retries: 1, timeoutMs: 15000 });
    if (d?.me?.account?.id) company = d.me.account;
  } catch { /* fall back to the slug */ }
  return company;
}

async function checkAccount(me) {
  const co = await companyAccount();
  const same = co?.id ? String(me.account?.id || '') === String(co.id) : (!me.account?.slug || me.account.slug === ACCOUNT_SLUG);
  if (!same) {
    const slug = co?.slug || ACCOUNT_SLUG;
    throw bad(`That's the “${me.account?.name || me.account?.slug || 'other'}” Monday account — connect the company's Monday (${slug}.monday.com)`);
  }
}

// grant = { refresh, expires } for a Monday app sign-in; none for a pasted personal token (those never expire)
async function save(userId, token, me, method, grant = null) {
  await ensure();
  await db.query(
    `INSERT INTO user_monday (user_id, token_sealed, monday_user_id, name, email, account_slug, method, refresh_sealed, expires_at, connected_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
     ON CONFLICT (user_id) DO UPDATE SET token_sealed = EXCLUDED.token_sealed, monday_user_id = EXCLUDED.monday_user_id, name = EXCLUDED.name,
       email = EXCLUDED.email, account_slug = EXCLUDED.account_slug, method = EXCLUDED.method, refresh_sealed = EXCLUDED.refresh_sealed,
       expires_at = EXCLUDED.expires_at, connected_at = NOW()`,
    [String(userId), seal(token), String(me.id), me.name || null, me.email || null, me.account?.slug || null, method,
      grant?.refresh ? seal(grant.refresh) : null, grant?.expires || null]);
}

/** The company's Monday app (OAuth) — set by an admin in Studio → Connections. */
const appCreds = () => getSecret('monday_app').catch(() => null);
const appBase = () => (process.env.APP_URL || 'https://particlepdio.particleface.com').replace(/\/$/, '');
const redirectUri = () => `${appBase()}/api/me/monday/callback`;

/** What the browser may know: connected as who, how, and whether one-click connect is available. Never the token. */
async function status(userId) {
  await ensure();
  const { rows } = await db.query('SELECT monday_user_id, name, email, account_slug, method, connected_at, last_used_at FROM user_monday WHERE user_id = $1', [String(userId)]);
  const app = await appCreds();
  const r = rows[0];
  return {
    connected: !!r, name: r?.name || null, email: r?.email || null, monday_user_id: r?.monday_user_id || null, account: r?.account_slug || null,
    method: r?.method || null, connected_at: r?.connected_at || null, last_used_at: r?.last_used_at || null,
    oauth: !!(app?.client_id && app?.client_secret), account_slug: (await companyAccount())?.slug || ACCOUNT_SLUG,
  };
}

/** Paste a personal API token (Monday → avatar → Developers → My access tokens). */
async function connectToken(userId, token) {
  const t = String(token || '').trim();
  if (t.length < 30 || /\s/.test(t)) throw bad('That doesn’t look like a Monday token — copy the whole “Personal API token”');
  let me;
  try { me = await whoAmI(t); } catch { throw bad('Monday didn’t accept that token — copy it again from Monday → Developers → My access tokens'); }
  await checkAccount(me);
  await save(userId, t, me, 'token');
  return status(userId);
}

// OAuth state: the user id + time, signed — the callback is public (Monday redirects the browser there).
// From the request link it's { k: 'link', l: <link token> } instead of a CP user.
const stateKey = () => crypto.createHash('sha256').update(`cp-monday-oauth:${process.env.JWT_SECRET || ''}`).digest();
function signState(userId, extra = {}) {
  const body = Buffer.from(JSON.stringify({ u: String(userId || ''), ...extra, t: Date.now(), n: crypto.randomBytes(6).toString('hex') })).toString('base64url');
  return `${body}.${crypto.createHmac('sha256', stateKey()).update(body).digest('base64url')}`;
}
function readState(state) {
  const [body, sig] = String(state || '').split('.');
  if (!body || !sig) return null;
  const want = crypto.createHmac('sha256', stateKey()).update(body).digest('base64url');
  if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  const s = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  return Date.now() - s.t < 15 * 60 * 1000 ? s : null;
}

/* Monday's app sign-in is OAuth 2.1 (Tomer, 30 Dec 2026 — the new "Cpcreative" app; new Monday apps can't use the old
 * flow): every sign-in carries a PKCE challenge, and the tokens expire (about a day) and are renewed with a refresh token.
 * The PKCE verifier never travels through the browser — it's derived here from the signed state with CP's own key. */
const AUTHORIZE_URL = 'https://auth.monday.com/oauth2/authorize';
const TOKEN_URL = 'https://auth.monday.com/oauth_ms/oauth/token';
const pkceVerifier = (state) => crypto.createHmac('sha256', stateKey()).update(`pkce:${state}`).digest('base64url');   // 43 chars
const pkceChallenge = (verifier) => crypto.createHash('sha256').update(verifier).digest('base64url');
function authorizeUrl(app, state) {
  const q = new URLSearchParams({
    client_id: app.client_id, redirect_uri: redirectUri(), state,
    code_challenge: pkceChallenge(pkceVerifier(state)), code_challenge_method: 'S256',
    force_install_if_needed: 'true',   // app not installed yet → an admin gets Monday's install page instead of a dead end
  });
  return `${AUTHORIZE_URL}?${q}`;
}
/** Monday's token endpoint → { token, refresh, expires } (throws with Monday's reason; err.grant = Monday's error code). */
async function tokenRequest(app, body) {
  const r = await fetch(TOKEN_URL, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: app.client_id, client_secret: app.client_secret, ...body }),
    signal: AbortSignal.timeout(20000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) {
    throw Object.assign(bad(`Monday didn’t finish the sign-in (${j.error_description || j.error || r.status})`), { grant: j.error || null, http: r.status });
  }
  const secs = Number(j.expires_in);
  return { token: j.access_token, refresh: j.refresh_token || null, expires: secs > 0 ? new Date(Date.now() + secs * 1000) : null };
}
const bearer = (token) => `Bearer ${token}`;

/** The Monday sign-in URL for this person (one click → back to CP connected). */
async function connectUrl(userId) {
  const app = await appCreds();
  if (!app?.client_id) throw bad('One-click connect isn’t set up yet — paste your personal Monday token instead', 409);
  return authorizeUrl(app, signState(userId));
}

async function finishConnect({ code, state }) {
  const s = readState(state);
  if (!s) throw bad('This sign-in link expired — click “Connect Monday” again');
  const app = await appCreds();
  if (!app?.client_id || !app?.client_secret) throw bad('One-click connect isn’t set up');
  const g = await tokenRequest(app, { grant_type: 'authorization_code', code: String(code || ''), redirect_uri: redirectUri(), code_verifier: pkceVerifier(state) });
  const me = await whoAmI(bearer(g.token));
  await checkAccount(me);
  if (s.k === 'link') {
    await saveLink(g.token, me, g);
    return { kind: 'link', link: s.l, mondayUserId: String(me.id), name: me.name, identity: signLinkId(me) };
  }
  await save(s.u, g.token, me, 'oauth', g);
  return { userId: s.u, name: me.name };
}

/* A stored sign-in → the token to send. A pasted personal token goes as it is and never expires. A Monday app sign-in
 * goes as "Bearer …" and is renewed a few minutes before it runs out — under a row lock, because Monday's refresh tokens
 * work once: using one twice signs the person out of CP everywhere. Renewal refused (they removed the app, or it was
 * revoked) → CP forgets the sign-in and they connect again; until then CP's own account is used, as before. */
const TABLES = { user: { table: 'user_monday', key: 'user_id' }, link: { table: 'link_monday', key: 'monday_user_id' } };
const RENEW_EARLY_MS = 5 * 60 * 1000;
const fresh = (row) => !row.expires_at || new Date(row.expires_at).getTime() - Date.now() > RENEW_EARLY_MS;
const sendable = (row) => (row.refresh_sealed ? bearer(unseal(row.token_sealed)) : unseal(row.token_sealed));
async function liveToken(kind, key, row) {
  if (!row.refresh_sealed || fresh(row)) return sendable(row);
  return renew(kind, key);
}
async function renew(kind, key) {
  const { table, key: col } = TABLES[kind];
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const row = (await client.query(`SELECT token_sealed, refresh_sealed, expires_at FROM ${table} WHERE ${col} = $1 FOR UPDATE`, [key])).rows[0];
    if (!row) { await client.query('ROLLBACK'); return null; }
    if (!row.refresh_sealed || fresh(row)) { await client.query('COMMIT'); return sendable(row); }   // renewed meanwhile
    const app = await appCreds();
    let g = null;
    try {
      if (!app?.client_id || !app?.client_secret) throw Object.assign(new Error('no app'), { grant: 'invalid_client' });
      g = await tokenRequest(app, { grant_type: 'refresh_token', refresh_token: unseal(row.refresh_sealed) });
    } catch (e) {
      if (['invalid_grant', 'invalid_client', 'unauthorized_client'].includes(e.grant)) {
        await client.query(`DELETE FROM ${table} WHERE ${col} = $1`, [key]);
        await client.query('COMMIT');
        return null;
      }
      await client.query('ROLLBACK');
      // Monday busy or down: the old token if it still works for a few minutes, else CP's own account this time
      return new Date(row.expires_at).getTime() > Date.now() ? sendable(row) : null;
    }
    await client.query(`UPDATE ${table} SET token_sealed = $2, refresh_sealed = $3, expires_at = $4 WHERE ${col} = $1`,
      [key, seal(g.token), g.refresh ? seal(g.refresh) : row.refresh_sealed, g.expires]);
    await client.query('COMMIT');
    return bearer(g.token);
  } catch (e) {
    await client.query('ROLLBACK').catch(() => null);
    throw e;
  } finally {
    client.release();
  }
}

/* ── The public request link (Tomer, 28 Dec 2026: "if people go to the request link — can we make them connect their
 * Monday account and authorise like an app?"). Monday's own sign-in says who they are — no more picking a name from a
 * list — and their tickets go to Monday from their own account. The browser keeps a signed "this is Monday person X"
 * (never the token); the token stays here, sealed. */
const oauthReady = async () => { const a = await appCreds(); return !!(a?.client_id && a?.client_secret); };
async function linkConnectUrl(linkToken) {
  const app = await appCreds();
  if (!app?.client_id || !app?.client_secret) throw bad('Connecting Monday isn’t set up yet — pick your name instead', 409);
  return authorizeUrl(app, signState('', { k: 'link', l: String(linkToken) }));
}
async function saveLink(token, me, grant = null) {
  await ensure();
  await db.query(
    `INSERT INTO link_monday (monday_user_id, token_sealed, name, email, account_slug, refresh_sealed, expires_at, connected_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
     ON CONFLICT (monday_user_id) DO UPDATE SET token_sealed = EXCLUDED.token_sealed, name = EXCLUDED.name, email = EXCLUDED.email,
       account_slug = EXCLUDED.account_slug, refresh_sealed = EXCLUDED.refresh_sealed, expires_at = EXCLUDED.expires_at, connected_at = NOW()`,
    [String(me.id), seal(token), me.name || null, me.email || null, me.account?.slug || null, grant?.refresh ? seal(grant.refresh) : null, grant?.expires || null]);
}
const LINK_ID_DAYS = 365;
const linkKey = () => crypto.createHash('sha256').update(`cp-monday-link-id:${process.env.JWT_SECRET || ''}`).digest();
function signLinkId(me) {
  const body = Buffer.from(JSON.stringify({ m: String(me.id), n: me.name || '', t: Date.now() })).toString('base64url');
  return `${body}.${crypto.createHmac('sha256', linkKey()).update(body).digest('base64url')}`;
}
/** The signed "this browser is Monday person X" from the request page → { id, name } or null. */
function readLinkId(value) {
  const [body, sig] = String(value || '').split('.');
  if (!body || !sig || body.length > 600) return null;
  const want = crypto.createHmac('sha256', linkKey()).update(body).digest('base64url');
  if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!/^\d{1,20}$/.test(String(p.m)) || Date.now() - Number(p.t) > LINK_ID_DAYS * 86400000) return null;
    return { id: String(p.m), name: String(p.n || '') };
  } catch { return null; }
}
/** That Monday person's token: connected from the request link, else from their CP account. → { token, name } or null */
async function tokenForMonday(mondayUserId) {
  if (!mondayUserId) return null;
  await ensure();
  const id = String(mondayUserId);
  const link = (await db.query('SELECT token_sealed, refresh_sealed, expires_at, name FROM link_monday WHERE monday_user_id = $1', [id])).rows[0];
  const cp = link ? null : (await db.query('SELECT user_id, token_sealed, refresh_sealed, expires_at, name FROM user_monday WHERE monday_user_id = $1 ORDER BY connected_at DESC LIMIT 1', [id])).rows[0];
  const row = link || cp;
  if (!row) return null;
  try {
    const token = link ? await liveToken('link', id, link) : await liveToken('user', String(cp.user_id), cp);
    if (!token) return null;
    (link ? db.query('UPDATE link_monday SET last_used_at = NOW() WHERE monday_user_id = $1', [id]) : db.query('UPDATE user_monday SET last_used_at = NOW() WHERE user_id = $1', [cp.user_id])).catch(() => null);
    return { token, name: row.name };
  } catch { return null; }
}
async function forgetLink(mondayUserId) {
  await ensure();
  await db.query('DELETE FROM link_monday WHERE monday_user_id = $1', [String(mondayUserId)]);
}

/** The person's token for creating things as them, or null (then CP's account is used). */
async function tokenFor(userId, { touch = true } = {}) {   // touch: false = only checking it, not using it
  if (!userId) return null;
  await ensure();
  const { rows } = await db.query('SELECT token_sealed, refresh_sealed, expires_at, name, monday_user_id FROM user_monday WHERE user_id = $1', [String(userId)]);
  if (!rows[0]) return null;
  try {
    const token = await liveToken('user', String(userId), rows[0]);
    if (!token) return null;
    if (touch) db.query('UPDATE user_monday SET last_used_at = NOW() WHERE user_id = $1', [String(userId)]).catch(() => null);
    return { token, name: rows[0].name, monday_user_id: rows[0].monday_user_id };
  } catch { return null; }
}

async function disconnect(userId) {
  await ensure();
  await db.query('DELETE FROM user_monday WHERE user_id = $1', [String(userId)]);
}

/** Who is connected (admin view) — names only. */
async function connectedUsers() {
  await ensure();
  const { rows } = await db.query('SELECT user_id, name, email, method, connected_at, last_used_at FROM user_monday');
  return rows;
}

module.exports = { status, connectToken, connectUrl, finishConnect, tokenFor, disconnect, connectedUsers, redirectUri, readState, signState, checkAccount, ACCOUNT_SLUG,
  oauthReady, linkConnectUrl, signLinkId, readLinkId, tokenForMonday, forgetLink };
