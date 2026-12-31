/**
 * /api/script-share — share links with roles, expiry, passwords and views; "seen by"; client approval
 * (Tomer, 2 Dec 2026). The logic lives in lib/scriptShare.js; the share page's reading endpoints stay under
 * /api/scripts/share/:token (routes/scripts.js), which run the same token check.
 *
 * Public (the share link is the permission):
 *   POST /t/:token/unlock     { password }                    → { key, expires_at }   (rate limited)
 *   POST /t/:token/open       { name, visit }                 → logs an open ("seen by", no IPs)
 *   POST /t/:token/decision   { decision: approve|changes, name, note } → { status, approval }
 *   POST /t/:token/suggest    { scene_id, cell, text, note, name }      → { comment }
 * Signed in (the script's brand):
 *   GET    /manage/:scriptId/links         → links with seen-by
 *   POST   /manage/:scriptId/links         { role, label, expires, password, views } → { link }
 *   PATCH  /manage/links/:linkId           { role?, label?, expires?, password? | remove_password, views? }
 *   DELETE /manage/links/:linkId           → revoke (the link stops working)
 *   DELETE /manage/:scriptId/links/legacy  → turn the original single link off
 *   GET    /manage/:scriptId/approvals     → approval history
 */
const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const { verifyJWT } = require('../middleware/auth');
const S = require('../lib/scriptShare');

const unlockLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 12, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many tries — wait a few minutes and try again', code: 'rate_limited' },
});
const writeLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests' } });

const wrap = (fn) => async (req, res) => {
  try { await fn(req, res); } catch (err) {
    console.error(`[script-share] ${req.method} ${req.path}:`, err.message);
    res.status(500).json({ error: 'Server error' });
  }
};

// ── public ───────────────────────────────────────────────────────────────────

router.post('/t/:token/unlock', unlockLimiter, wrap(async (req, res) => {
  const r = await S.resolveShare(req.params.token, { key: S.keyFrom(req) });
  if (r.ok) return res.json({ key: null, open: true });            // no password on this link (or already unlocked)
  if (r.code !== 'password_required') return S.sendFail(res, r);
  const { rows: [link] } = await require('../db').query('SELECT * FROM script_share_links WHERE id = $1', [r.link_id]);
  if (!link || !(await S.verifyPassword(req.body?.password, link.password_hash))) {
    return res.status(401).json({ error: 'That password isn’t right', code: 'wrong_password' });
  }
  res.json(S.makeKey(link));
}));

router.post('/t/:token/open', writeLimiter, wrap(async (req, res) => {
  const r = await S.resolveShare(req.params.token, { key: S.keyFrom(req) });
  if (!r.ok) return S.sendFail(res, r);
  res.json(await S.logOpen(r, { name: req.body?.name, visit: req.body?.visit }));
}));

router.post('/t/:token/decision', require('../lib/archived').closedPart('script-approvals', 'Approving on this link is off for now. Please leave a comment and the team will see it.'), writeLimiter, wrap(async (req, res) => {
  const r = await S.resolveShare(req.params.token, { key: S.keyFrom(req) });
  if (!r.ok) return S.sendFail(res, r);
  const out = await S.applyDecision(r, { decision: req.body?.decision, name: req.body?.name, note: req.body?.note });
  if (!out.ok) return res.status(out.status || 400).json({ error: out.error });
  res.json(out);
}));

router.post('/t/:token/suggest', writeLimiter, wrap(async (req, res) => {
  const r = await S.resolveShare(req.params.token, { key: S.keyFrom(req) });
  if (!r.ok) return S.sendFail(res, r);
  const b = req.body || {};
  const out = await S.addSuggestion(r, { scene_id: b.scene_id, cell: b.cell, text: b.text, note: b.note, name: b.name });
  if (!out.ok) return res.status(out.status || 400).json({ error: out.error });
  res.json(out);
}));

// ── signed in ────────────────────────────────────────────────────────────────

const manage = require('express').Router();
manage.use(verifyJWT);

manage.get('/:scriptId/links', wrap(async (req, res) => {
  const s = await S.scriptFor(req.params.scriptId, req.user);
  if (!s) return res.status(404).json({ error: 'Not found' });
  res.json({ links: await S.listLinks(s), status: s.status });
}));

manage.post('/:scriptId/links', wrap(async (req, res) => {
  const s = await S.scriptFor(req.params.scriptId, req.user);
  if (!s) return res.status(404).json({ error: 'Not found' });
  const out = await S.createLink(s, req.body || {}, req.user);
  if (out.error) return res.status(400).json({ error: out.error });
  res.json(out);
}));

manage.delete('/:scriptId/links/legacy', wrap(async (req, res) => {
  const s = await S.scriptFor(req.params.scriptId, req.user);
  if (!s) return res.status(404).json({ error: 'Not found' });
  await require('../db').query("UPDATE scripts SET share_token = NULL, share_mode = 'none' WHERE id = $1", [s.id]);
  res.json({ ok: true });
}));

manage.patch('/links/:linkId', wrap(async (req, res) => {
  const l = await S.linkFor(req.params.linkId, req.user);
  if (!l) return res.status(404).json({ error: 'Not found' });
  if (l.revoked_at) return res.status(409).json({ error: 'This link was turned off — make a new one' });
  const out = await S.updateLink(l, req.body || {});
  if (out.error) return res.status(400).json({ error: out.error });
  res.json(out);
}));

manage.delete('/links/:linkId', wrap(async (req, res) => {
  const l = await S.linkFor(req.params.linkId, req.user);
  if (!l) return res.status(404).json({ error: 'Not found' });
  res.json(await S.revokeLink(l));
}));

manage.get('/:scriptId/approvals', wrap(async (req, res) => {
  const s = await S.scriptFor(req.params.scriptId, req.user);
  if (!s) return res.status(404).json({ error: 'Not found' });
  res.json({ approvals: await S.listApprovals(s.id), status: s.status });
}));

router.use('/manage', manage);

module.exports = router;
