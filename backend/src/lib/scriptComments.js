/**
 * Script comments, upgraded (Tomer, 2 Dec 2026: "do all" — @mentions that notify, assign to, suggest mode,
 * "needs my reply" triage, comments pinned on a frame, a modern sidebar).
 *
 * Columns are added to script_comments on first use (no manual migration on deploy):
 *   author_user_id   — the CP user who wrote it (null for share-link guests and old comments)
 *   author_key_hash  — sha256 of a share-link guest's browser key, so a guest can edit / delete their own comment
 *   mentions         — JSONB array of CP user ids tagged with "@Full Name"
 *   assignee_id / assignee_name / assigned_by_name / assigned_at / due_date ('YYYY-MM-DD' text)
 *   suggestion       — { scene_id, field, from, to } a proposed wording change on what_we_see / what_we_hear / location
 *   suggestion_status (pending | accepted | rejected), suggestion_decided_by / _by_id / _at
 *   anchor           — { kind: 'frame', scene_id?, shot_id?, image_index?, image_url?, x, y } (x / y are 0–1 of the frame)
 *   edited_at, deleted_at (a deleted comment with replies keeps its place in the thread)
 *
 * The pure parts (mention parsing, suggestion apply, triage, who to notify) are tested in test/scriptComments.test.js.
 * Notifications go through lib/notify/store (CP's own bell). There is no per-person Slack DM helper in CP (the only
 * DM in contracts.js is hard-wired to one approver), so Slack stays the existing #scripts channel webhook.
 */
const crypto = require('crypto');

const SUGGEST_FIELDS = ['what_we_see', 'what_we_hear', 'location'];
const FIELD_LABEL = { what_we_see: 'What We See', what_we_hear: 'What We Hear', location: 'Location', scene: 'Scene' };
const MAX_TEXT = 5000;

const db = () => require('../db');

// ── Schema ──────────────────────────────────────────────────────────────────────
let ready = null;
function ensure() {
  if (!ready) {
    ready = (async () => {
      await db().query(`ALTER TABLE script_comments
        ADD COLUMN IF NOT EXISTS author_user_id UUID,
        ADD COLUMN IF NOT EXISTS author_key_hash TEXT,
        ADD COLUMN IF NOT EXISTS mentions JSONB NOT NULL DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS assignee_id UUID,
        ADD COLUMN IF NOT EXISTS assignee_name TEXT,
        ADD COLUMN IF NOT EXISTS assigned_by_name TEXT,
        ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS due_date TEXT,                -- 'YYYY-MM-DD' (text: no time-zone shifts)
        ADD COLUMN IF NOT EXISTS suggestion JSONB,
        ADD COLUMN IF NOT EXISTS suggestion_status TEXT,
        ADD COLUMN IF NOT EXISTS suggestion_decided_by TEXT,
        ADD COLUMN IF NOT EXISTS suggestion_decided_by_id UUID,
        ADD COLUMN IF NOT EXISTS suggestion_decided_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS anchor JSONB,
        ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`);
      await db().query('CREATE INDEX IF NOT EXISTS idx_script_comments_assignee ON script_comments(assignee_id) WHERE assignee_id IS NOT NULL');
      await db().query('CREATE INDEX IF NOT EXISTS idx_script_comments_mentions ON script_comments USING GIN (mentions)');
    })().catch((e) => { ready = null; throw e; });
  }
  return ready;
}

// ── Small helpers (pure) ────────────────────────────────────────────────────────
const norm = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const escapeHtml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const decodeEntities = (s) => String(s || '')
  .replace(/&nbsp;/gi, ' ').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
  .replace(/&amp;/gi, '&');
/** A scene cell's HTML → plain text ("\n" for line breaks). */
function plainText(html) {
  return decodeEntities(String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li)>/gi, '\n')
    .replace(/<[^>]+>/g, ''))
    .replace(/ /g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const isUuid = (s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(s || ''));
/** A guest's browser key (random, 16–128 safe chars) → its hash, or null. */
function keyHash(clientKey) {
  const k = String(clientKey || '');
  return /^[A-Za-z0-9_-]{16,128}$/.test(k) ? sha256(k) : null;
}
function snippet(text, n = 120) {
  const t = squash(text);
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}
function cleanDate(d) {
  const s = String(d || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const t = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(t.getTime()) ? null : s;
}

// ── Mentions (pure) ─────────────────────────────────────────────────────────────
const BEFORE_OK = /[\s([{,;:'"“‘>]/;
const WORD_CHAR = /[\p{L}\p{N}_]/u;

/**
 * "@Full Name" tokens in a comment → CP user ids. people = [{ id, name }].
 * Longest names first ("@Dan Cohen" beats "@Dan"); a token must start the text or follow a space / bracket / quote,
 * and must not run on into a longer word. A lone "@First" counts when exactly one person has that first name.
 */
function parseMentions(text, people = []) {
  const t = String(text || '');
  if (!t.includes('@')) return [];
  const lower = t.toLowerCase();
  const list = (people || []).filter(p => p && p.id != null && String(p.name || '').trim());
  const sorted = [...list].sort((a, b) => String(b.name).trim().length - String(a.name).trim().length);
  const taken = [];
  const found = [];
  const free = (a, b) => !taken.some(([x, y]) => a < y && b > x);
  const okAt = (idx, end) => (idx === 0 || BEFORE_OK.test(t[idx - 1])) && !(t[end] && WORD_CHAR.test(t[end]));
  for (const p of sorted) {
    const needle = `@${String(p.name).trim().toLowerCase().replace(/\s+/g, ' ')}`;
    let from = 0;
    let idx;
    while ((idx = lower.indexOf(needle, from)) !== -1) {
      const end = idx + needle.length;
      if (okAt(idx, end) && free(idx, end)) {
        taken.push([idx, end]);
        if (!found.includes(String(p.id))) found.push(String(p.id));
      }
      from = idx + 1;
    }
  }
  // "@Dan" when only one Dan
  const byFirst = new Map();
  for (const p of list) {
    const first = String(p.name).trim().split(/\s+/)[0].toLowerCase();
    if (!byFirst.has(first)) byFirst.set(first, []);
    byFirst.get(first).push(p);
  }
  const re = /@([\p{L}\p{N}_'’-]+)/gu;
  let m;
  while ((m = re.exec(t))) {
    const idx = m.index;
    const end = idx + m[0].length;
    if (!free(idx, end) || !okAt(idx, end)) continue;
    const cands = byFirst.get(m[1].toLowerCase()) || [];
    if (cands.length === 1) {
      taken.push([idx, end]);
      const id = String(cands[0].id);
      if (!found.includes(id)) found.push(id);
    }
  }
  return found;
}

/** Explicit ids from the composer (kept only if they are real people) + whatever the text tags. */
function mergeMentions(explicit, text, people = []) {
  const known = new Set((people || []).map(p => String(p.id)));
  const out = [];
  for (const id of Array.isArray(explicit) ? explicit : []) {
    const s = String(id);
    if (known.has(s) && !out.includes(s)) out.push(s);
  }
  for (const id of parseMentions(text, people)) if (!out.includes(id)) out.push(id);
  return out.slice(0, 25);
}

// ── Suggestions (pure) ──────────────────────────────────────────────────────────
/** → { scene_id, field, from, to } or null. With scenes, the scene must exist. */
function cleanSuggestion(input, scenes = null) {
  if (!input || typeof input !== 'object') return null;
  const field = String(input.field || '');
  if (!SUGGEST_FIELDS.includes(field)) return null;
  const sceneId = input.scene_id == null ? '' : String(input.scene_id);
  if (!sceneId) return null;
  if (Array.isArray(scenes) && !scenes.some(s => String(s?.id) === sceneId)) return null;
  const from = String(input.from ?? '').slice(0, MAX_TEXT);
  const to = String(input.to ?? '').slice(0, MAX_TEXT);
  if (squash(from) === squash(to)) return null;
  return { scene_id: sceneId, field, from, to };
}

const reEscape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const GAP = '(?:\\s|&nbsp;| |<br\\s*/?>|</?(?:p|div|span|b|strong|i|em|u)(?:\\s[^>]*)?>)+';

/** Find plain text `from` inside a cell's HTML → [start, end] in the HTML, or null. */
function locate(html, from) {
  const cur = String(html || '');
  if (!from) return null;
  let i = cur.indexOf(from);
  if (i !== -1) return [i, i + from.length];
  const esc = escapeHtml(from);
  i = cur.indexOf(esc);
  if (i !== -1) return [i, i + esc.length];
  // Whitespace / line breaks / simple inline tags may differ between the selection and the stored HTML
  const words = squash(from).split(' ').filter(Boolean);
  if (!words.length) return null;
  const re = new RegExp(words.map(w => reEscape(escapeHtml(w)).replace(/'/g, "(?:'|&#39;|&apos;)").replace(/"/g, '(?:"|&quot;)')).join(GAP));
  const m = re.exec(cur);
  return m ? [m.index, m.index + m[0].length] : null;
}

const toHtml = (text) => escapeHtml(text).replace(/\r\n?/g, '\n').replace(/\n/g, '<br>');

/**
 * Apply a suggestion to the scenes (a copy is returned; the input is not changed).
 * → { ok: true, scenes, before, after } or { ok: false, reason: 'scene_missing' | 'bad_field' | 'text_changed', current }.
 * `from` is plain text (usually the selection the commenter made). It is found in the cell's HTML even when spaces or
 * line breaks differ; when it is the whole cell, the whole cell is replaced; an empty cell takes `to` as it is.
 */
function applySuggestion(scenes, suggestion) {
  const sg = suggestion || {};
  if (!SUGGEST_FIELDS.includes(sg.field)) return { ok: false, reason: 'bad_field' };
  const list = Array.isArray(scenes) ? scenes : [];
  const idx = list.findIndex(s => String(s?.id) === String(sg.scene_id));
  if (idx === -1) return { ok: false, reason: 'scene_missing' };
  const cur = String(list[idx][sg.field] ?? '');
  const from = String(sg.from ?? '');
  const to = String(sg.to ?? '');
  let next = null;
  const curPlain = plainText(cur);
  if (!squash(from)) {
    if (!squash(curPlain)) next = toHtml(to);
  } else {
    const at = locate(cur, from);
    if (at) {
      // inline tags the selection ran across (e.g. the "</b>" of a bold word) stay, so the HTML stays balanced
      const kept = (cur.slice(at[0], at[1]).match(/<\/?(?:b|strong|i|em|u|span)(?:\s[^>]*)?>/gi) || []).join('');
      next = cur.slice(0, at[0]) + toHtml(to) + kept + cur.slice(at[1]);
    }
    else if (squash(curPlain) === squash(from)) next = toHtml(to);
  }
  if (next == null) return { ok: false, reason: 'text_changed', current: curPlain };
  const out = list.map((s, i) => (i === idx ? { ...s, [sg.field]: next } : s));
  return { ok: true, scenes: out, before: cur, after: next };
}

// ── Frame pins (pure) ───────────────────────────────────────────────────────────
const clamp01 = (n) => Math.min(1, Math.max(0, Math.round(Number(n) * 10000) / 10000));
/** → { kind: 'frame', scene_id?, shot_id?, image_index?, image_url?, x, y } or null. */
function cleanAnchor(a) {
  if (!a || typeof a !== 'object' || a.kind !== 'frame') return null;
  const x = Number(a.x);
  const y = Number(a.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const out = { kind: 'frame', x: clamp01(x), y: clamp01(y) };
  if (a.scene_id != null && String(a.scene_id).length <= 100) out.scene_id = String(a.scene_id);
  if (a.shot_id != null && String(a.shot_id).length <= 100) out.shot_id = String(a.shot_id);
  if (Number.isInteger(a.image_index) && a.image_index >= 0 && a.image_index < 100) out.image_index = a.image_index;
  if (typeof a.image_url === 'string' && /^https?:\/\//i.test(a.image_url) && a.image_url.length <= 1000) out.image_url = a.image_url;
  if (!out.scene_id && !out.shot_id && !out.image_url) return null;
  return out;
}

// ── Who is "me" (pure) ──────────────────────────────────────────────────────────
/** Did this person write the comment? (user id, else the same name on old comments without one) */
function isBy(c, me) {
  if (!c || !me) return false;
  if (c.author_user_id) return String(c.author_user_id) === String(me.id);
  return !!me.name && norm(c.author_name) === norm(me.name);
}
const mentionIds = (c) => (Array.isArray(c?.mentions) ? c.mentions.map(String) : []);
const ts = (d) => (d ? new Date(d).getTime() : 0);

/**
 * Where a thread lands in someone's inbox. thread = top-level comment, replies = its replies.
 * → { mine, mentioned, assigned, involved, needs_reply, reasons: [...], last_at }
 * "Needs my reply" (open threads only): someone tagged me after my last word in the thread · it was assigned to me
 * and I haven't written since · someone replied on a thread I started after my last word.
 */
function triage(thread, replies = [], me) {
  const msgs = [thread, ...(replies || [])].filter(c => c && !c.deleted_at).sort((a, b) => ts(a.created_at) - ts(b.created_at));
  const meId = me?.id != null ? String(me.id) : null;
  const mineMsgs = msgs.filter(c => isBy(c, me));
  const lastMine = mineMsgs.length ? Math.max(...mineMsgs.map(c => ts(c.created_at))) : 0;
  const mine = isBy(thread, me);
  const mentionedMsgs = msgs.filter(c => meId && mentionIds(c).includes(meId) && !isBy(c, me));
  const mentioned = mentionedMsgs.length > 0;
  const assigned = !!meId && thread?.assignee_id != null && String(thread.assignee_id) === meId;
  const reasons = [];
  if (thread && thread.status === 'open' && !thread.deleted_at) {
    if (mentionedMsgs.some(c => ts(c.created_at) > lastMine)) reasons.push('mention');
    const selfAssigned = !!me?.name && norm(thread.assigned_by_name) === norm(me.name);
    if (assigned && !selfAssigned && ts(thread.assigned_at || thread.created_at) > lastMine) reasons.push('assigned');
    if (mine && (replies || []).some(r => !r.deleted_at && !isBy(r, me) && ts(r.created_at) > lastMine)) reasons.push('reply');
  }
  const last_at = msgs.length ? new Date(Math.max(...msgs.map(c => ts(c.created_at)))).toISOString() : null;
  return {
    mine, mentioned, assigned,
    involved: mine || mentioned || assigned || mineMsgs.length > 0,
    needs_reply: reasons.length > 0,
    reasons: [...new Set(reasons)],
    last_at,
  };
}

/** Threads (top-level, with .replies) → counts for the inbox tabs. */
function tabCounts(threads = []) {
  const c = { needs_reply: 0, assigned: 0, open: 0, resolved: 0 };
  for (const t of threads) {
    const open = t.status === 'open';
    if (open) c.open++; else c.resolved++;
    if (open && t.triage?.needs_reply) c.needs_reply++;
    if (open && t.triage?.assigned) c.assigned++;
  }
  return c;
}

/** Rows (top-level + replies mixed) → top-level threads with .replies sorted oldest first. */
function threadify(rows = []) {
  const top = [];
  const byParent = new Map();
  for (const r of rows) {
    if (r.parent_comment_id) {
      const k = String(r.parent_comment_id);
      if (!byParent.has(k)) byParent.set(k, []);
      byParent.get(k).push(r);
    } else top.push(r);
  }
  return top.map(t => ({ ...t, replies: (byParent.get(String(t.id)) || []).sort((a, b) => ts(a.created_at) - ts(b.created_at)) }));
}

// ── Who to notify (pure) ────────────────────────────────────────────────────────
const PRIORITY = { mention: 3, assigned: 2, reply: 1, share: 1, decided: 1 };
const TYPE_OF = { mention: 'mention', assigned: 'assigned', reply: 'comment', share: 'comment', decided: 'comment' };

/**
 * An event on a comment → [{ userId, reason, type }] — one per person, the strongest reason wins, never the actor.
 * comment = the comment after the change; parent = its thread's top comment (replies); script = { created_by };
 * prevMentions / prevAssignee = before an edit (so only new tags / a new assignee notify); via = 'cp' | 'share'.
 */
function recipients({ comment, parent = null, script = null, actorId = null, prevMentions = [], prevAssignee = null, via = 'cp', created = true }) {
  const out = new Map();
  const actor = actorId != null ? String(actorId) : null;
  const add = (uid, reason) => {
    if (uid == null) return;
    const id = String(uid);
    if (!isUuid(id) || id === actor) return;
    const cur = out.get(id);
    if (!cur || PRIORITY[reason] > PRIORITY[cur]) out.set(id, reason);
  };
  const before = new Set((prevMentions || []).map(String));
  for (const id of mentionIds(comment)) if (!before.has(id)) add(id, 'mention');
  if (comment?.assignee_id && String(comment.assignee_id) !== String(prevAssignee || '')) add(comment.assignee_id, 'assigned');
  if (created && parent) {
    add(parent.author_user_id, 'reply');
    add(parent.assignee_id, 'reply');
  }
  if (created && !parent && via === 'share' && script?.created_by) add(script.created_by, 'share');
  return [...out.entries()].map(([userId, reason]) => ({ userId, reason, type: TYPE_OF[reason] }));
}

/** The bell's sentence for one reason. */
function messageFor(reason, { actor = 'Someone', title = 'a script', text = '', due = null, accepted = null } = {}) {
  const q = text ? `: “${snippet(text, 90)}”` : '';
  const t = `“${snippet(title, 60)}”`;
  switch (reason) {
    case 'mention': return `${actor} mentioned you on ${t}${q}`;
    case 'assigned': return `${actor} assigned you a comment on ${t}${due ? ` · due ${due}` : ''}${q}`;
    case 'reply': return `${actor} replied on ${t}${q}`;
    case 'share': return `${actor} commented on ${t} (share link)${q}`;
    case 'decided': return `${actor} ${accepted ? 'accepted' : 'rejected'} your suggested edit on ${t}`;
    default: return `${actor} on ${t}${q}`;
  }
}

/** Extra lines for the #scripts Slack channel post (the existing webhook). */
function slackLines({ comment, scenes = [], mentionNames = [], assignee = null }) {
  const c = comment || {};
  const sceneRow = c.scene_id ? (scenes || []).find(sc => String(sc?.id) === String(c.scene_id)) : null;
  const location = plainText(sceneRow?.location || '');
  const cellLabel = FIELD_LABEL[c.cell] || c.cell || '';
  return [
    location ? `*Scene:* ${snippet(location, 60)}` : null,
    cellLabel ? `*In:* ${cellLabel}` : null,
    c.text ? `*Comment:* "${snippet(c.text, 120)}"` : null,
    c.suggestion ? `*Suggested edit:* "${snippet(c.suggestion.from, 60)}" → "${snippet(c.suggestion.to, 80)}"` : null,
    mentionNames.length ? `*Tagged:* ${mentionNames.join(', ')}` : null,
    assignee ? `*Assigned to:* ${assignee.name}${c.due_date ? ` (due ${c.due_date})` : ''}` : null,
    c.anchor ? '*Pinned on a frame*' : null,
  ].filter(Boolean);
}

/** The app path a script-comment notification opens. */
function linkFor(scriptId, commentId) {
  return `/scripts?script_id=${encodeURIComponent(scriptId)}&comments=1${commentId ? `&comment=${encodeURIComponent(commentId)}` : ''}`;
}

// ── DB-backed pieces ────────────────────────────────────────────────────────────
let peopleCache = { at: 0, list: [] };
/** Active CP users: [{ id, name, email }] (cached 5 minutes). */
async function people() {
  if (Date.now() - peopleCache.at < 5 * 60 * 1000) return peopleCache.list;
  const { rows } = await db().query("SELECT id, name, email FROM users WHERE deleted_at IS NULL AND COALESCE(active, true) AND COALESCE(name, '') <> '' ORDER BY name");
  peopleCache = { at: Date.now(), list: rows.map(r => ({ id: String(r.id), name: r.name, email: r.email })) };
  return peopleCache.list;
}

/**
 * Who a guest on a share link can @mention (2 Dec 2026): only the studio people already on this script — whoever made
 * it, wrote or was tagged in a comment, or has one assigned — never the whole company. (pure) → [user id]
 */
function involvedIds({ script = null, comments = [] } = {}) {
  const ids = new Set();
  const add = (v) => { if (v != null && isUuid(String(v))) ids.add(String(v)); };
  add(script?.created_by);
  for (const c of comments || []) {
    add(c.author_user_id);
    add(c.assignee_id);
    for (const m of Array.isArray(c.mentions) ? c.mentions : []) add(m);
  }
  return [...ids];
}

/** The share link's @mention list for a script: [{ id, name }] (no e-mails — guests see it). */
async function sharePeople(script) {
  await ensure();
  const { rows } = await db().query('SELECT author_user_id, assignee_id, mentions FROM script_comments WHERE script_id = $1', [script.id]);
  const ids = new Set(involvedIds({ script, comments: rows }));
  if (!ids.size) return [];
  return (await people().catch(() => [])).filter(p => ids.has(String(p.id))).map(p => ({ id: p.id, name: p.name }));
}

/** Send the bell notifications for an event (never throws). Returns how many were written. */
async function notifyEvent({ comment, parent = null, script, actor, prevMentions, prevAssignee, via = 'cp', created = true, reasonOverride = null, extra = {}, stamp = null }) {
  try {
    const list = reasonOverride
      ? reasonOverride.map(r => ({ ...r, type: TYPE_OF[r.reason] }))
      : recipients({ comment, parent, script, actorId: actor?.id, prevMentions, prevAssignee, via, created });
    if (!list.length) return 0;
    const store = require('./notify/store');
    let n = 0;
    for (const r of list) {
      n += await store.notify({
        userIds: [r.userId], type: r.type,
        message: messageFor(r.reason, {
          actor: actor?.name || 'Someone', title: script?.title || 'a script',
          text: comment?.text || (comment?.suggestion ? `suggested “${snippet(comment.suggestion.to, 60)}”` : ''),
          due: comment?.due_date || null, ...extra,
        }),
        link: linkFor(comment.script_id, parent?.id || comment.id),
        meta: { kind: 'script_comment', script_id: comment.script_id, comment_id: comment.id, reason: r.reason },
        actor: actor?.name || null,
        dedupe: `scriptc:${comment.id}:${r.reason}:${created ? 'new' : (stamp ? new Date(stamp).getTime() : Date.now())}`,
        productionId: script?.production_id || null,
        slack: r.type === 'mention' || r.type === 'assigned',   // tags and assignments also reach Slack (2 Dec 2026)
      });
    }
    return n;
  } catch (e) {
    console.warn('[script-comments] notify:', e.message);
    return 0;
  }
}

/**
 * Create a comment (both the signed-in route and the share link use this).
 * script = { id, title, scenes, production_id, created_by }; user = req.user (cp) or null (share); body = request body.
 * → the new row. Throws { status, message } for bad input.
 */
async function createComment({ script, body = {}, user = null, via = 'cp' }) {
  await ensure();
  const bad = (message) => Object.assign(new Error(message), { status: 400 });
  const text = String(body.text ?? '').trim().slice(0, MAX_TEXT);
  let parent = null;
  if (body.parent_comment_id) {
    const { rows } = await db().query('SELECT * FROM script_comments WHERE id = $1 AND script_id = $2', [body.parent_comment_id, script.id]);
    parent = rows[0] || null;
    if (!parent) throw bad('That thread is gone');
    if (parent.parent_comment_id) {
      const { rows: top } = await db().query('SELECT * FROM script_comments WHERE id = $1', [parent.parent_comment_id]);
      parent = top[0] || parent;
    }
  }
  const suggestion = parent ? null : cleanSuggestion(body.suggestion, script.scenes);
  const anchor = parent ? null : cleanAnchor(body.anchor);
  if (!text && !suggestion) throw bad('text is required');

  const isCp = via === 'cp' && user;
  const authorName = isCp
    ? (user.name || user.email || String(body.author_name || '').trim() || 'Anonymous')
    : (String(body.author_name || '').trim().slice(0, 80) || 'Anonymous');
  // a guest can tag only the people already on this script (sharePeople); the studio can tag anyone
  const ppl = isCp ? await people().catch(() => []) : await sharePeople(script).catch(() => []);
  const mentions = mergeMentions(body.mentions, text, ppl);
  let assignee = null;
  if (isCp && !parent && body.assignee_id) {
    assignee = ppl.find(p => String(p.id) === String(body.assignee_id)) || null;
  }
  const due = assignee ? cleanDate(body.due_date) : null;
  const sceneId = parent ? (parent.scene_id || null) : (body.scene_id || suggestion?.scene_id || anchor?.scene_id || null);
  const cell = parent ? null : (body.cell || suggestion?.field || null);

  const { rows } = await db().query(
    `INSERT INTO script_comments (id, script_id, scene_id, cell, selected_text, text, author_name, parent_comment_id,
       author_user_id, author_key_hash, mentions, assignee_id, assignee_name, assigned_by_name, assigned_at, due_date,
       suggestion, suggestion_status, anchor)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING *`,
    [
      crypto.randomUUID(), script.id, sceneId, cell,
      parent ? null : (body.selected_text ? String(body.selected_text).slice(0, MAX_TEXT) : (suggestion?.from || null)),
      text, authorName, parent?.id || null,
      isCp && isUuid(user.id) ? user.id : null,
      isCp ? null : keyHash(body.client_key),
      JSON.stringify(mentions),
      assignee?.id || null, assignee?.name || null, assignee ? authorName : null, assignee ? new Date().toISOString() : null, due,
      suggestion ? JSON.stringify(suggestion) : null, suggestion ? 'pending' : null,
      anchor ? JSON.stringify(anchor) : null,
    ],
  );
  const row = rows[0];
  await notifyEvent({ comment: row, parent, script, actor: { id: isCp ? user.id : null, name: authorName }, via, created: true });
  return { comment: row, parent, mentionNames: mentions.map(id => ppl.find(p => p.id === id)?.name).filter(Boolean), assignee };
}

module.exports = {
  SUGGEST_FIELDS, FIELD_LABEL,
  ensure, people, sharePeople, createComment, notifyEvent,
  // pure
  norm, escapeHtml, plainText, keyHash, snippet, cleanDate, isUuid,
  parseMentions, mergeMentions,
  cleanSuggestion, locate, applySuggestion, toHtml,
  cleanAnchor, involvedIds,
  isBy, triage, tabCounts, threadify,
  recipients, messageFor, linkFor, slackLines,
};
