/**
 * One signed PDF per contract (30 Dec 2026). The signing page makes the PDF in the signer's browser and sends it here, and
 * the link used to accept a new one at any time, so a signed contract could be replaced later. Now:
 * - nothing is taken before everyone has signed;
 * - the first PDF stays. Opening the signed page again answers "already saved";
 * - only the plain stand-in the server makes when nobody's browser sent one may be replaced, once, and the old link is kept
 *   in the contract's history.
 */
const db = require('../db');
const { fileIdOf, COMPANY_DOMAIN } = require('./driveShare');

const saving = new Set();
const eventsOf = (e) => { if (Array.isArray(e)) return e; try { const p = JSON.parse(e); return Array.isArray(p) ? p : []; } catch { return []; } };

/** → 'take' | 'keep' | 'early' */
function decide({ driveUrl, events, signatures }) {
  if (!signatures.length || signatures.some((s) => !s.signed_at)) return 'early';
  if (!driveUrl) return 'take';
  const ev = eventsOf(events);
  const last = (t) => ev.map((x) => x?.type).lastIndexOf(t);
  return last('pdf_standin') > last('pdf_saved') ? 'take' : 'keep';
}

const note = (id, event) => db.query(
  `UPDATE contracts SET events = (CASE WHEN jsonb_typeof(events) = 'array' THEN events ELSE '[]'::jsonb END) || $2::jsonb WHERE id = $1`,
  [id, JSON.stringify([{ ...event, at: new Date().toISOString() }])]);

async function guard(req, res, next) {
  const { id } = req.params;
  const token = typeof req.body?.token === 'string' ? req.body.token : '';
  try {
    if (!/^[0-9a-f-]{36}$/i.test(id) || !token) return res.status(404).json({ error: 'Invalid or expired signing link' });
    const { rows: [c] } = await db.query('SELECT drive_url, events FROM contracts WHERE id = $1', [id]);
    const { rows: signatures } = await db.query('SELECT signer_role, signer_name, token, signed_at FROM contract_signatures WHERE contract_id = $1', [id]);
    const me = signatures.find((s) => s.token && s.token === token);
    if (!c || !me) return res.status(404).json({ error: 'Invalid or expired signing link' });
    const verdict = decide({ driveUrl: c.drive_url, events: c.events, signatures });
    if (verdict === 'early') return res.status(409).json({ error: 'The signed PDF is saved once everyone has signed', code: 'not_signed_yet' });
    if (verdict === 'keep') return res.json({ ok: true, already: true });
    if (saving.has(id)) return res.status(409).json({ error: 'This PDF is being saved right now', code: 'saving' });
    saving.add(id);
    let done = false;
    const finish = async () => {
      if (done) return; done = true;
      try {
        if (res.statusCode < 400) {
          const { rows: [now] } = await db.query('SELECT drive_url FROM contracts WHERE id = $1', [id]);
          if (now?.drive_url && now.drive_url !== c.drive_url) await note(id, { type: 'pdf_saved', role: me.signer_role, name: me.signer_name, ...(c.drive_url ? { previous: c.drive_url } : {}) });
        }
      } catch (e) { console.error('[signed-pdf]', e.message); } finally { saving.delete(id); }
    };
    res.on('finish', finish); res.on('close', finish);
    next();
  } catch (err) {
    console.error('[signed-pdf]', err.message);
    res.status(500).json({ error: 'Server error' });
  }
}

const UUID = /^[0-9a-f-]{36}$/i;
const page = (res, status, text) => res.status(status).type('html').send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Signed contract</title><p style="font:16px/1.5 system-ui;max-width:32em;margin:15vh auto;padding:0 20px">${text}</p>`);

/**
 * GET /api/contracts/sign/:contractId/:token/pdf — the signed PDF for someone who signed it (31 Dec 2026). Signed contracts
 * are open to the company only, and most signers are outside it, so CP hands them their file: the same personal link that
 * let them sign, this contract's PDF and nothing else, and only once everyone has signed.
 */
async function download(req, res) {
  const { contractId, token } = req.params;
  try {
    if (!UUID.test(contractId) || !token) return page(res, 404, 'This link isn’t valid.');
    const { rows: [c] } = await db.query('SELECT drive_url FROM contracts WHERE id = $1', [contractId]);
    const { rows: signatures } = await db.query('SELECT token, signed_at FROM contract_signatures WHERE contract_id = $1', [contractId]);
    if (!c || !signatures.some((s) => s.token && s.token === token)) return page(res, 404, 'This link isn’t valid.');
    const fileId = fileIdOf(c.drive_url);
    if (signatures.some((s) => !s.signed_at) || !fileId) return page(res, 409, 'The signed contract isn’t ready yet. Try again once everyone has signed.');
    const drive = await require('../routes/drive').driveClient();
    if (!drive) return page(res, 424, 'The file can’t be opened right now. Please try again later.');
    const meta = await drive.files.get({ fileId, fields: 'name, mimeType', supportsAllDrives: true });
    const file = await drive.files.get({ fileId, alt: 'media', supportsAllDrives: true }, { responseType: 'stream' });
    const name = String(meta.data.name || 'contract.pdf').replace(/[\r\n"\\]/g, ' ');
    res.setHeader('Content-Type', meta.data.mimeType || 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${name.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    file.data.on('error', (e) => { console.error('[signed-pdf] download', e.message); res.destroy(e); }).pipe(res);
  } catch (err) {
    console.error('[signed-pdf] download', err.message);
    if (!res.headersSent) page(res, 424, 'The file can’t be opened right now. Please try again later.');
  }
}

const inCompany = (email) => String(email || '').toLowerCase().endsWith(`@${COMPANY_DOMAIN}`);

/**
 * A mail with a contract's Drive link, on its way to an outside signer → the same mail with their own download link.
 * Mails to the company, to several people, or about anything else pass through unchanged; a failure never stops the mail.
 */
async function forSigner(html, to) {
  try {
    const people = (Array.isArray(to) ? to : String(to || '').split(',')).map((x) => (String(x).match(/[^\s<>,]+@[^\s<>,]+/) || [''])[0].toLowerCase()).filter(Boolean);
    const ids = [...new Set([...String(html || '').matchAll(/https:\/\/drive\.google\.com\/file\/d\/([\w-]{10,})/g)].map((m) => m[1]))];
    if (people.length !== 1 || inCompany(people[0]) || !ids.length) return html;
    const { rows } = await db.query(`SELECT c.id, c.drive_url, s.token FROM contract_signatures s JOIN contracts c ON c.id = s.contract_id
      WHERE LOWER(s.signer_email) = $1 AND s.token IS NOT NULL AND c.drive_url IS NOT NULL`, [people[0]]);
    const base = (process.env.APP_URL || 'https://particlepdio.particleface.com').replace(/\/$/, '');
    let out = String(html);
    for (const id of ids) {
      const row = rows.find((r) => fileIdOf(r.drive_url) === id);
      if (row) out = out.replace(new RegExp(`https://drive\\.google\\.com/file/d/${id}[^"'\\s<>]*`, 'g'), `${base}/api/contracts/sign/${row.id}/${encodeURIComponent(row.token)}/pdf`);
    }
    return out === html ? html : out.replace(/ in Google Drive/g, '');
  } catch (e) { console.error('[signed-pdf] e-mail link', e.message); return html; }
}

module.exports = { guard, decide, note, download, forSigner };
