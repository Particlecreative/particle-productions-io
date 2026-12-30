/**
 * Script share links and client approval (Tomer, 2 Dec 2026: "do all" — one Share dialog, seen by, client approval,
 * a branded PDF pack, a polished share page).
 *
 * A script can have many share links, each with its own role, expiry, optional password and the views it shows:
 *   role   view (read) · comment (+ comments, approve / request changes) · suggest (+ proposed text changes) · edit (+ edits)
 *   views  table · storyboard · shoot (Shoot Mode board + shot list) · play (the animatic)
 * The original single link on the scripts row (share_token / share_mode / share_expires_at) keeps working exactly as
 * before: its role is its share_mode, it shows every view and has no password.
 *
 * Passwords are hashed with scrypt and never stored plain. A viewer who types the right password gets a short-lived
 * signed key (X-Share-Key header or ?key=) for the rest of the visit; changing the password ends every key.
 * "Seen by" logs opens without IPs: the time, the name the viewer typed (or "Anonymous") and a random visit id.
 * Tables are created here on first use — no manual migration on deploy.
 */
const crypto = require('crypto');
const db = require('../db');

const ROLES = ['view', 'comment', 'suggest', 'edit'];
const RANK = { view: 0, comment: 1, suggest: 2, edit: 3 };
const VIEWS = ['table', 'storyboard', 'shoot', 'play'];
const STATUSES = ['draft', 'review', 'approved', 'production'];
const STATUS_LABEL = { draft: 'Draft', review: 'In review', approved: 'Approved', production: 'In production', archived: 'Archived' };
const CELLS = ['location', 'what_we_see', 'what_we_hear', 'duration'];
const KEY_TTL_MS = 12 * 60 * 60 * 1000;   // a password unlock lasts a working day
const DAY = 24 * 60 * 60 * 1000;

// ── pure helpers ─────────────────────────────────────────────────────────────

const cleanRole = (r) => (ROLES.includes(r) ? r : 'view');

/** The views a link shows, in a fixed order; nothing valid → every view. */
function cleanViews(v) {
  const list = Array.isArray(v) ? v : (typeof v === 'string' ? v.split(',') : []);
  const out = VIEWS.filter(k => list.includes(k));
  return out.length ? out : [...VIEWS];
}

/** What a role may do. action: view · comment · suggest · edit · decide (approve / request changes). */
function can(role, action) {
  const r = RANK[cleanRole(role)];
  switch (action) {
    case 'view': return true;
    case 'comment': case 'decide': return r >= RANK.comment;
    case 'suggest': return r >= RANK.suggest;
    case 'edit': return r >= RANK.edit;
    default: return false;
  }
}

/**
 * The expiry from the dialog's choice: 'none' / '' / null → no expiry; 7 / 30 (or '7d') → that many days from now;
 * 'YYYY-MM-DD' → the end of that day (UTC); an ISO time → that time. Returns { at: Date|null } or { error }.
 */
function expiryFrom(input, now = new Date()) {
  if (input === undefined || input === null || input === '' || input === 'none' || input === 'never') return { at: null };
  const s = String(input).trim();
  const days = s.match(/^(\d{1,3})\s*d?$/i);
  if (days) {
    const n = +days[1];
    if (n < 1 || n > 365) return { error: 'Expiry must be between 1 and 365 days' };
    return { at: new Date(now.getTime() + n * DAY) };
  }
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T23:59:59.000Z`) : new Date(s);
  if (Number.isNaN(d.getTime())) return { error: 'That expiry date isn’t a date' };
  if (d.getTime() <= now.getTime()) return { error: 'The expiry date has to be in the future' };
  if (d.getTime() > now.getTime() + 3 * 365 * DAY) return { error: 'Expiry can be at most three years away' };
  return { at: d };
}

const isExpired = (at, now = new Date()) => !!at && new Date(at).getTime() < now.getTime();

/** A typed name, tidy: no control characters, at most 80 characters, "Anonymous" when empty. */
function cleanName(name) {
  const s = String(name || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  return s || 'Anonymous';
}
const cleanText = (t, max = 4000) => String(t || '').replace(/\u0000/g, '').trim().slice(0, max);
const plain = (h) => String(h || '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();

// ── passwords (scrypt) ───────────────────────────────────────────────────────

const SCRYPT = { N: 16384, r: 8, p: 1, len: 32 };
function scrypt(pw, salt, { N, r, p, len }) {
  return new Promise((resolve, reject) => crypto.scrypt(String(pw), salt, len, { N, r, p, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? reject(e) : resolve(k))));
}
/** "scrypt$N$r$p$salt$hash" (base64url). */
async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pw, salt, SCRYPT);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64url'), key.toString('base64url')].join('$');
}
async function verifyPassword(pw, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt' || !pw) return false;
  const [, N, r, p, salt, hash] = parts;
  const want = Buffer.from(hash, 'base64url');
  try {
    const got = await scrypt(pw, Buffer.from(salt, 'base64url'), { N: +N, r: +r, p: +p, len: want.length });
    return got.length === want.length && crypto.timingSafeEqual(got, want);
  } catch { return false; }
}
function passwordProblem(pw) {
  const s = String(pw || '');
  if (s.length < 4) return 'Use a password of at least 4 characters';
  if (s.length > 200) return 'That password is too long';
  return null;
}

// ── unlock keys (HMAC, short-lived) ──────────────────────────────────────────

let processSecret = null;
function secret() {
  return process.env.SHARE_KEY_SECRET || process.env.JWT_SECRET || (processSecret ||= crypto.randomBytes(32).toString('hex'));
}
function sign(link, exp) {
  // The tail of the password hash is part of the signature — a new password ends every key handed out before.
  return crypto.createHmac('sha256', secret()).update(`${link.token}.${exp}.${String(link.password_hash || '').slice(-24)}`).digest('base64url');
}
function makeKey(link, now = Date.now()) {
  const exp = now + KEY_TTL_MS;
  return { key: `${exp}.${sign(link, exp)}`, expires_at: new Date(exp).toISOString() };
}
function checkKey(link, key, now = Date.now()) {
  const m = String(key || '').match(/^(\d{10,16})\.([A-Za-z0-9_-]{20,100})$/);
  if (!m || +m[1] < now) return false;
  const want = Buffer.from(sign(link, +m[1]));
  const got = Buffer.from(m[2]);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

// ── approval decisions (pure) ────────────────────────────────────────────────

/**
 * What an Approve / Request changes does, before anything is written.
 * → { ok, nextStatus, decision, name, note, comment } or { error, status }.
 */
function planDecision({ role, status, decision, name, note }) {
  if (!can(role, 'decide')) return { error: 'This link can’t approve or request changes', status: 403 };
  const who = cleanName(name);
  const text = cleanText(note, 2000);
  if (status === 'production') return { error: 'This script is already in production — leave a comment instead', status: 409 };
  if (decision === 'approve') {
    return { ok: true, decision: 'approved', nextStatus: 'approved', name: who, note: text || null, comment: `✅ Approved${text ? ` — ${text}` : ''}` };
  }
  if (decision === 'changes') {
    if (!text) return { error: 'Write what should change', status: 400 };
    return { ok: true, decision: 'changes_requested', nextStatus: 'review', name: who, note: text, comment: `✍️ Changes requested: ${text}` };
  }
  return { error: 'Unknown decision', status: 400 };
}

// ── storage ──────────────────────────────────────────────────────────────────

let ready = null;
function ensure() {
  if (!ready) {
    ready = (async () => {
      await db.query(`CREATE TABLE IF NOT EXISTS script_share_links (
        id UUID PRIMARY KEY,
        script_id UUID NOT NULL REFERENCES scripts(id) ON DELETE CASCADE,
        token TEXT NOT NULL UNIQUE,
        role TEXT NOT NULL DEFAULT 'view',
        label TEXT,
        views JSONB NOT NULL DEFAULT '["table","storyboard","shoot","play"]'::jsonb,
        expires_at TIMESTAMPTZ,
        password_hash TEXT,
        created_by UUID,
        created_by_name TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        revoked_at TIMESTAMPTZ,
        open_count INTEGER NOT NULL DEFAULT 0,
        last_opened_at TIMESTAMPTZ)`);
      await db.query('CREATE INDEX IF NOT EXISTS script_share_links_script ON script_share_links (script_id)');
      await db.query(`CREATE TABLE IF NOT EXISTS script_share_opens (
        id UUID PRIMARY KEY,
        script_id UUID NOT NULL REFERENCES scripts(id) ON DELETE CASCADE,
        link_id UUID REFERENCES script_share_links(id) ON DELETE CASCADE,
        visit_id TEXT,
        viewer_name TEXT,
        opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
      await db.query('CREATE INDEX IF NOT EXISTS script_share_opens_script ON script_share_opens (script_id, opened_at DESC)');
      await db.query(`CREATE TABLE IF NOT EXISTS script_approvals (
        id UUID PRIMARY KEY,
        script_id UUID NOT NULL REFERENCES scripts(id) ON DELETE CASCADE,
        link_id UUID REFERENCES script_share_links(id) ON DELETE SET NULL,
        link_label TEXT,
        decision TEXT NOT NULL,
        name TEXT,
        note TEXT,
        version_id UUID,
        version_number INTEGER,
        shoot_snapshot JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
      await db.query('CREATE INDEX IF NOT EXISTS script_approvals_script ON script_approvals (script_id, created_at DESC)');
      await db.query('ALTER TABLE script_comments ADD COLUMN IF NOT EXISTS suggestion JSONB');
    })().catch((e) => { ready = null; throw e; });
  }
  return ready;
}

const MESSAGES = {
  not_found: 'Script not found or link expired',
  revoked: 'This link was turned off. Ask the person who shared it for a new one.',
  expired: 'This share link has expired. Ask the script owner for a new link.',
  password_required: 'This script is protected with a password.',
};
const fail = (status, code) => ({ ok: false, status, code, error: MESSAGES[code] });
const TOKEN_RE = /^[A-Za-z0-9_-]{16,128}$/;

/**
 * Which script a share token opens, with what role and views — the one check every public share endpoint runs.
 * key: the unlock key for password links. → { ok, script_id, role, views, link, legacy } or { ok: false, status, code, error }.
 */
async function resolveShare(token, { key = null, now = new Date() } = {}) {
  if (!TOKEN_RE.test(String(token || ''))) return fail(404, 'not_found');
  await ensure();
  const { rows: [link] } = await db.query('SELECT * FROM script_share_links WHERE token = $1', [token]);
  if (link) {
    if (link.revoked_at) return fail(410, 'revoked');
    if (isExpired(link.expires_at, now)) return fail(410, 'expired');
    if (link.password_hash && !checkKey(link, key, now.getTime())) return { ...fail(401, 'password_required'), link_id: link.id };
    return { ok: true, script_id: link.script_id, role: cleanRole(link.role), views: cleanViews(link.views), link, legacy: false };
  }
  const { rows: [s] } = await db.query('SELECT id, share_mode, share_expires_at FROM scripts WHERE share_token = $1', [token]);
  if (!s || !s.share_mode || s.share_mode === 'none') return fail(404, 'not_found');
  if (isExpired(s.share_expires_at, now)) return fail(410, 'expired');
  return { ok: true, script_id: s.id, role: cleanRole(s.share_mode), views: [...VIEWS], link: null, legacy: true };
}

/** The unlock key from a request: X-Share-Key header or ?key=. */
const keyFrom = (req) => req.get?.('x-share-key') || req.headers?.['x-share-key'] || req.query?.key || null;

/** Send a failed resolve as JSON (error + code, the page shows the right screen). */
function sendFail(res, r) { return res.status(r.status).json({ error: r.error, code: r.code }); }

/** Shoot Mode as the share page shows it: the plan and the frames, no job internals. null when there's nothing. */
function publicShoot(shoot) {
  if (!shoot || typeof shoot !== 'object' || !Array.isArray(shoot.shots) || !shoot.shots.length) return null;
  const { style, aspect, product, cast, setups, shots, status } = shoot;
  return { style: style || null, aspect: aspect || null, product: product || '', cast: Array.isArray(cast) ? cast : [], setups: Array.isArray(setups) ? setups : [], shots, status: status || null };
}

/** The script row as a share viewer gets it: no other link's token, the effective role, the allowed views. */
function publicScript(row, r) {
  const out = require('./scriptSaves').strip(row);
  if (row.scenes_rev !== undefined) out.scenes_rev = row.scenes_rev;   // stripped already
  for (const k of ['share_token', 'share_expires_at', 'created_by', 'shoot', 'shoot_refs', 'drive_url', 'source_url']) delete out[k];
  out.share_mode = r.role;     // the role, under the old name the page used
  out.share = {
    role: r.role, views: r.views, legacy: !!r.legacy,
    label: r.link?.label || null, expires_at: r.legacy ? (row.share_expires_at || null) : (r.link?.expires_at || null),
    password: !!r.link?.password_hash,
  };
  out.shoot = r.views.includes('shoot') ? publicShoot(row.shoot) : null;
  // a scene without pictures of its own shows its drawn shots — Storyboard, Play and the Script view (2 Dec 2026)
  out.scene_frames = r.views.some(v => v === 'table' || v === 'storyboard' || v === 'play') ? require('./shoot').sceneFrames(row.shoot) : {};
  out.status_label = STATUS_LABEL[row.status] || row.status || 'Draft';
  return out;
}

/** The latest version and the approval stamp ("Approved by X on DATE · v3", and whether the script changed since). */
async function shareExtras(scriptId, row) {
  await ensure();
  const [{ rows: [v] }, { rows: [a] }] = await Promise.all([
    db.query('SELECT MAX(version_number)::int AS number, MAX(created_at) AS at FROM script_versions WHERE script_id = $1', [scriptId]).catch(() => ({ rows: [] })),
    db.query(`SELECT a.id, a.name, a.note, a.created_at, a.version_number, a.link_label, v.scenes AS version_scenes
                FROM script_approvals a LEFT JOIN script_versions v ON v.id = a.version_id
               WHERE a.script_id = $1 AND a.decision = 'approved' ORDER BY a.created_at DESC LIMIT 1`, [scriptId]).catch(() => ({ rows: [] })),
  ]);
  const version = v?.number ? { number: v.number, at: v.at } : null;
  let approval = null;
  if (a && ['approved', 'production'].includes(row.status)) {
    const changed = a.version_scenes ? JSON.stringify(a.version_scenes) !== JSON.stringify(row.scenes || []) : false;
    approval = { name: a.name, note: a.note, at: a.created_at, version_number: a.version_number, link_label: a.link_label, changed_since: changed };
  }
  return { version, approval };
}

/** Where a CP notification about this script takes you. */
function scriptPath(s) {
  return s.production_id ? `/production/${s.production_id}?tab=Scripts&script_id=${s.id}` : `/scripts?script_id=${s.id}`;
}

async function notifyPeople({ script, link, type, message, dedupe, actor, meta }) {
  const ids = [script.created_by, link?.created_by].filter(Boolean);
  if (!ids.length) return 0;
  try {
    return await require('./notify/store').notify({
      userIds: ids, type, message, link: scriptPath(script), actor, dedupe,
      productionId: script.production_id || null, meta: { script_id: script.id, ...(meta || {}) }, slack: true,   // approvals reach Slack too
    });
  } catch (e) { console.warn('[script-share] notify:', e.message); return 0; }
}

/**
 * Approve / Request changes from a share link: a version is stamped on approval, the status moves, the decision is
 * recorded, it lands as a comment, and the script's creator (and whoever made the link) get a CP notification.
 */
async function applyDecision(r, { decision, name, note }) {
  await ensure();
  const { rows: [script] } = await db.query('SELECT * FROM scripts WHERE id = $1', [r.script_id]);
  if (!script) return { error: MESSAGES.not_found, status: 404 };
  const plan = planDecision({ role: r.role, status: script.status, decision, name, note });
  if (!plan.ok) return plan;
  const via = r.link?.label ? `“${r.link.label}” link` : 'share link';

  let version = null;
  if (plan.decision === 'approved') {
    const { rows: [n] } = await db.query('SELECT COALESCE(MAX(version_number), 0) + 1 AS next FROM script_versions WHERE script_id = $1', [script.id]);
    const { rows: [vr] } = await db.query(
      'INSERT INTO script_versions (id, script_id, version_number, scenes, title, changed_by_name, change_summary) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, version_number',
      [crypto.randomUUID(), script.id, n?.next || 1, JSON.stringify(script.scenes || []), script.title, plan.name, `Approved by ${plan.name} via ${via}`],
    );
    version = vr || null;
  }
  await db.query('UPDATE scripts SET status = $1, updated_at = NOW() WHERE id = $2', [plan.nextStatus, script.id]);
  const approvalId = crypto.randomUUID();
  const { rows: [approval] } = await db.query(
    `INSERT INTO script_approvals (id, script_id, link_id, link_label, decision, name, note, version_id, version_number, shoot_snapshot)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id, decision, name, note, link_label, version_number, created_at`,
    [approvalId, script.id, r.link?.id || null, r.link?.label || (r.legacy ? 'Original link' : null), plan.decision, plan.name, plan.note,
      version?.id || null, version?.version_number || null, plan.decision === 'approved' && script.shoot ? JSON.stringify(publicShoot(script.shoot)) : null],
  );
  await db.query(
    'INSERT INTO script_comments (id, script_id, text, author_name) VALUES ($1,$2,$3,$4)',
    [crypto.randomUUID(), script.id, plan.comment, plan.name],
  ).catch((e) => console.warn('[script-share] comment:', e.message));

  const title = script.title || 'a script';
  await notifyPeople({
    script, link: r.link, actor: plan.name,
    type: plan.decision === 'approved' ? 'status' : 'comment',
    message: plan.decision === 'approved'
      ? `✅ ${plan.name} approved “${title}”${version ? ` (v${version.version_number})` : ''} via the ${via}`
      : `✍️ ${plan.name} asked for changes on “${title}”: ${plan.note.slice(0, 160)}`,
    dedupe: `script-approval:${approvalId}`,
    meta: { decision: plan.decision },
  });
  return { ok: true, status: plan.nextStatus, approval: approval || { id: approvalId, decision: plan.decision, name: plan.name, note: plan.note } };
}

/** A proposed text change from a suggest (or edit) link — stored as a comment carrying the suggestion. */
async function addSuggestion(r, { scene_id, cell, text, note, name }) {
  if (!can(r.role, 'suggest')) return { error: 'This link can’t suggest changes', status: 403 };
  if (!CELLS.includes(cell)) return { error: 'Pick what to change', status: 400 };
  const proposed = cleanText(text, 4000);
  if (!proposed) return { error: 'Write the new text', status: 400 };
  await ensure();
  const { rows: [script] } = await db.query('SELECT * FROM scripts WHERE id = $1', [r.script_id]);
  if (!script) return { error: MESSAGES.not_found, status: 404 };
  const scenes = Array.isArray(script.scenes) ? script.scenes : [];
  const idx = scenes.findIndex(s => s.id === scene_id);
  if (idx < 0) return { error: 'That scene isn’t in the script any more', status: 404 };
  const current = plain(scenes[idx][cell]);
  if (current === plain(proposed)) return { error: 'That’s the same as the current text', status: 400 };
  const who = cleanName(name);
  const why = cleanText(note, 1000);
  const label = { location: 'Location', what_we_see: 'What we see', what_we_hear: 'What we hear', duration: 'Duration' }[cell];
  const { rows: [comment] } = await db.query(
    `INSERT INTO script_comments (id, script_id, scene_id, cell, selected_text, text, author_name, suggestion)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [crypto.randomUUID(), script.id, scene_id, cell, current.slice(0, 500) || null,
      `Suggested change (${label}): “${proposed}”${why ? `\n${why}` : ''}`, who,
      JSON.stringify({ scene_id, cell, from: current, to: proposed, status: 'open' })],
  );
  await notifyPeople({
    script, link: r.link, actor: who, type: 'comment',
    message: `✏️ ${who} suggested a change to scene ${idx + 1} of “${script.title || 'a script'}”`,
    dedupe: `script-suggest:${comment?.id}`,
  });
  return { ok: true, comment };
}

/** "Seen by": one row per visit (a random id the page keeps for the tab), the name updated when they type it. No IPs. */
async function logOpen(r, { name, visit }) {
  await ensure();
  const who = cleanName(name);
  const v = /^[A-Za-z0-9-]{8,64}$/.test(String(visit || '')) ? String(visit) : null;
  if (v) {
    const { rows } = await db.query(
      `UPDATE script_share_opens SET viewer_name = CASE WHEN $3 = 'Anonymous' THEN viewer_name ELSE $3 END, opened_at = NOW()
        WHERE visit_id = $1 AND script_id = $2 AND opened_at > NOW() - INTERVAL '12 hours' RETURNING id`,
      [v, r.script_id, who],
    );
    if (rows.length) return { ok: true, repeat: true };
  }
  await db.query('INSERT INTO script_share_opens (id, script_id, link_id, visit_id, viewer_name) VALUES ($1,$2,$3,$4,$5)',
    [crypto.randomUUID(), r.script_id, r.link?.id || null, v, who]);
  if (r.link?.id) await db.query('UPDATE script_share_links SET open_count = open_count + 1, last_opened_at = NOW() WHERE id = $1', [r.link.id]);
  return { ok: true, repeat: false };
}

// ── management (signed-in) ───────────────────────────────────────────────────

const LINK_COLS = `id, script_id, token, role, label, views, expires_at, (password_hash IS NOT NULL) AS has_password,
  created_by_name, created_at, revoked_at, open_count, last_opened_at`;

/** The script, if this user's brand may see it. */
async function scriptFor(scriptId, user) {
  if (!/^[0-9a-f-]{36}$/i.test(String(scriptId || ''))) return null;
  const { rows: [s] } = await db.query(
    'SELECT id, title, status, share_token, share_mode, share_expires_at, created_by, production_id FROM scripts WHERE id = $1 AND ($2::text IS NULL OR brand_id = $2)',
    [scriptId, user?.brand_id || null],
  );
  return s || null;
}
/** A link, if this user's brand may see its script. */
async function linkFor(linkId, user) {
  if (!/^[0-9a-f-]{36}$/i.test(String(linkId || ''))) return null;
  await ensure();
  const { rows: [l] } = await db.query(
    `SELECT l.* FROM script_share_links l JOIN scripts s ON s.id = l.script_id WHERE l.id = $1 AND ($2::text IS NULL OR s.brand_id = $2)`,
    [linkId, user?.brand_id || null],
  );
  return l || null;
}

/** A link as the dialog gets it — never the password hash, even if a query ever selected it. */
function safeLink(l) {
  if (!l) return null;
  const { password_hash, ...rest } = l;
  return { ...rest, has_password: rest.has_password ?? !!password_hash, views: cleanViews(rest.views) };
}

function shapeLink(l, opens) {
  const mine = opens.filter(o => (l ? String(o.link_id) === String(l.id) : !o.link_id));
  return { seen_count: l ? (l.open_count ?? mine.length) : mine.length, seen_by: mine.slice(0, 25).map(o => ({ name: o.viewer_name || 'Anonymous', at: o.opened_at })) };
}

/** Every link of a script (the original one first when it's on), each with who opened it. */
async function listLinks(script) {
  await ensure();
  const [{ rows: links }, { rows: opens }] = await Promise.all([
    db.query(`SELECT ${LINK_COLS} FROM script_share_links WHERE script_id = $1 ORDER BY created_at DESC`, [script.id]),
    db.query('SELECT link_id, viewer_name, opened_at FROM script_share_opens WHERE script_id = $1 ORDER BY opened_at DESC LIMIT 400', [script.id]),
  ]);
  const out = links.map(l => ({ ...safeLink(l), ...shapeLink(l, opens) }));
  if (script.share_token && script.share_mode && script.share_mode !== 'none') {
    out.unshift({
      id: 'legacy', legacy: true, token: script.share_token, role: cleanRole(script.share_mode), label: 'Original link',
      views: [...VIEWS], expires_at: script.share_expires_at || null, has_password: false, revoked_at: null, ...shapeLink(null, opens),
    });
  }
  return out;
}

/** Validated fields for a new link or a change. → { fields } or { error }. partial: only what's given. */
async function linkFields(body = {}, { partial = false } = {}) {
  const f = {};
  if (!partial || body.role !== undefined) {
    if (body.role !== undefined && !ROLES.includes(body.role)) return { error: 'Unknown role' };
    f.role = cleanRole(body.role);
  }
  if (!partial || body.views !== undefined) f.views = cleanViews(body.views);
  if (!partial || body.label !== undefined) f.label = cleanText(body.label, 80) || null;
  if (!partial || body.expires !== undefined) {
    const e = expiryFrom(body.expires);
    if (e.error) return { error: e.error };
    f.expires_at = e.at;
  }
  if (body.password !== undefined && body.password !== null && body.password !== '') {
    const p = passwordProblem(body.password);
    if (p) return { error: p };
    f.password_hash = await hashPassword(body.password);
  } else if (partial && (body.password === null || body.remove_password)) {
    f.password_hash = null;
  }
  return { fields: f };
}

async function createLink(script, body, user) {
  const v = await linkFields(body);
  if (v.error) return v;
  await ensure();
  const token = crypto.randomBytes(24).toString('base64url');
  const f = v.fields;
  const { rows: [l] } = await db.query(
    `INSERT INTO script_share_links (id, script_id, token, role, label, views, expires_at, password_hash, created_by, created_by_name)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING ${LINK_COLS}`,
    [crypto.randomUUID(), script.id, token, f.role, f.label, JSON.stringify(f.views), f.expires_at, f.password_hash || null,
      /^[0-9a-f-]{36}$/i.test(String(user?.id || '')) ? user.id : null, user?.name || user?.email || null],
  );
  return { link: l ? { ...safeLink(l), seen_count: 0, seen_by: [] } : null };
}

async function updateLink(link, body) {
  const v = await linkFields(body, { partial: true });
  if (v.error) return v;
  const f = v.fields;
  const sets = []; const vals = [];
  for (const [k, val] of Object.entries(f)) { vals.push(k === 'views' ? JSON.stringify(val) : val); sets.push(`${k} = $${vals.length}`); }
  if (!sets.length) return { link: safeLink(link) };
  vals.push(link.id);
  const { rows: [l] } = await db.query(`UPDATE script_share_links SET ${sets.join(', ')} WHERE id = $${vals.length} RETURNING ${LINK_COLS}`, vals);
  return { link: safeLink(l) };
}

async function revokeLink(link) {
  await db.query('UPDATE script_share_links SET revoked_at = COALESCE(revoked_at, NOW()) WHERE id = $1', [link.id]);
  return { ok: true };
}

async function listApprovals(scriptId) {
  await ensure();
  const { rows } = await db.query(
    'SELECT id, decision, name, note, link_label, version_number, created_at FROM script_approvals WHERE script_id = $1 ORDER BY created_at DESC LIMIT 100',
    [scriptId],
  );
  return rows;
}

module.exports = {
  ROLES, VIEWS, STATUSES, STATUS_LABEL, CELLS, KEY_TTL_MS,
  cleanRole, cleanViews, can, expiryFrom, isExpired, cleanName, plain,
  hashPassword, verifyPassword, passwordProblem, makeKey, checkKey,
  planDecision, ensure, resolveShare, keyFrom, sendFail, publicShoot, publicScript, shareExtras, scriptPath,
  applyDecision, addSuggestion, logOpen,
  scriptFor, linkFor, listLinks, linkFields, createLink, updateLink, revokeLink, listApprovals,
  _resetForTests: () => { ready = null; },
};
