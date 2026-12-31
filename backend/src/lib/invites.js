/**
 * Team invites (Tomer, 29 Nov 2026: "create an invite link to all studio members … they choose passwords as well. Once
 * they connect give me a notification … as a first step they need to connect their Monday and Bamboo").
 *
 * An admin invites e-mails (role Creative by default) → one personal link each: /join/<token>. Whoever opens it sees
 * their e-mail, types their name and chooses a password → their CP user is created and signed in, and lands on the first
 * step: connect Monday, then BambooHR. The inviter is notified when they join and as they connect each one (and when
 * someone says they aren't on BambooHR). Everything they do is in Team activity like the Growth team.
 *
 * Links last 14 days and work once. The token itself is never stored — only its hash, plus a sealed copy so the admin
 * can copy a pending link again; an accepted / revoked invite's link is dead.
 */
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const db = require('../db');
const { seal, unseal } = require('./studio/secrets');
const { roleRefused } = require('./archived');

const TTL_DAYS = 14;
const ROLES = new Set(['Creative', 'Growth', 'Brand', 'Viewer', 'Studio', 'Editor']);   // never Admin by link (Brand: brand partners, 2 Dec 2026)
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

let ready = null;
function ensure() {
  if (!ready) {
    ready = db.query(`
      CREATE TABLE IF NOT EXISTS user_invites (id BIGSERIAL PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, token_sealed TEXT,
        email TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'Creative', brand_ids TEXT[] NOT NULL DEFAULT ARRAY['particle'],
        invited_by TEXT, invited_by_name TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), expires_at TIMESTAMPTZ NOT NULL,
        opened_at TIMESTAMPTZ, accepted_at TIMESTAMPTZ, user_id TEXT, revoked_at TIMESTAMPTZ, bamboo_skipped_at TIMESTAMPTZ);
      CREATE INDEX IF NOT EXISTS idx_user_invites_email ON user_invites (lower(email));
      CREATE INDEX IF NOT EXISTS idx_user_invites_user ON user_invites (user_id);
      ALTER TABLE user_invites ADD COLUMN IF NOT EXISTS studio_brands TEXT[];
      ALTER TABLE users ADD COLUMN IF NOT EXISTS studio_brands TEXT[];
      ALTER TABLE user_invites ADD COLUMN IF NOT EXISTS hr_off BOOLEAN;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS hr_off BOOLEAN;
    `).catch((e) => { ready = null; throw e; });
  }
  return ready;
}

const hashOf = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
const bad = (msg, status = 400, code = 'bad_request') => Object.assign(new Error(msg), { status, code });
const cleanEmail = (e) => String(e || '').trim().toLowerCase();

/** "natalie.a@particleformen.com" → "Natalie A" — only a starting guess for the name field. Pure. */
function nameGuess(email) {
  const local = cleanEmail(email).split('@')[0] || '';
  return local.split(/[._-]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
}
const linkFor = (base, token) => `${String(base || '').replace(/\/$/, '')}/join/${token}`;

function statusOf(i, now = Date.now()) {
  if (i.revoked_at) return 'revoked';
  if (i.accepted_at) return 'joined';
  if (new Date(i.expires_at).getTime() < now) return 'expired';
  return i.opened_at ? 'opened' : 'sent';
}

async function newInvite({ email, role, brandIds, studioBrands = null, hrOff = false, by }) {
  const token = crypto.randomBytes(24).toString('base64url');
  const { rows } = await db.query(
    `INSERT INTO user_invites (token_hash, token_sealed, email, role, brand_ids, invited_by, invited_by_name, expires_at, studio_brands, hr_off)
     VALUES ($1,$2,$3,$4,$5,$6,$7, NOW() + make_interval(days => $8), $9, $10) RETURNING *`,
    [hashOf(token), seal(token), email, role, brandIds, by?.id ? String(by.id) : null, by?.name || null, TTL_DAYS, studioBrands?.length ? studioBrands : null, hrOff ? true : null]);
  return { invite: rows[0], token };
}

/**
 * Invite e-mails → [{ email, status, url?, expires_at? }]. A pending invite is reused (same link); an e-mail that already
 * has an active CP user is reported, not invited.
 */
async function create({ emails, role = 'Creative', brandIds = ['particle'], studioBrands = [], hrOff = false, by, appUrl }) {
  await ensure();
  if (!ROLES.has(role)) throw bad('Pick a role for the people you invite');
  if (roleRefused(role)) throw bad(roleRefused(role));   // roles nobody has (31 Dec 2026)
  const list = [...new Set((Array.isArray(emails) ? emails : String(emails || '').split(/[\s,;]+/)).map(cleanEmail).filter(Boolean))].slice(0, 50);
  if (!list.length) throw bad('Add at least one e-mail');
  const bids = (Array.isArray(brandIds) && brandIds.length ? brandIds : ['particle']).map(String).slice(0, 10);
  const sbs = require('./userBrands').clean(studioBrands);   // the studio brands their Growth pages start on (2 Dec 2026)
  const out = [];
  for (const email of list) {
    if (!EMAIL_RE.test(email)) { out.push({ email, status: 'invalid' }); continue; }
    const { rows: users } = await db.query('SELECT id, active, deleted_at FROM users WHERE lower(email) = $1', [email]);
    if (users.some(u => u.active && !u.deleted_at)) { out.push({ email, status: 'exists' }); continue; }
    const { rows: pending } = await db.query(
      `SELECT * FROM user_invites WHERE lower(email) = $1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > NOW()
       ORDER BY created_at DESC LIMIT 1`, [email]);
    let invite = pending[0];
    let token = invite ? unseal(invite.token_sealed) : null;
    if (invite && token) {                           // the same link — with the role and access chosen now (2 Dec 2026: links already sent keep working)
      ({ rows: [invite] } = await db.query('UPDATE user_invites SET brand_ids = $2, studio_brands = $3, hr_off = $4, role = $5 WHERE id = $1 RETURNING *', [invite.id, bids, sbs.length ? sbs : null, hrOff ? true : null, role]));
    }
    if (!invite || !token) ({ invite, token } = await newInvite({ email, role, brandIds: bids, studioBrands: sbs, hrOff, by }));
    out.push({ id: invite.id, email, role: invite.role, status: statusOf(invite), url: linkFor(appUrl, token), expires_at: invite.expires_at, studio_brands: invite.studio_brands || [], hr_off: invite.hr_off === true });
  }
  return out;
}

async function byToken(token) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(String(token || ''))) return null;
  await ensure();
  const { rows } = await db.query('SELECT * FROM user_invites WHERE token_hash = $1', [hashOf(token)]);
  return rows[0] || null;
}

/** What the join page shows (public). */
async function peek(token) {
  const i = await byToken(token);
  if (!i) return { status: 'invalid' };
  const status = statusOf(i);
  if (status === 'sent') await db.query('UPDATE user_invites SET opened_at = NOW() WHERE id = $1 AND opened_at IS NULL', [i.id]).catch(() => {});
  return { status: status === 'sent' ? 'opened' : status, email: i.email, name: nameGuess(i.email), role: i.role, invited_by: i.invited_by_name || null };
}

const notifyInviter = async (invite, message, { dedupe, link, meta } = {}) => {
  const ids = invite.invited_by ? [invite.invited_by] : (await db.query("SELECT id FROM users WHERE role = 'Admin' AND active AND super_admin")).rows.map(r => r.id);
  try { await require('./notify/store').notify({ userIds: ids, type: 'invite', message, link, meta, dedupe }); } catch (e) { console.warn('[invites] notify', e.message); }
};

/** Name + password → the user exists, is signed in (a token like /auth/login), and the inviter hears about it. */
async function accept(token, { name, password } = {}) {
  const i = await byToken(token);
  const status = i ? statusOf(i) : 'invalid';
  if (status === 'joined') throw bad('This invite was already used — sign in with your e-mail and password', 409, 'used');
  if (status === 'expired') throw bad('This invite expired — ask for a new link', 410, 'expired');
  if (status !== 'sent' && status !== 'opened') throw bad('This invite link isn’t valid — ask for a new one', 404, 'invalid');
  const fullName = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  if (fullName.length < 2) throw bad('Type your name', 400, 'name');
  const pw = String(password || '');
  if (pw.length < 8) throw bad('Choose a password of at least 8 characters', 400, 'password');
  if (pw.length > 200) throw bad('That password is too long', 400, 'password');
  if (pw.toLowerCase().includes(i.email.split('@')[0]) || /^(.)\1+$/.test(pw) || /^(12345678|password|qwerty)/i.test(pw)) throw bad('Choose a harder password — not your name, not 12345678', 400, 'password');

  const { rows: existing } = await db.query('SELECT id, active, deleted_at FROM users WHERE lower(email) = lower($1)', [i.email]);
  if (existing.some(u => u.active && !u.deleted_at)) throw bad('You already have a CP account — sign in with your e-mail and password', 409, 'exists');
  const hash = await bcrypt.hash(pw, 10);
  let user;
  const client = typeof db.connect === 'function' ? await db.connect() : null;   // db is the pg Pool
  const q = client ? client.query.bind(client) : db.query.bind(db);
  try {
    if (client) await q('BEGIN');
    // Claim the invite first (only one browser can win a double-click)
    const claim = await q('UPDATE user_invites SET accepted_at = NOW() WHERE id = $1 AND accepted_at IS NULL AND revoked_at IS NULL RETURNING id', [i.id]);
    if (!claim.rowCount) throw bad('This invite was already used — sign in with your e-mail and password', 409, 'used');
    if (existing.length) {
      // An old, deactivated / deleted account with this e-mail comes back with the new name, role and password
      const { rows } = await q(`UPDATE users SET name = $2, role = $3, password_hash = $4, active = true, deleted_at = NULL, must_change_password = false, super_admin = false,
        updated_at = NOW() WHERE id = $1 RETURNING id, email, name, role, brand_id, super_admin, must_change_password`, [existing[0].id, fullName, i.role, hash]);
      user = rows[0];
    } else {
      const { rows } = await q(`INSERT INTO users (email, name, role, brand_id, active, must_change_password, super_admin, password_hash)
        VALUES ($1,$2,$3,$4,true,false,false,$5) RETURNING id, email, name, role, brand_id, super_admin, must_change_password`,
      [i.email, fullName, i.role, i.brand_ids?.[0] || 'particle', hash]);
      user = rows[0];
    }
    await q(`INSERT INTO user_brand_access (user_id, brand_ids) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET brand_ids = EXCLUDED.brand_ids`, [user.id, i.brand_ids || ['particle']]);
    await q('UPDATE users SET studio_brands = $2, hr_off = $3 WHERE id = $1', [user.id, i.studio_brands?.length ? i.studio_brands : null, i.hr_off === true ? true : null]);
    await q('UPDATE user_invites SET user_id = $2 WHERE id = $1', [i.id, String(user.id)]);
    if (client) await q('COMMIT');
  } catch (e) {
    if (client) await q('ROLLBACK').catch(() => {});
    if (e.code === '23505') throw bad('You already have a CP account — sign in with your e-mail and password', 409, 'exists');
    throw e;
  } finally { client?.release?.(); }

  require('./liveUser').forget(user.id);   // an old account that came back
  const payload = { id: user.id, email: user.email, name: user.name, role: user.role, brand_id: user.brand_id, super_admin: false, brand_ids: i.brand_ids || ['particle'], must_change_password: false, studio_brands: i.studio_brands || [], hr_off: i.hr_off === true };
  const signed = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '24h' });
  require('./activity').record(payload, { kind: 'joined', label: 'Joined CP from the invite' });
  await notifyInviter(i, `${user.name} joined CP 🎉 — next: connecting Monday${i.hr_off === true ? '' : ' and BambooHR'}`, { dedupe: `invite:joined:${user.id}`, link: `/activity?who=${user.id}`, meta: { user_id: user.id, step: 'joined' } });
  console.log(`[AUTH] Joined from invite: ${user.email} (${user.role})`);
  return { token: signed, user: payload };
}

// ── The first step: Monday + BambooHR ──────────────────────────────────────────────────────────────────────────────
async function connections(userId) {
  const [m, b, l] = await Promise.all([
    db.query('SELECT 1 FROM user_monday WHERE user_id = $1', [String(userId)]).then(r => r.rowCount > 0).catch(() => false),
    db.query('SELECT 1 FROM user_bamboohr WHERE user_id::text = $1', [String(userId)]).then(r => r.rowCount > 0).catch(() => false),
    db.query('SELECT 1 FROM hr_links WHERE user_id = $1', [String(userId)]).then(r => r.rowCount > 0).catch(() => false),
  ]);
  return { monday: m, bamboo: b || l };
}
/** BambooHR, automatically (30 Nov 2026): matched through the company key by work e-mail — or not in BambooHR at all. */
async function bambooFor(user) {
  try {
    const st = await require('./hr/personal').status(user.id);   // links them by e-mail on first look
    return { linked: !!st.connected, unmatched: !st.connected && !!st.unmatched, name: st.name || null };
  } catch { return { linked: false, unmatched: false, name: null }; }
}
async function inviteOf(userId) {
  await ensure();
  const { rows } = await db.query('SELECT * FROM user_invites WHERE user_id = $1 AND accepted_at IS NOT NULL ORDER BY accepted_at DESC LIMIT 1', [String(userId)]);
  return rows[0] || null;
}

/** → { required, monday, bamboo, bamboo_skipped, done }. Required for the creative team and anyone who joined by invite. */
async function onboarding(user) {
  const inv = await inviteOf(user.id).catch(() => null);
  const required = user.role === 'Creative' || !!inv;
  const c = await connections(user.id);
  // no BambooHR for them (2 Dec 2026, growth managers outside the company): Monday is the only step
  if (inv?.hr_off === true || await require('./userBrands').hrOff(user.id)) {
    return { required, monday: c.monday, bamboo: false, bamboo_skipped: true, bamboo_unmatched: false, bamboo_name: null, hr_off: true, done: !required || c.monday };
  }
  const skipped = !!inv?.bamboo_skipped_at;
  let unmatched = false;
  let bambooName = null;
  if (!c.bamboo && !skipped) {
    const b = await bambooFor(user);
    if (b.linked) c.bamboo = true;
    unmatched = b.unmatched;
    bambooName = b.name;
    // Not in BambooHR by their e-mail → nothing for them to do; the inviter hears it once
    if (unmatched && inv) await notifyInviter(inv, `${user.name} isn’t in BambooHR under ${inv.email} — CP can’t show their hours. If they should be, add them in BambooHR with that work e-mail and CP picks them up by itself.`, { dedupe: `invite:noBambooMatch:${user.id}`, link: '/my-hr', meta: { user_id: user.id, step: 'no_bamboo_match' } });
  }
  return { required, monday: c.monday, bamboo: c.bamboo, bamboo_skipped: skipped, bamboo_unmatched: unmatched, bamboo_name: bambooName, done: !required || (c.monday && (c.bamboo || skipped || unmatched)) };
}

const STEP_TEXT = { monday: 'connected Monday', bamboo: 'is linked to BambooHR (their hours show in CP)' };
/** Called after a successful Monday / BambooHR connect → the inviter hears it (once per step, plus "all set"). */
async function milestone(userId, step) {
  try {
    const inv = await inviteOf(userId);
    if (!inv || !STEP_TEXT[step]) return;
    const { rows } = await db.query('SELECT name FROM users WHERE id::text = $1', [String(userId)]);
    const name = rows[0]?.name || inv.email;
    await notifyInviter(inv, `${name} ${STEP_TEXT[step]}`, { dedupe: `invite:${step}:${userId}`, link: `/activity?who=${userId}`, meta: { user_id: userId, step } });
    const c = await connections(userId);
    const noHr = inv.hr_off === true;
    const unmatched = !noHr && !c.bamboo && !inv.bamboo_skipped_at ? (await bambooFor({ id: userId })).unmatched : false;
    if (c.monday && (noHr || c.bamboo || inv.bamboo_skipped_at || unmatched)) {
      await notifyInviter(inv, `${name} is all set ✅ — Monday${c.bamboo ? ' and BambooHR' : ''} connected`, { dedupe: `invite:ready:${userId}`, link: `/activity?who=${userId}`, meta: { user_id: userId, step: 'ready' } });
    }
  } catch (e) { console.warn('[invites] milestone', e.message); }
}

/** "I'm not on BambooHR" → the step is done for them and the inviter is told. */
async function skipBamboo(user) {
  const inv = await inviteOf(user.id);
  if (!inv) throw bad('Only for people who joined from an invite', 400);
  await db.query('UPDATE user_invites SET bamboo_skipped_at = COALESCE(bamboo_skipped_at, NOW()) WHERE id = $1', [inv.id]);
  await notifyInviter(inv, `${user.name} says they aren’t on BambooHR — they skipped that step`, { dedupe: `invite:noBamboo:${user.id}`, link: `/activity?who=${user.id}`, meta: { user_id: user.id, step: 'no_bamboo' } });
  await milestone(user.id, 'monday');   // sends "all set" if Monday is already connected
  return onboarding(user);
}

/**
 * Someone signs in with an e-mail that has no CP user but a pending invite (Isaac, 29 Nov 2026: he opened his link, then
 * typed a password on the sign-in page instead). → the sentence that tells them where to go, or null. Never the link.
 */
async function pendingHint(email) {
  try {
    await ensure();
    const { rows } = await db.query(`SELECT invited_by_name FROM user_invites WHERE lower(email) = lower($1) AND accepted_at IS NULL
      AND revoked_at IS NULL AND expires_at > NOW() ORDER BY created_at DESC LIMIT 1`, [String(email || '').trim()]);
    if (!rows[0]) return null;
    const who = rows[0].invited_by_name ? first(rows[0].invited_by_name) : 'Particle';
    return `You haven’t set up your CP account yet. Open the personal invite link ${who} sent you (it still works) and choose your password there — then sign in here with it.`;
  } catch { return null; }
}
const first = (n) => String(n || '').trim().split(/\s+/)[0];

// ── Admin ───────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Every invite with where the person is: sent / opened / joined, Monday, BambooHR, last seen. Pending links included. */
async function list({ appUrl } = {}) {
  await ensure();
  const { rows } = await db.query(`SELECT i.*, u.name AS user_name FROM user_invites i LEFT JOIN users u ON u.id::text = i.user_id
    WHERE i.revoked_at IS NULL ORDER BY i.created_at DESC LIMIT 200`);
  const ids = rows.map(r => r.user_id).filter(Boolean);
  const [mon, bam, seen] = await Promise.all([
    ids.length ? db.query('SELECT user_id FROM user_monday WHERE user_id = ANY($1::text[])', [ids]).then(r => new Set(r.rows.map(x => String(x.user_id)))).catch(() => new Set()) : new Set(),
    ids.length ? db.query('SELECT user_id::text AS user_id FROM user_bamboohr WHERE user_id::text = ANY($1::text[])', [ids]).then(r => new Set(r.rows.map(x => x.user_id))).catch(() => new Set()) : new Set(),
    ids.length ? db.query('SELECT user_id, MAX(at) AS at, COUNT(*)::int AS n FROM cp_activity WHERE user_id = ANY($1::text[]) GROUP BY 1', [ids]).then(r => new Map(r.rows.map(x => [String(x.user_id), x]))).catch(() => new Map()) : new Map(),
  ]);
  return rows.map((r) => {
    const status = statusOf(r);
    const pending = status === 'sent' || status === 'opened';
    let url = null;
    if (pending && r.token_sealed) { try { url = linkFor(appUrl, unseal(r.token_sealed)); } catch { url = null; } }
    return {
      id: r.id, email: r.email, role: r.role, status, url, invited_by: r.invited_by_name, created_at: r.created_at, expires_at: r.expires_at,
      brand_ids: r.brand_ids || ['particle'], studio_brands: r.studio_brands || [], hr_off: r.hr_off === true,
      opened_at: r.opened_at, joined_at: r.accepted_at, user_id: r.user_id, name: r.user_name || nameGuess(r.email),
      monday: r.user_id ? mon.has(String(r.user_id)) : false, bamboo: r.user_id ? bam.has(String(r.user_id)) : false,
      bamboo_skipped: !!r.bamboo_skipped_at, last_seen: seen.get(String(r.user_id))?.at || null, actions: seen.get(String(r.user_id))?.n || 0,
    };
  });
}

async function revoke(id) {
  await ensure();
  const { rowCount } = await db.query('UPDATE user_invites SET revoked_at = NOW() WHERE id = $1 AND accepted_at IS NULL AND revoked_at IS NULL', [Number(id)]);
  if (!rowCount) throw bad('That invite is already used or cancelled', 404);
  return { ok: true };
}
/** A fresh link for the same person (the old one stops working). */
async function renew(id, { by, appUrl } = {}) {
  await ensure();
  const { rows } = await db.query('SELECT * FROM user_invites WHERE id = $1 AND accepted_at IS NULL', [Number(id)]);
  if (!rows[0]) throw bad('That invite is already used', 404);
  await db.query('UPDATE user_invites SET revoked_at = NOW() WHERE id = $1 AND revoked_at IS NULL', [rows[0].id]);
  const { invite, token } = await newInvite({ email: rows[0].email, role: rows[0].role, brandIds: rows[0].brand_ids, studioBrands: rows[0].studio_brands || null, hrOff: rows[0].hr_off === true, by });
  return { id: invite.id, email: invite.email, role: invite.role, status: 'sent', url: linkFor(appUrl, token), expires_at: invite.expires_at };
}

module.exports = { create, peek, accept, onboarding, milestone, skipBamboo, list, revoke, renew, pendingHint, nameGuess, statusOf, ROLES, TTL_DAYS, _hashOf: hashOf };
