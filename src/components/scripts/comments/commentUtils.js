// Script comments — shared helpers for the sidebar, the inbox and frame pins (2 Dec 2026). Pure except the
// localStorage / crypto bits at the bottom, which never throw.

export const SUGGEST_FIELDS = ['what_we_see', 'what_we_hear', 'location'];
export const FIELD_LABEL = { what_we_see: 'What We See', what_we_hear: 'What We Hear', location: 'Location', scene: 'Scene' };

export function timeAgo(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  const diff = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diff < 45) return 'just now';
  if (diff < 3600) return `${Math.max(1, Math.floor(diff / 60))}m`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h`;
  if (diff < 604800) return `${Math.floor(diff / 86400)}d`;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
export const fullDate = (dateStr) => (dateStr ? new Date(dateStr).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');

/** "2026-12-05" → { label: 'Dec 5', overdue, soon } */
export function dueInfo(due) {
  const s = String(due || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const days = Math.round((date - today) / 86400000);
  const label = days === 0 ? 'today' : days === 1 ? 'tomorrow' : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return { label, overdue: days < 0, soon: days >= 0 && days <= 1 };
}

function hash(str) {
  let h = 0;
  for (const ch of String(str || '')) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return h;
}
export const avatarColor = (name) => `hsl(${hash(name || 'A') % 360}, 55%, 52%)`;
export function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return ((parts[0][0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');

/** Rows → top-level threads with .replies (oldest first). */
export function threadify(comments = []) {
  const top = [];
  const byParent = {};
  for (const c of comments || []) {
    if (c.parent_comment_id) (byParent[c.parent_comment_id] ||= []).push(c);
    else top.push(c);
  }
  const t = (x) => new Date(x.created_at).getTime();
  return top.map(c => ({ ...c, replies: (byParent[c.id] || []).sort((a, b) => t(a) - t(b)) }));
}

/** Did `me` write this? me = { id?, name?, keyHash? } */
export function isMine(c, me) {
  if (!c || !me) return false;
  if (c.author_user_id) return !!me.id && String(c.author_user_id) === String(me.id);
  if (c.author_key_hash) return !!me.keyHash && c.author_key_hash === me.keyHash;
  return !!me.id && !!me.name && norm(c.author_name) === norm(me.name);   // old comments: signed-in name match only
}

/** "@Full Name" ids in a text (people = [{ id, name }]) — the server reads the text again. */
export function extractMentionIds(text, people = []) {
  const t = String(text || '');
  if (!t.includes('@') || !people?.length) return [];
  const lower = t.toLowerCase();
  const out = [];
  const taken = [];
  for (const p of [...people].sort((a, b) => String(b.name).length - String(a.name).length)) {
    const needle = `@${norm(p.name)}`;
    let i = lower.indexOf(needle);
    while (i !== -1) {
      const end = i + needle.length;
      const okBefore = i === 0 || /[\s([{,;:'"“‘]/.test(t[i - 1]);
      const okAfter = !t[end] || !/[\p{L}\p{N}_]/u.test(t[end]);
      if (okBefore && okAfter && !taken.some(([a, b]) => i < b && end > a)) {
        taken.push([i, end]);
        if (!out.includes(String(p.id))) out.push(String(p.id));
      }
      i = lower.indexOf(needle, i + 1);
    }
  }
  return out;
}

/** Text → [{ text, mention }] so "@Full Name" tokens can be highlighted. */
export function mentionParts(text, people = []) {
  const t = String(text || '');
  if (!t.includes('@')) return [{ text: t, mention: false }];
  const names = (people || []).map(p => String(p.name || '').trim()).filter(Boolean).sort((a, b) => b.length - a.length);
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = names.length
    ? new RegExp(`(^|[\\s([{,;:'"“‘])(@(?:${names.map(esc).join('|')}))(?![\\p{L}\\p{N}_])`, 'giu')
    : /(^|[\s([{,;:'"“‘])(@[\p{L}\p{N}_]+)/gu;
  const parts = [];
  let last = 0;
  let m;
  while ((m = re.exec(t))) {
    const start = m.index + m[1].length;
    if (start > last) parts.push({ text: t.slice(last, start), mention: false });
    parts.push({ text: m[2], mention: true });
    last = start + m[2].length;
  }
  if (last < t.length) parts.push({ text: t.slice(last), mention: false });
  return parts;
}

/** A scene cell's HTML → plain text. */
export function plainFromHtml(html) {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li)>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;/gi, "'").replace(/&amp;/gi, '&')
    .replace(/\n{3,}/g, '\n\n').trim();
}

/** Word diff (LCS) → [{ type: 'same' | 'del' | 'add', text }]. Long texts fall back to "all out, all in". */
export function wordDiff(a, b) {
  const A = String(a || '').split(/(\s+)/).filter(s => s !== '');
  const B = String(b || '').split(/(\s+)/).filter(s => s !== '');
  if (A.length * B.length > 160000) return [{ type: 'del', text: String(a || '') }, { type: 'add', text: String(b || '') }];
  const n = A.length;
  const m = B.length;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = [];
  const push = (type, text) => { const p = out[out.length - 1]; if (p && p.type === type) p.text += text; else out.push({ type, text }); };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) { push('same', A[i]); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) { push('del', A[i]); i++; } else { push('add', B[j]); j++; }
  }
  while (i < n) push('del', A[i++]);
  while (j < m) push('add', B[j++]);
  return out;
}

// ── Frame pins ───────────────────────────────────────────────────────────────────
/** Which frame an anchor sits on — shots first, else scene + picture index. */
export const frameKey = (a) => (a?.shot_id ? `shot:${a.shot_id}` : `scene:${a?.scene_id ?? ''}:${a?.image_index ?? 0}`);
/** Comments → Map(commentId → pin number), numbered per frame by creation time (same numbers in pins and sidebar). */
export function pinNumbers(comments = []) {
  const groups = {};
  for (const c of comments || []) {
    if (c.parent_comment_id || c.deleted_at || c.anchor?.kind !== 'frame') continue;
    (groups[frameKey(c.anchor)] ||= []).push(c);
  }
  const out = new Map();
  for (const list of Object.values(groups)) {
    list.sort((a, b) => new Date(a.created_at) - new Date(b.created_at)).forEach((c, i) => out.set(c.id, i + 1));
  }
  return out;
}

// ── Browser bits (never throw) ───────────────────────────────────────────────────
/** The signed-in person from the CP token (id, name, email, role) — or null. */
export function jwtUser() {
  try {
    const t = localStorage.getItem('cp_auth_token');
    if (!t) return null;
    const b64 = t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(b64.padEnd(b64.length + ((4 - (b64.length % 4)) % 4), '=')), ch => ch.charCodeAt(0));
    const p = JSON.parse(new TextDecoder().decode(bytes));
    if (p.exp && p.exp * 1000 < Date.now()) return null;
    return p?.id ? { id: String(p.id), name: p.name || p.email || '', email: p.email || '', role: p.role || '', super_admin: !!p.super_admin } : null;
  } catch { return null; }
}

/** A random key kept in this browser, so a share-link guest can edit / delete their own comments. */
export function clientKey() {
  try {
    let k = localStorage.getItem('cp_commenter_key');
    if (k && /^[A-Za-z0-9_-]{16,128}$/.test(k)) return k;
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    k = Array.from(bytes, b => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[b % 64]).join('');
    localStorage.setItem('cp_commenter_key', k);
    return k;
  } catch { return null; }
}

export async function sha256Hex(s) {
  try {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(s)));
    return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
  } catch { return null; }
}
