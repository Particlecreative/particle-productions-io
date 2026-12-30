/**
 * One signed PDF per contract (30 Dec 2026). The signing page makes the PDF in the signer's browser and sends it here, and
 * the link used to accept a new one at any time, so a signed contract could be replaced later. Now:
 * - nothing is taken before everyone has signed;
 * - the first PDF stays. Opening the signed page again answers "already saved";
 * - only the plain stand-in the server makes when nobody's browser sent one may be replaced, once, and the old link is kept
 *   in the contract's history.
 */
const db = require('../db');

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

module.exports = { guard, decide, note };
