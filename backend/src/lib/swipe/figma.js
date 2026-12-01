/**
 * SWIPE 🃏 — Figma access, split in two on purpose (spec §8):
 *   reader()  GET-only REST client for any registered file (the learner, the mini-map, snapshots). It cannot write.
 *   writer()  the only way to change a file. Built per run with the mode, it refuses every file key except the test
 *             file in Rehearsal, and except registered MEDIA files in On Air. (Figma's REST API can't create layers;
 *             the build itself goes through the Plugin API — see the build step. This guard sits in front of it.)
 * Token: SWIPE_FIGMA_TOKEN (the Swipe account) or, until that exists, the Captain's read token CAPTAIN_FIGMA_TOKEN.
 */
const API = 'https://api.figma.com';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const token = () => process.env.SWIPE_FIGMA_TOKEN || process.env.CAPTAIN_FIGMA_TOKEN || '';
const configured = () => !!token();
const account = () => (process.env.SWIPE_FIGMA_TOKEN ? 'swipe' : process.env.CAPTAIN_FIGMA_TOKEN ? 'captain' : null);

let lastCall = 0;
async function get(path, { tries = 4, timeoutMs = 90000 } = {}) {
  if (!configured()) throw Object.assign(new Error('Figma isn’t connected for Swipe (SWIPE_FIGMA_TOKEN on the server)'), { code: 'NOT_CONFIGURED', status: 503 });
  for (let attempt = 1; ; attempt++) {
    const wait = lastCall + 700 - Date.now();     // ~1.4 calls/s: Figma's file endpoints are the slow tier
    if (wait > 0) await sleep(wait);
    lastCall = Date.now();
    const res = await fetch(`${API}${path}`, { headers: { 'X-Figma-Token': token() }, signal: AbortSignal.timeout(timeoutMs) });
    if ((res.status === 429 || res.status >= 500) && attempt < tries) {
      const ra = Number(res.headers.get('retry-after'));
      await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra, 120) * 1000 : 6000 * attempt);
      continue;
    }
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = res.status === 403 ? 'the Swipe Figma account can’t open this file — ask a Figma admin to share it (view access)' : (data?.err || data?.message || 'request failed');
      throw Object.assign(new Error(`Figma ${res.status}: ${msg}`), { status: res.status });
    }
    return data;
  }
}

const box = (n) => {
  const b = n.absoluteBoundingBox || n.absoluteRenderBounds || {};
  return { x: Math.round(b.x ?? 0), y: Math.round(b.y ?? 0), w: Math.round(b.width ?? 0), h: Math.round(b.height ?? 0) };
};
/** A node, flattened to what the learner keeps. */
const slim = (n) => ({ id: n.id, type: n.type, name: n.name, ...box(n) });
const fillCache = new Map();

function reader() {
  return {
    /** File name, lastModified and its pages in order. */
    async pages(fileKey) {
      const f = await get(`/v1/files/${fileKey}?depth=1`);
      return { name: f.name, lastModified: f.lastModified, version: f.version, pages: (f.document?.children || []).map(p => ({ id: p.id, name: p.name })) };
    },
    /** Nodes with their children one level down (ids batched, 12 a call). Returns { id: { ...slim, children: [slim] } } */
    async nodes(fileKey, ids, { depth = 1 } = {}) {
      const out = {};
      for (let i = 0; i < ids.length; i += 12) {
        const part = ids.slice(i, i + 12);
        const r = await get(`/v1/files/${fileKey}/nodes?ids=${encodeURIComponent(part.join(','))}&depth=${depth}`);
        for (const [id, v] of Object.entries(r.nodes || {})) {
          const d = v?.document;
          if (!d) continue;
          out[id] = { ...slim(d), children: (d.children || []).map(slim) };
        }
      }
      return out;
    },
    /** Whole frames, every layer with its style (the house style reads the designers' text layers). { id: document } */
    async trees(fileKey, ids) {
      const out = {};
      for (let i = 0; i < ids.length; i += 6) {
        const part = ids.slice(i, i + 6);
        const r = await get(`/v1/files/${fileKey}/nodes?ids=${encodeURIComponent(part.join(','))}`);
        for (const [id, v] of Object.entries(r.nodes || {})) if (v?.document) out[id] = v.document;
      }
      return out;
    },
    /** PNG render URLs (expire in ~30 days — keep the URL, refetch when old). */
    async renders(fileKey, ids, { scale = 0.25 } = {}) {
      const out = {};
      for (let i = 0; i < ids.length; i += 40) {
        const part = ids.slice(i, i + 40);
        const r = await get(`/v1/images/${fileKey}?ids=${encodeURIComponent(part.join(','))}&format=png&scale=${scale}`);
        Object.assign(out, r.images || {});
      }
      return out;
    },
    /** imageRef → download URL for every image fill in a file (the copy of a hand-made ad needs its pictures). Cached 20 min. */
    async imageFills(fileKey) {
      const hit = fillCache.get(fileKey);
      if (hit && Date.now() - hit.at < 20 * 60000) return hit.map;
      const r = await get(`/v1/files/${fileKey}/images`);
      const map = r?.meta?.images || {};
      fillCache.set(fileKey, { at: Date.now(), map });
      return map;
    },
    /** Vector layers (icons, checkmarks, stars, logos) as SVG text. { id: '<svg…' } — failures are left out. */
    async svgs(fileKey, ids) {
      const out = {};
      for (let i = 0; i < ids.length; i += 40) {
        const part = ids.slice(i, i + 40);
        const r = await get(`/v1/images/${fileKey}?ids=${encodeURIComponent(part.join(','))}&format=svg&svg_include_id=false&svg_simplify_stroke=true`);
        for (const [id, url] of Object.entries(r.images || {})) {
          if (!url) continue;
          try {
            const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
            const text = res.ok ? await res.text() : '';
            if (text.startsWith('<svg') && text.length < 400000) out[id] = text;
          } catch { /* left out */ }
        }
      }
      return out;
    },
    async me() { return get('/v1/me'); },
  };
}

/**
 * The write guard. mode 'rehearsal' → only cfg.test_file_key (and registered dress-rehearsal duplicates);
 * 'on_air' → registered MEDIA files or the test file. Anything else throws before a byte is sent.
 */
function writer({ mode, cfg, files = [] }) {
  const allowed = new Set(mode === 'on_air'
    ? [cfg.test_file_key, ...files.map(f => f.file_key)]
    : [cfg.test_file_key, ...files.filter(f => f.rehearsal_target).map(f => f.file_key)]);
  return {
    mode,
    check(fileKey) {
      if (!allowed.has(fileKey)) throw Object.assign(new Error(`Swipe won’t write to ${fileKey} in ${mode === 'on_air' ? 'On Air' : 'Rehearsal'} — ${mode === 'on_air' ? 'it isn’t a registered MEDIA file' : 'Rehearsal writes only to the test file'}`), { code: 'WRITE_BLOCKED', status: 403 });
      return true;
    },
    allowed: [...allowed],
  };
}

async function status() {
  if (!configured()) return { connected: false, account: null, error: 'No Figma token for Swipe yet' };
  try {
    const me = await get('/v1/me', { tries: 1, timeoutMs: 15000 });
    return { connected: true, account: account(), handle: me?.handle || null };
  } catch (e) { return { connected: false, account: account(), error: e.message }; }
}

module.exports = { reader, writer, status, configured, account, slim };
