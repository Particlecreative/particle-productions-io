/**
 * AFTERLIFE (afterlife.particle-creative.cloud) — Particle's creative-performance platform: every Meta ad tied to
 * its Monday file and maker. The team deck reads one week of it from AFTERLIFE's export API.
 * Env: AFTERLIFE_URL, AFTERLIFE_EXPORT_TOKEN, and AFTERLIFE_BASIC_AUTH ("user:password") while the site
 * still sits behind nginx basic auth. Not configured → no performance slides (they hide themselves).
 */
const W = require('./week');

const configured = () => !!(process.env.AFTERLIFE_URL && process.env.AFTERLIFE_EXPORT_TOKEN);

function headers() {
  const h = { 'X-Export-Token': process.env.AFTERLIFE_EXPORT_TOKEN, Accept: 'application/json' };
  if (process.env.AFTERLIFE_BASIC_AUTH) h.Authorization = `Basic ${Buffer.from(process.env.AFTERLIFE_BASIC_AUTH).toString('base64')}`;
  return h;
}

async function call(path, { timeoutMs = 45000 } = {}) {
  const r = await fetch(`${process.env.AFTERLIFE_URL.replace(/\/$/, '')}${path}`, { headers: headers(), signal: AbortSignal.timeout(timeoutMs) });
  if (!r.ok) throw new Error(`AFTERLIFE ${r.status}`);
  return r.json();
}

/** One review week (Sun → Sat) of Meta performance, credited to makers — null when AFTERLIFE isn't connected. */
async function weekPerformance({ weekStart }) {
  if (!configured()) return null;
  return call(`/api/export/team-week?from=${weekStart}&to=${W.addDays(weekStart, 6)}`);
}

/** A creative's thumbnail bytes by its AFTERLIFE media path (cached by the deck's media layer). */
async function thumbnail(path) {
  if (!configured()) throw new Error('AFTERLIFE is not connected');
  const r = await fetch(`${process.env.AFTERLIFE_URL.replace(/\/$/, '')}/api/export/thumb?path=${encodeURIComponent(path)}`, { headers: headers(), signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`AFTERLIFE thumbnail ${r.status}`);
  return { bytes: Buffer.from(await r.arrayBuffer()), mime: r.headers.get('content-type') || 'image/jpeg' };
}

/**
 * A creative's real file, freshly linked: AFTERLIFE's ad-video export hands back its Dropbox file (asset id) or, failing
 * that, Meta's video link (ad id — Meta often refuses). Same export the On Air viewer plays from. → url | null
 */
const AD_RE = /^\d{5,25}$/;
const ASSET_RE = /^[A-Za-z0-9_:.-]{1,96}$/;
async function fileUrl({ ad = '', asset = '' } = {}) {
  if (!configured()) return null;
  ad = AD_RE.test(String(ad || '')) ? String(ad) : '';
  asset = ASSET_RE.test(String(asset || '')) ? String(asset) : '';
  if (!ad && !asset) return null;
  const q = new URLSearchParams({ ...(ad ? { ad } : {}), ...(asset ? { asset } : {}) });
  const r = await fetch(`${process.env.AFTERLIFE_URL.replace(/\/$/, '')}/api/export/ad-video?${q}`, { headers: headers(), signal: AbortSignal.timeout(20000) });
  if (!r.ok) return null;
  return (await r.json().catch(() => null))?.url || null;
}

/** The ids AFTERLIFE gives for a creative → { ad, asset } (older exports: the Meta ad id is the tail of the key). */
function fileIds(c) {
  const ad = String(c?.adId || '').match(AD_RE)?.[0] || String(c?.key || '').match(/:(\d{5,25})$/)?.[1] || '';
  const asset = ASSET_RE.test(String(c?.assetId || '')) ? String(c.assetId) : '';
  return { ad, asset };
}

module.exports = { configured, weekPerformance, thumbnail, fileUrl, fileIds };
