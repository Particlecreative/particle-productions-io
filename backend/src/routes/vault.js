/**
 * The recovery key (31 Dec 2026). Admins see whether things are locked; only a super admin sees the key, after a fresh code from
 * their authenticator app (five wrong ones lock it, like at sign-in). Who looked is written in the history; the key never is.
 */
const router = require('express').Router();
const { verifyJWT, requireAdmin, requireSuperAdmin } = require('../middleware/auth');
const db = require('../db');
const vault = require('../lib/vault');
const upkeep = require('../lib/vaultUpkeep');
const twofa = require('../lib/twofa');
const { logAction } = require('../lib/auditLog');

router.use(verifyJWT, requireAdmin);
const fail = (res, e, where) => {
  if (!e.status) console.error(`[vault] ${where}`, e.message);
  res.status(e.status === 401 ? 400 : e.status || 500).json({ error: e.status ? e.message : 'Server error', code: e.code });   // 401 would sign them out
};

router.get('/status', async (_req, res) => {
  try {
    const [s, saved, b] = await Promise.all([upkeep.status(), upkeep.savedInfo(), db.query("SELECT value FROM app_config WHERE key = 'db_backup_last'")]);
    const last = b.rows[0] ? JSON.parse(b.rows[0].value) : null;
    res.json({ ...s, saved: saved && { at: saved.at, by: saved.by }, backup: last && { at: last.at, bytes: last.bytes, locked: !!last.locked } });
  } catch (e) { fail(res, e, 'status'); }
});

router.post('/recovery-key', requireSuperAdmin, async (req, res) => {
  try {
    if (!vault.on() || vault.blocked()) return res.status(409).json({ error: 'The lock isn’t on yet' });
    if (twofa.mode() === 'off') return res.status(409).json({ error: 'Turn two-step login on first' });
    await twofa.verify({ ticket: twofa.signTicket(req.user.id, 'code'), code: req.body?.code });
    await logAction({ entity: 'vault', action: 'view', user_id: req.user.id, user_name: req.user.name, summary: 'Looked at the recovery key' });
    res.set('Cache-Control', 'no-store').json({ key: vault.recoveryKey() });
  } catch (e) { fail(res, e, 'recovery key'); }
});

router.post('/saved', requireSuperAdmin, async (req, res) => {
  try {
    const s = await upkeep.markSaved(req.body?.last, req.user.name);
    await logAction({ entity: 'vault', action: 'update', user_id: req.user.id, user_name: req.user.name, summary: 'Saved the recovery key; database backups are locked from now on' });
    res.json({ saved: { at: s.at, by: s.by } });
  } catch (e) { fail(res, e, 'saved'); }
});

module.exports = router;
