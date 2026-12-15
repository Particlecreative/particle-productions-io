/**
 * Task pictures for the Studio and the creative team's CP (Tomer, 29 Nov 2026: "make it visual — designers and editors
 * think in frames"). The same picture the Creative Weekly deck picks (lib/creative/media.autoPick):
 *   · work in progress → its latest Figma frame / Frame.io version (the browser marks it "WIP · Not final")
 *   · delivered        → the Dropbox final, else one Figma frame
 * Links come from the task's columns, else the newest one the maker posted in its updates (the Captain's rule).
 *
 * <img> can't send the login header, so the browser gets short-lived signed URLs:
 *   /api/studio/t/:itemId/:variant?e=<unix>&s=<sig>    variant = thumb | full | play
 * served before the login check (routes/studio.js) — the signature is the permission, and it is only handed to people
 * who may see the task (the creative team: their own tasks).
 * Also used by: the delivery checklist's auto-tick (dropboxFiles), My reel.
 */
const crypto = require('crypto');
const monday = require('../monday');
const media = require('../creative/media');
const { getCreativeConfig } = require('../creative/config');
const { canonicalUrl, linkKind } = require('../creative/snapshot');

const TTL_MS = 12 * 60 * 60 * 1000;
const RESOLVE_TTL_MS = 15 * 60 * 1000;
const VARIANTS = new Set(['thumb', 'full', 'play']);
const ID_RE = /^\d{4,20}$/;
const norm = (s) => String(s || '').trim().toLowerCase();

const secret = () => process.env.CREATIVE_MEDIA_SECRET || `${process.env.JWT_SECRET || 'dev'}:creative-media`;
const sigOf = (id, variant, e) => crypto.createHmac('sha256', secret()).update(`studio-thumb|${id}|${variant}|${e}`).digest('base64url').slice(0, 32);

function signedUrl(id, variant, now = Date.now()) {
  if (!ID_RE.test(String(id)) || !VARIANTS.has(variant)) return null;
  const e = Math.floor((now + TTL_MS) / 1000);
  return `/api/studio/t/${id}/${variant}?e=${e}&s=${sigOf(String(id), variant, e)}`;
}
function verify(id, variant, e, s) {
  if (!ID_RE.test(String(id)) || !VARIANTS.has(variant) || !e || !s || Number(e) * 1000 < Date.now()) return false;
  const a = Buffer.from(String(s));
  const b = Buffer.from(sigOf(String(id), variant, e));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ── Reading the tasks: links, status, people ────────────────────────────────────────────────────────────────────────
function linkUrl(cv) {
  if (!cv) return null;
  if (cv.url) return cv.url;
  try { const v = JSON.parse(cv.value || 'null'); if (v?.url) return v.url; } catch { /* not JSON */ }
  const t = String(cv.text || '');
  const m = t.match(/https?:\/\/\S+/);
  return m ? m[0] : null;
}
function peopleIds(cv) {
  try { return (JSON.parse(cv?.value || 'null')?.personsAndTeams || []).filter(p => p.kind !== 'team').map(p => String(p.id)); } catch { return []; }
}

/**
 * Tasks by id → [{ id, board, status: { label, category }, links: { frame, figma, dropbox }, people, requested_by }].
 * One Monday read for up to 50 tasks; the newest link in the updates fills an empty Figma (design) / Frame.io (video).
 */
async function readTasks(ids, { brandId = 'particle' } = {}) {
  const want = [...new Set(ids.map(String))].filter(id => ID_RE.test(id)).slice(0, 50);
  if (!want.length) return [];
  const config = await getCreativeConfig(brandId);
  const byBoard = {};
  const cols = new Set();
  for (const [bk, b] of Object.entries(config.boards)) {
    byBoard[String(b.board_id)] = bk;
    for (const role of ['status', 'frame', 'figma', 'dropbox', 'person', 'requested_by']) if (b.columns?.[role]) cols.add(b.columns[role]);
  }
  const d = await monday.mondayQuery(`query ($ids: [ID!], $cols: [String!]) { items(ids: $ids) { id board { id }
    column_values(ids: $cols) { id text value ... on LinkValue { url } ... on StatusValue { label } } } }`,
  { ids: want, cols: [...cols] }, { retries: 1, timeoutMs: 20000 });
  const out = [];
  for (const raw of d?.items || []) {
    const bk = byBoard[String(raw.board?.id)];
    if (!bk) continue;
    const b = config.boards[bk];
    const cv = Object.fromEntries((raw.column_values || []).map(c => [c.id, c]));
    const get = (role) => (b.columns?.[role] ? cv[b.columns[role]] : null);
    const label = get('status')?.label ?? get('status')?.text ?? '';
    let category = 'other';
    for (const [cat, labels] of Object.entries(b.statuses || {})) if (labels.some(l => norm(l) === norm(label))) { category = cat; break; }
    out.push({
      id: String(raw.id), board: bk, status: { label, category },
      links: { frame: linkUrl(get('frame')), figma: linkUrl(get('figma')), dropbox: linkUrl(get('dropbox')) },
      people: peopleIds(get('person')), requested_by: peopleIds(get('requested_by')),
    });
  }
  // An empty Figma / Frame.io column: the newest link posted in the updates
  const missing = out.filter(t => !(t.board === 'design' ? t.links.figma : t.links.frame));
  if (missing.length) {
    try {
      const { linkFromUpdates } = require('../captain/monday');
      const u = await monday.mondayQuery(`query ($ids: [ID!]) { items(ids: $ids) { id
        updates(limit: 20) { body text_body created_at creator { name } replies { body text_body created_at creator { name } } } } }`,
      { ids: missing.map(t => t.id) }, { retries: 1, timeoutMs: 20000 });
      const byId = new Map(missing.map(t => [t.id, t]));
      for (const raw of u?.items || []) {
        const t = byId.get(String(raw.id));
        const hit = t && linkFromUpdates(raw.updates || [], t.board === 'video' ? 'video' : 'design');
        if (hit?.url) t.links[t.board === 'design' ? 'figma' : 'frame'] = hit.url;
      }
    } catch { /* covers stay on what the columns have */ }
  }
  return out;
}

/** The task's links as deck media refs → { refs: { id: ref }, item } for media.autoPick. */
function asDeckItem(task) {
  const refs = {};
  const ids = [];
  for (const role of ['frame', 'dropbox', 'figma']) {
    const u = task.links[role];
    const cu = u && canonicalUrl(u);
    if (!cu) continue;
    const id = crypto.createHash('sha1').update(`${linkKind(cu)}|${cu}`).digest('hex').slice(0, 16);
    refs[id] = { id, kind: linkKind(cu), url: cu, item_id: task.id };
    ids.push(id);
  }
  return { refs, item: { id: task.id, board: task.board, status: task.status, media_refs: ids } };
}

// ── Picking and serving ─────────────────────────────────────────────────────────────────────────────────────────────
const picks = new Map();   // itemId → { at, pick: { ref, key, kind, source } | null, task }

async function resolve(task) {
  const hit = picks.get(task.id);
  if (hit && Date.now() - hit.at < RESOLVE_TTL_MS) return hit.pick;
  const { refs, item } = asDeckItem(task);
  let pick = null;
  try {
    const p = await media.autoPick(item, refs);
    if (p) pick = { ref: refs[p.refId], key: p.key, kind: p.kind, source: p.source };
  } catch { pick = null; }
  picks.set(task.id, { at: Date.now(), pick, task });
  if (picks.size > 3000) picks.delete(picks.keys().next().value);
  return pick;
}

/** Many tasks → { [id]: { thumb, full, play, kind, source, wip } | null }. `mayAll` false: only tasks `meId` is on. */
async function urlsFor(ids, { brandId = 'particle', meId = null, mayAll = true } = {}) {
  const tasks = await readTasks(ids, { brandId });
  const out = {};
  await Promise.all(tasks.map(async (t) => {
    if (!mayAll && !(meId && (t.people.includes(String(meId)) || t.requested_by.includes(String(meId))))) return;
    const p = await resolve(t);
    out[t.id] = p ? {
      thumb: signedUrl(t.id, 'thumb'), full: signedUrl(t.id, 'full'), play: p.kind === 'video' ? signedUrl(t.id, 'play') : null,
      kind: p.kind, source: p.source, wip: ['in_progress', 'review', 'fixes', 'stuck', 'paused', 'queued'].includes(t.status.category),
    } : null;
  }));
  return out;
}

/** The bytes / redirect for a signed URL (the pick is re-read when the cache has forgotten it). */
async function serve(id, variant, { brandId = 'particle' } = {}) {
  let entry = picks.get(String(id));
  if (!entry || Date.now() - entry.at >= RESOLVE_TTL_MS) {
    const [task] = await readTasks([id], { brandId });
    if (!task) return null;
    await resolve(task);
    entry = picks.get(String(id));
  }
  const p = entry?.pick;
  if (!p) return null;
  if (variant === 'thumb') {
    const out = await media.thumbBytes(p.ref, p.key);
    return out ? { bytes: out.bytes, type: out.type || 'image/jpeg' } : null;
  }
  const target = await media.freshUrl(p.ref, p.key, variant === 'play' ? 'play' : 'full');
  return target ? { redirect: target } : null;
}

// ── Versions (editors, 29 Nov 2026): every cut in the task's Frame.io link, newest first ──────────────────────────
const FILE_RE = /^[A-Za-z0-9-]{6,64}$/;
const fileSig = (id, fileId, variant, e) => crypto.createHmac('sha256', secret()).update(`studio-file|${id}|${fileId}|${variant}|${e}`).digest('base64url').slice(0, 32);
function signedFileUrl(id, fileId, variant, now = Date.now()) {
  if (!ID_RE.test(String(id)) || !FILE_RE.test(String(fileId)) || !['thumb', 'play'].includes(variant)) return null;
  const e = Math.floor((now + TTL_MS) / 1000);
  return `/api/studio/v/${id}/${fileId}/${variant}?e=${e}&s=${fileSig(String(id), String(fileId), variant, e)}`;
}
function verifyFile(id, fileId, variant, e, s) {
  if (!ID_RE.test(String(id)) || !FILE_RE.test(String(fileId)) || !['thumb', 'play'].includes(variant) || !e || !s || Number(e) * 1000 < Date.now()) return false;
  const a = Buffer.from(String(s));
  const b = Buffer.from(fileSig(String(id), String(fileId), variant, e));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
/** → [{ name, version, modified, kind, thumb, play }] (≤ 12), [] when there's no Frame.io link or it can't be read. */
async function versions(task) {
  const u = task?.links?.frame;
  if (!u) return [];
  const frameio = require('../creative/providers/frameio');
  let entries = [];
  try { entries = (await frameio.listing(u, { allVersions: true })).entries || []; } catch { return []; }
  // Newest upload first; numbered from the oldest (v1 = the first upload), also when there are more than 12
  const cuts = entries.filter(e => e.kind === 'video' || e.kind === 'image');
  return cuts.slice(0, 12).map((e, i) => ({
    name: e.name, version: e.version || (cuts.length - i), modified: e.uploaded || e.modified || null, kind: e.kind,
    thumb: signedFileUrl(task.id, e.key, 'thumb'), play: e.kind === 'video' ? signedFileUrl(task.id, e.key, 'play') : null,
  }));
}
/** One version's picture / cut. */
async function serveFile(id, fileId, variant) {
  const ref = { kind: 'frameio', url: `frameio-file:${id}` };
  if (variant === 'thumb') {
    const out = await media.thumbBytes(ref, fileId);
    return out ? { bytes: out.bytes, type: out.type || 'image/jpeg' } : null;
  }
  const target = await media.freshUrl(ref, fileId, 'play');
  return target ? { redirect: target } : null;
}

/** The files in a task's Dropbox folder (the delivery checklist's auto-tick). → [{ name, ext, kind }] */
async function dropboxFiles(task) {
  const u = task?.links?.dropbox && canonicalUrl(task.links.dropbox);
  if (!u || linkKind(u) !== 'dropbox_folder') return [];
  const { entries } = await media.getListing({ kind: 'dropbox_folder', url: u });
  return entries || [];
}

module.exports = { signedUrl, verify, signedFileUrl, verifyFile, readTasks, asDeckItem, resolve, urlsFor, serve, versions, serveFile, dropboxFiles, _picks: picks };
