// The script start box's rules (2 Dec 2026) — pure functions, no React, so a node test runs them too
// (backend/test/scriptsCreate.test.js). What was typed or dropped, the title and production guesses, and the scene
// edits of the preview (merge, split, move text, reorder).

const CLAUDE_LINK = /^https?:\/\/(?:[a-z0-9-]+\.)*(?:claude\.ai|claude\.site|claudeusercontent\.com)(?:[/?#:]|$)/i;

export const PRODUCTS = ['Face Cream', 'Gravité', 'NeoRoot', 'Anti-Gray Serum', 'Instant Eye Firming Cream', 'Neck Cream', 'Hand Cream',
  'Face Wash', 'Thickening Shampoo', 'Hair Revival Kit', 'Ab Firming Cream', 'Gravité Deodorant', 'Shaving Gel', 'Face Mask'];
export const LENGTHS = [15, 30, 60, 90];
export const ANGLES = ['Problem → solution', 'Testimonial', 'Before & after', 'Humor', 'Founder story', 'Social proof', 'Gift'];
export const CTAS = ['Shop now', 'Try it risk-free', 'Get yours today', 'Link in bio'];
export const DIRECTIONS = ['Shorter — 15 seconds', 'A new hook', 'More emotional', 'Funnier', 'For Gravité', 'For TV'];
export const FILE_TYPES = '.pdf,.docx,.doc,.pptx,.txt,.fountain,.fdx,text/plain';

const SCRIPT_MARKERS = /^\s*(?:scene\s*\d+|sc\.?\s*\d+|(?:int|ext|int\.?\/ext)[.\s]|v\d+\b|vo\b|v\.o\.|voice\s*over|super\b|sfx\b|music\b|cut to|fade (?:in|out)|we see\b|we hear\b|on screen|ost\b|cta\b|title card|\d{1,2}\s*[-–.:)]\s|\(?\d{1,2}:\d{2}\)?|\[?\d{1,2}s\]?\b)/i;
const LABEL_LINE = /^[A-Z][A-Z0-9 .'’()/-]{1,28}:\s*\S/;   // "MIKE:", "VO:", "SUPER:"

/** How script-like pasted text is: markers, speaker labels, table rows, many lines (pure). */
export function scriptScore(text) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let score = 0;
  for (const l of lines) {
    if (SCRIPT_MARKERS.test(l)) score += 2;
    else if (LABEL_LINE.test(l)) score += 1.5;
    if (l.includes('\t') || /\s\|\s/.test(l)) score += 1;
  }
  if (lines.length >= 8) score += 2;
  if (lines.length >= 15) score += 2;
  return { score, lines: lines.length };
}

/**
 * What's in the box → { kind, action, label, url?, itemId? }
 * kind: empty | file | gdoc | gslides | monday | claude | url | script | brief | short
 * action: import | brief | null (nothing to do yet)
 */
export function detectInput({ text = '', file = null } = {}) {
  if (file) return { kind: 'file', action: 'import', label: fileLabel(file.name) };
  const s = String(text || '').trim();
  if (!s) return { kind: 'empty', action: null, label: '' };
  if (/^https?:\/\/\S+$/i.test(s)) {
    if (CLAUDE_LINK.test(s)) return { kind: 'claude', action: null, label: 'Claude link', url: s };
    if (/docs\.google\.com\/document\/d\//.test(s)) return { kind: 'gdoc', action: 'import', label: 'Google Doc', url: s };
    if (/docs\.google\.com\/presentation\/d\//.test(s)) return { kind: 'gslides', action: 'import', label: 'Google Slides', url: s };
    const item = s.match(/monday\.com\/.*?\/(?:pulses|items)\/(\d{5,20})/) || s.match(/monday\.com\/.*?[?&]item(?:_id)?=(\d{5,20})/);
    if (item) return { kind: 'monday', action: 'brief', label: 'Monday ticket', url: s, itemId: item[1] };
    return { kind: 'url', action: null, label: 'Link', url: s };
  }
  if (s.length < 12) return { kind: 'short', action: null, label: '' };
  const { score, lines } = scriptScore(s);
  // A script: several script markers, or a long multi-line text. A brief: a few sentences describing the spot.
  if (score >= 6 || (lines >= 6 && score >= 3) || lines >= 14) return { kind: 'script', action: 'import', label: 'Script text' };
  return { kind: 'brief', action: 'brief', label: 'Brief' };
}

export function fileLabel(name) {
  const e = (String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || '';
  return { pdf: 'PDF', docx: 'Word file', doc: 'Word file', pptx: 'PowerPoint', txt: 'Text file', fountain: 'Fountain screenplay', fdx: 'Final Draft file' }[e] || 'File';
}

/** "Gravite_TV_30s_v3_FINAL (1).docx" → "Gravite TV 30s v3" (pure). */
export function titleFromFileName(name) {
  let t = String(name || '').replace(/\.[a-z0-9]{2,8}$/i, '');
  t = t.replace(/_+/g, ' ').replace(/(?<=\S)-(?=\S)/g, ' ').replace(/\s+-\s+/g, ' — ');
  t = t.replace(/\(\d+\)|\bcopy of\b|\bcopy\b|\bfinal\b|\bdraft\b/gi, ' ');
  t = t.replace(/\s*—\s*$/, '').replace(/^\s*—\s*/, '').replace(/\s{2,}/g, ' ').trim();
  return t.slice(0, 80);
}

/** The first line of pasted text when it reads like a title, else "" (pure). */
export function titleFromText(text) {
  const first = String(text || '').split(/\r?\n/).map((l) => l.trim()).find(Boolean) || '';
  if (!first || first.length > 60 || SCRIPT_MARKERS.test(first) || LABEL_LINE.test(first) || first.includes('\t')) return '';
  if (/[.!?]$/.test(first) && first.split(' ').length > 6) return '';
  return first.replace(/^(title|script)\s*[:\-–—]\s*/i, '').trim();
}

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const STOP = new Set(['the', 'a', 'an', 'and', 'of', 'for', 'with', 'v1', 'v2', 'v3', 'tv', 'ai', 'spot', 'script', 'video', 'ad', 'ads', 'new',
  'campaign', 'particle', 'main', 'production', 'version', 'final', 'draft', 'cut', 's', '15s', '30s', '60s', '90s', 'meta', 'ugc']);
const words = (s) => norm(s).split(' ').filter((w) => w.length > 1 && !STOP.has(w));

/** The product a brief / title names, from a list (pure). Longest name wins ("Gravité Deodorant" over "Gravité"). */
export function guessProduct(text, products = PRODUCTS) {
  const hay = ` ${norm(text)} `;
  const hit = [...products].sort((a, b) => b.length - a.length).find((p) => hay.includes(` ${norm(p)} `));
  if (hit) return hit;
  if (/\bgravit/.test(hay)) return products.find((p) => norm(p) === 'gravite') || '';
  return '';
}

/** "a 60-second spot" / "30s" / ":15" → the nearest of 15/30/60/90, or null (pure). */
export function guessLength(text) {
  const m = String(text || '').match(/(?:^|[^\d])(\d{1,3})\s*(?:-\s*)?(?:s\b|sec\b|secs\b|second|seconds|”|")|:(\d{2})\b/i);
  const n = m ? Number(m[1] || m[2]) : null;
  if (!n || n < 5 || n > 180) return null;
  return LENGTHS.reduce((best, l) => (Math.abs(l - n) < Math.abs(best - n) ? l : best), LENGTHS[0]);
}

const DONE = /^(completed|paid|archived|wrap-up)$/i;

/**
 * The production a script name points to (pure): words of the name (and the product) against each production's
 * name and products. Ongoing productions beat finished ones, a nearer date breaks a tie. → { id, name, score } | null
 */
export function guessProduction(name, productions = [], { product = '', today = new Date() } = {}) {
  const want = new Set([...words(name), ...words(product)]);
  if (!want.size) return null;
  const prodNorm = norm(product);
  let best = null;
  for (const p of productions || []) {
    if (!p?.id) continue;
    const have = new Set([...words(p.project_name), ...(p.product_type || []).flatMap(words)]);
    let score = 0;
    for (const w of want) if (have.has(w)) score += w.length >= 5 ? 2 : 1;
    if (prodNorm && (p.product_type || []).some((t) => norm(t) === prodNorm)) score += 2;
    if (!score) continue;
    if (!DONE.test(p.stage || '')) score += 1.5;
    const d = Date.parse(p.planned_start || p.planned_end || '');
    const dist = Number.isFinite(d) ? Math.abs(d - today.getTime()) / 86400000 : 9999;
    if (!best || score > best.score || (score === best.score && dist < best.dist)) best = { id: p.id, name: p.project_name, score, dist };
  }
  return best && best.score >= 3 ? { id: best.id, name: best.name, score: best.score } : null;
}

// ── Scene text: the app stores HTML (escaped, <br>); the preview edits plain text ─────────────────────────────
export function htmlToPlain(html) {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li)>\s*/gi, '\n').replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '');
}
export function plainToHtml(text) {
  return String(text || '').replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '').split('\n')
    .map((l) => l.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')).join('<br>');
}

let seq = 0;
const newId = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `s-${Date.now().toString(36)}-${(seq++).toString(36)}`);

/** Server scenes (HTML) → preview scenes (plain text). */
export function toDraft(scenes = []) {
  return scenes.map((s) => ({ id: s.id || newId(), location: htmlToPlain(s.location), see: htmlToPlain(s.what_we_see), hear: htmlToPlain(s.what_we_hear), duration: s.duration || '', images: s.images || [] }));
}
/** Preview scenes → the scenes POST /api/scripts saves. */
export function fromDraft(draft = []) {
  return draft
    .filter((d) => d.location.trim() || d.see.trim() || d.hear.trim() || (d.images || []).length)
    .map((d, i) => ({ id: d.id || newId(), order: i, location: d.location.trim(), what_we_see: plainToHtml(d.see), what_we_hear: plainToHtml(d.hear), duration: d.duration || '', collapsed: false, images: d.images || [] }));
}

const joinText = (a, b) => [a, b].map((x) => String(x || '').trim()).filter(Boolean).join('\n');
const secs = (d) => { const m = String(d || '').match(/^\s*(\d+(?:\.\d+)?)\s*s?\s*$/i); return m ? Number(m[1]) : null; };

/** Scene i + scene i+1 → one scene (pure). */
export function mergeWithNext(draft, i) {
  if (i < 0 || i >= draft.length - 1) return draft;
  const a = draft[i];
  const b = draft[i + 1];
  const da = secs(a.duration);
  const db = secs(b.duration);
  const merged = {
    ...a,
    location: a.location.trim() || b.location.trim(),
    see: joinText(a.see, b.see),
    hear: joinText(a.hear, b.hear),
    duration: da != null && db != null ? `${da + db}s` : a.duration || b.duration,
    images: [...(a.images || []), ...(b.images || [])],
  };
  return [...draft.slice(0, i), merged, ...draft.slice(i + 2)];
}

/** Text split at a caret, else at the line nearest the middle (pure). */
function cut(text, at) {
  const t = String(text || '');
  if (Number.isInteger(at) && at > 0 && at < t.length) return [t.slice(0, at).trimEnd(), t.slice(at).trimStart()];
  const lines = t.split('\n');
  if (lines.length < 2) return [t, ''];
  const k = Math.ceil(lines.length / 2);
  return [lines.slice(0, k).join('\n'), lines.slice(k).join('\n')];
}

/**
 * Split scene i in two (pure). With a caret ({ field: 'see'|'hear', at }) that field splits there and the other
 * field stays with the first half; without one, both fields split at their middle line.
 */
export function splitScene(draft, i, caret = null) {
  const s = draft[i];
  if (!s) return draft;
  let first;
  let second;
  if (caret && (caret.field === 'see' || caret.field === 'hear')) {
    const [x, y] = cut(s[caret.field], caret.at);
    first = { ...s, [caret.field]: x };
    second = { id: newId(), location: s.location, see: '', hear: '', duration: '', images: [], [caret.field]: y };
  } else {
    const [s1, s2] = cut(s.see);
    const [h1, h2] = cut(s.hear);
    first = { ...s, see: s1, hear: h1 };
    second = { id: newId(), location: s.location, see: s2, hear: h2, duration: '', images: [] };
  }
  return [...draft.slice(0, i), first, second, ...draft.slice(i + 1)];
}

/** Move text from one field to the other (pure): the selection [start, end) if there is one, else the whole field. */
export function moveText(draft, i, from, sel = null) {
  const s = draft[i];
  if (!s || (from !== 'see' && from !== 'hear')) return draft;
  const to = from === 'see' ? 'hear' : 'see';
  const src = String(s[from] || '');
  const hasSel = sel && Number.isInteger(sel.start) && Number.isInteger(sel.end) && sel.end > sel.start;
  const piece = hasSel ? src.slice(sel.start, sel.end) : src;
  if (!piece.trim()) return draft;
  const rest = hasSel ? (src.slice(0, sel.start) + src.slice(sel.end)).replace(/\n{3,}/g, '\n\n').trim() : '';
  const next = { ...s, [from]: rest, [to]: joinText(s[to], piece) };
  return [...draft.slice(0, i), next, ...draft.slice(i + 1)];
}

/** Move scene from → to (pure). */
export function moveScene(draft, from, to) {
  if (from === to || from < 0 || to < 0 || from >= draft.length || to >= draft.length) return draft;
  const out = [...draft];
  const [x] = out.splice(from, 1);
  out.splice(to, 0, x);
  return out;
}

export function removeScene(draft, i) {
  return draft.filter((_, k) => k !== i);
}

/** Total seconds when every scene has a duration like "4s", else null. */
export function totalSeconds(draft) {
  const ns = draft.map((d) => secs(d.duration));
  return ns.length && ns.every((n) => n != null) ? ns.reduce((a, b) => a + b, 0) : null;
}
