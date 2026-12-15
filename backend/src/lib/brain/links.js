/**
 * Links the Brain API hands out, so whoever Brain answers can open the file without signing in to CP.
 * Tomer, 15 Dec 2026: "the token should be live forever and always updated":
 *   · they never expire, and the same file always gets the same link (Brain can keep it)
 *   · they always open the file as it is now: brand-kit files stream from Dropbox at that moment (a file is known by its
 *     path, so a logo replaced in place shows the new one), product pictures are read from CP at that moment (a new
 *     cut-out or product sheet → same link, new picture)
 *   · each link is signed for the key that asked: revoking that key in Settings stops all of its links
 *   brand kit files   → /api/brain/b/:fileId/view|download|thumb?k=<key id>&s=<signature>
 *   product pictures  → /api/brain/f/cutout|sheet/:productKey?k=&s=
 * TV commercials and production links are the team's own Dropbox / Drive / Box / Frame.io links, given as they are.
 * CP pages (a production, a script) are given as CP links — they need a CP login.
 */
const crypto = require('crypto');

const PICTURES = new Set(['cutout', 'sheet']);
const KEY_RE = /^[a-z0-9]{2,40}$/;
const FILE_RE = /^[0-9a-f]{20}$/;

const appBase = () => (process.env.APP_URL || 'https://particlepdio.particleface.com').replace(/\/$/, '');
const secret = () => `${process.env.CREATIVE_MEDIA_SECRET || process.env.JWT_SECRET || 'dev'}:brain-links`;
const okKeyId = (k) => /^\d{1,9}$/.test(String(k ?? '')) && Number(k) > 0;
const okRef = (what, ref) => (what === 'brand' ? FILE_RE.test(String(ref)) : PICTURES.has(what) && KEY_RE.test(String(ref)));
const sig = (keyId, what, ref) => crypto.createHmac('sha256', secret()).update(`${Number(keyId)}|${what}|${ref}`).digest('base64url').slice(0, 32);

/** A product picture's link (kind: cutout | sheet, key: the Swipe product key) for this Brain key. */
function productImageUrl(kind, key, keyId) {
  if (!okKeyId(keyId) || !okRef(kind, key)) return null;
  return `${appBase()}/api/brain/f/${kind}/${key}?k=${Number(keyId)}&s=${sig(keyId, kind, key)}`;
}

/** Brand kit files for this Brain key → (fileId) → { view, download, thumb } (nulls without a key). */
function brandFileLinker(keyId) {
  return (id) => {
    if (!okKeyId(keyId) || !okRef('brand', id)) return { view: null, download: null, thumb: null };
    const base = `${appBase()}/api/brain/b/${id}`;
    const q = `k=${Number(keyId)}&s=${sig(keyId, 'brand', id)}`;
    return { view: `${base}/view?${q}`, download: `${base}/download?${q}`, thumb: `${base}/thumb?${q}` };
  };
}

/** A link's signature → the key id it was made for, or null. (Whether that key is still active is the caller's check.) */
function verifyLink(what, ref, keyId, s) {
  if (!okKeyId(keyId) || !okRef(what, ref) || typeof s !== 'string' || !s) return null;
  const a = Buffer.from(s);
  const b = Buffer.from(sig(keyId, what, ref));
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? Number(keyId) : null;
}

const cpUrl = (path) => `${appBase()}${path}`;

module.exports = { productImageUrl, brandFileLinker, verifyLink, cpUrl, appBase };
