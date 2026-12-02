/**
 * /api/scripts-create — the new "start a script" box (2 Dec 2026). One box: describe it, paste it, or drop a file.
 *   POST /analyze           { fileBase64, fileName, mimeType } | { url } | { text } → 202 { job_id }   (import → preview)
 *   POST /monday            { link } → the ticket's brief (read-only)
 *   POST /options           { brief, product, length, angle, cta, brand_id, source } → 202 { job_id }   (2–3 options)
 *   POST /version           { script_id, direction } → 202 { job_id }   (a new version of a winning script)
 *   GET  /jobs/:id          → { status: working|done|failed, stage, result, error }
 *   POST /:scriptId/source  { source_file: { name, url, mime } } → keeps the original file on the script
 * Creating the script itself stays POST /api/scripts.
 */
const router = require('express').Router();
const db = require('../db');
const { verifyJWT } = require('../middleware/auth');
const jobs = require('../lib/scriptCreate/jobs');
const { analyze } = require('../lib/scriptCreate/analyze');
const writer = require('../lib/scriptCreate/writer');
const mondayBrief = require('../lib/scriptCreate/mondayBrief');

router.use(verifyJWT);

const who = (req) => req.user?.id ?? req.user?.email ?? 'anon';

// At most 20 AI jobs per person per 10 minutes — reading and writing scripts calls Claude
const recent = new Map();
function rateOk(req) {
  const key = String(who(req));
  const now = Date.now();
  const ts = (recent.get(key) || []).filter((t) => now - t < 10 * 60 * 1000);
  if (ts.length >= 20) { recent.set(key, ts); return false; }
  ts.push(now);
  recent.set(key, ts);
  return true;
}
const tooMany = (res) => res.status(429).json({ error: 'That’s a lot of scripts in a few minutes — wait a little and try again.' });
const fail = (res, err, label) => {
  if (err?.expose) return res.status(err.status || 400).json({ error: err.message, code: err.code });
  console.error(`[scripts-create] ${label}:`, err);
  return res.status(500).json({ error: err?.message || 'Something went wrong' });
};

router.post('/analyze', (req, res) => {
  const { fileBase64, fileName, mimeType, url, text } = req.body || {};
  if (!fileBase64 && !url && !(typeof text === 'string' && text.trim())) return res.status(400).json({ error: 'Drop a file, paste a link, or paste the script' });
  if (!rateOk(req)) return tooMany(res);
  const job = jobs.start(who(req), 'analyze', (j) => analyze({ fileBase64, fileName, mimeType, url, text }, { setStage: (s) => { j.stage = s; } }));
  res.status(202).json({ job_id: job.id });
});

router.post('/monday', async (req, res) => {
  try {
    const id = mondayBrief.itemIdFrom(req.body?.link);
    if (!id) return res.status(400).json({ error: 'Paste a Monday ticket link (…/boards/…/pulses/…)' });
    res.json(await mondayBrief.readBrief(id));
  } catch (err) { fail(res, err, 'monday brief'); }
});

router.post('/options', (req, res) => {
  const { brief, product, length, angle, cta, brand_id, source, count } = req.body || {};
  if (!String(brief || '').trim()) return res.status(400).json({ error: 'Write a line or two about the spot first' });
  if (!rateOk(req)) return tooMany(res);
  const job = jobs.start(who(req), 'options', (j) => {
    j.stage = 'Writing three different takes…';
    return writer.writeOptions({ brief, product, length, angle, cta, source, count, brand: brand_id || req.user?.brand_id });
  });
  res.status(202).json({ job_id: job.id });
});

router.post('/version', async (req, res) => {
  try {
    const { script_id, direction } = req.body || {};
    if (!script_id) return res.status(400).json({ error: 'Pick the script to start from' });
    if (!String(direction || '').trim()) return res.status(400).json({ error: 'Say what the new version should do differently' });
    const brand = req.user?.brand_id || null;
    const { rows } = await db.query('SELECT id, title, scenes FROM scripts WHERE id = $1 AND ($2::text IS NULL OR brand_id = $2)', [script_id, brand]);
    if (!rows[0]) return res.status(404).json({ error: 'Script not found' });
    if (!rateOk(req)) return tooMany(res);
    const script = { title: rows[0].title, scenes: Array.isArray(rows[0].scenes) ? rows[0].scenes : [] };
    const job = jobs.start(who(req), 'version', (j) => {
      j.stage = `Writing a new version of “${script.title || 'the script'}”…`;
      return writer.writeVersion({ script, direction });
    });
    res.status(202).json({ job_id: job.id });
  } catch (err) { fail(res, err, 'version'); }
});

router.get('/jobs/:id', (req, res) => {
  const job = jobs.get(req.params.id, who(req));
  if (!job) return res.status(404).json({ error: 'This was interrupted (the server restarted) — try again', code: 'JOB_LOST' });
  res.json(jobs.view(job));
});

// The original file, kept on the script (JSONB, added on first use)
let columnReady = null;
const ensureColumn = () => (columnReady ||= db.query('ALTER TABLE scripts ADD COLUMN IF NOT EXISTS source_file JSONB').catch((e) => { columnReady = null; throw e; }));

/** { name, url, mime } with an https Google link, else null (pure). */
function cleanSourceFile(sf) {
  if (!sf || typeof sf !== 'object') return null;
  const url = String(sf.url || '').trim();
  if (!/^https:\/\/(drive|docs)\.google\.com\//.test(url) || url.length > 1000) return null;
  return { name: String(sf.name || 'Original file').slice(0, 300), url, mime: String(sf.mime || '').slice(0, 120) };
}

router.post('/:scriptId/source', async (req, res) => {
  try {
    const sf = cleanSourceFile(req.body?.source_file);
    if (!sf) return res.status(400).json({ error: 'Not a file CP saved' });
    await ensureColumn();
    const brand = req.user?.brand_id || null;
    const { rowCount } = await db.query('UPDATE scripts SET source_file = $1 WHERE id = $2 AND ($3::text IS NULL OR brand_id = $3)', [JSON.stringify(sf), req.params.scriptId, brand]);
    if (!rowCount) return res.status(404).json({ error: 'Script not found' });
    res.json({ ok: true, source_file: sf });
  } catch (err) { fail(res, err, 'source file'); }
});

router.cleanSourceFile = cleanSourceFile;
module.exports = router;
