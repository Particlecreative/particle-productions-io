/**
 * Links the Brain API hands out, so whoever Brain answers can open the file without signing in to CP:
 *   · brand kit files → the brand kit's own signed links (/api/studio/brand/f/:id/view|download?bt=…), valid LINK_TTL_MS
 *   · product pictures (the Swipe product sheet, the real-photo cut-out) → /api/brain/f/:kind/:key?e=…&s=… (signed here)
 * TV commercials and production links are the team's own Dropbox / Drive / Box / Frame.io links, given as they are.
 * CP pages (a production, a script) are given as CP links — they need a CP login.
 */
const crypto = require('crypto');

const LINK_TTL_MS = 7 * 24 * 3600e3;
const KINDS = new Set(['cutout', 'sheet']);
const KEY_RE = /^[a-z0-9]{2,40}$/;

const appBase = () => (process.env.APP_URL || 'https://particlepdio.particleface.com').replace(/\/$/, '');
const secret = () => `${process.env.CREATIVE_MEDIA_SECRET || process.env.JWT_SECRET || 'dev'}:brain-files`;
const sig = (kind, key, e) => crypto.createHmac('sha256', secret()).update(`${kind}|${key}|${e}`).digest('base64url').slice(0, 32);

/** A product picture's link (kind: cutout | sheet, key: the Swipe product key). */
function productImageUrl(kind, key, now = Date.now()) {
  if (!KINDS.has(kind) || !KEY_RE.test(String(key))) return null;
  const e = Math.floor((now + LINK_TTL_MS) / 1000);
  return `${appBase()}/api/brain/f/${kind}/${key}?e=${e}&s=${sig(kind, String(key), e)}`;
}
function verifyProductImage(kind, key, e, s) {
  if (!KINDS.has(kind) || !KEY_RE.test(String(key)) || !/^\d{9,11}$/.test(String(e || '')) || !s || Number(e) * 1000 < Date.now()) return false;
  const a = Buffer.from(String(s));
  const b = Buffer.from(sig(kind, String(key), e));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** One token per answer for brand kit files → (fileId) → { view, download, thumb }. */
function brandFileLinker(brandId, now = Date.now()) {
  const { brandToken } = require('../studio/brandAssets');
  const { token, expires_at } = brandToken(brandId, now, LINK_TTL_MS);
  const base = `${appBase()}/api/studio/brand/f`;
  const q = `bt=${encodeURIComponent(token)}`;
  const link = (id) => ({ view: `${base}/${id}/view?${q}`, download: `${base}/${id}/download?${q}`, thumb: `${base}/${id}/thumb?${q}` });
  link.expires_at = expires_at;
  return link;
}

const cpUrl = (path) => `${appBase()}${path}`;

module.exports = { productImageUrl, verifyProductImage, brandFileLinker, cpUrl, appBase, LINK_TTL_MS };
