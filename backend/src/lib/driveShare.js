/**
 * Who may open what CP puts in Google Drive (31 Dec 2026). Everything used to be "anyone with the link" — contracts with ID
 * numbers and bank details, invoices, payment proofs. Now a new file opens for the company's Google accounts only; the
 * folders outside people really see stay open: the logo, the pictures in shared scripts, cast photos, weekly report pictures.
 * An outside signer gets their contract from CP itself (lib/signedPdf.js → download).
 */
const COMPANY_DOMAIN = process.env.COMPANY_DOMAIN || 'particleformen.com';
const OPEN_FOLDERS = new Set(['brand assets', 'scripts', 'script', 'cast photos', 'cast-photos', 'weekly reports', 'weekly-reports']);

/** 'open' | 'company' — by the first folder of the path. A file with no folder, or a folder we don't know, is private. */
function audience(folderPath) {
  const top = String(folderPath || '').split('/')[0].trim().toLowerCase();
  return OPEN_FOLDERS.has(top) ? 'open' : 'company';
}
const permission = (who) => (who === 'open' ? { role: 'reader', type: 'anyone' } : { role: 'reader', type: 'domain', domain: COMPANY_DOMAIN, allowFileDiscovery: false });

/** Share a file CP just uploaded. A refused company share leaves the file closed (the shared drive's members still open it) — never open to everyone. */
async function share(drive, fileId, folderPath) {
  const who = audience(folderPath);
  try {
    await drive.permissions.create({ fileId, resource: permission(who), supportsAllDrives: true, ...(who === 'company' ? { sendNotificationEmail: false } : {}) });
  } catch (e) {
    if (who === 'open') throw e;
    console.error('[drive] company sharing refused for', fileId, e.message);
  }
  return who;
}

/** The file id in a Drive link (…/file/d/ID/…, ?id=ID), or null. */
function fileIdOf(url) {
  const m = String(url || '').match(/^https:\/\/(?:drive|docs)\.google\.com\/(?:[^?#]*\/d\/([\w-]{10,})|[^#]*[?&]id=([\w-]{10,}))/);
  return m ? m[1] || m[2] : null;
}

/**
 * Close CP's main Drive folder (31 Dec 2026). It was shared as "anyone with the link can manage", and every folder inside
 * inherited that. The order matters (learned live, 31 Dec): while a folder still inherits a wider "anyone", Drive answers OK to
 * its own "anyone can view" and keeps nothing, so it closes with the main folder. So:
 *   1. the company may view the main folder   2. the main folder's "anyone" is removed
 *   3. right after, the open folders (logo, script pictures…) get their own "anyone can view".
 * apply: false only says what it would do. Returns { steps, undo } — undo = the permission that was removed, to put back.
 */
async function closeRoot(drive, rootId, { apply = false } = {}) {
  const opts = { supportsAllDrives: true };
  const list = async (fileId) => (await drive.permissions.list({ fileId, pageSize: 100, fields: 'permissions(id,type,role,domain,permissionDetails)', ...opts })).data.permissions || [];
  const steps = [];
  const root = await list(rootId);
  const open = root.filter((p) => p.type === 'anyone');
  const undo = open.map((p) => ({ fileId: rootId, resource: { type: 'anyone', role: p.role } }));
  const grant = async (fileId, who, name) => {
    steps.push(`${name}: ${who === 'open' ? 'anyone with the link can view' : `${COMPANY_DOMAIN} can view`}`);
    if (apply) await drive.permissions.create({ fileId, resource: permission(who), ...(who === 'company' ? { sendNotificationEmail: false } : {}), ...opts });
  };
  if (!root.some((p) => p.type === 'domain' && p.domain === COMPANY_DOMAIN)) await grant(rootId, 'company', 'Main folder');
  const kids = (await drive.files.list({ q: `'${rootId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`, pageSize: 200, fields: 'files(id,name)', includeItemsFromAllDrives: true, ...opts })).data.files || [];
  for (const p of open) {
    steps.push(`Main folder: remove “anyone with the link” (${p.role})`);
    if (apply) await drive.permissions.delete({ fileId: rootId, permissionId: p.id, ...opts });
  }
  if (open.length) for (const f of kids.filter((k) => audience(k.name) === 'open')) await grant(f.id, 'open', f.name);
  return { steps, undo, applied: apply };
}

module.exports = { closeRoot, share, audience, permission, fileIdOf, COMPANY_DOMAIN, OPEN_FOLDERS };
