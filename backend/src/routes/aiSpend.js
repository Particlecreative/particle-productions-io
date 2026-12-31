/** Settings → AI spend (admins): what CP pays for AI, the monthly limit, and the team's Higgsfield credits. */
const router = require('express').Router();
const db = require('../db');
const { verifyJWT, requireAdmin } = require('../middleware/auth');
const report = require('../lib/ai/report');

router.use(verifyJWT, requireAdmin);

router.get('/', async (req, res) => {
  try { res.json(await report.spend(req.query.month)); } catch (e) { console.error('[ai-spend]', e.message); res.status(500).json({ error: 'Couldn’t read the AI costs. Try again' }); }
});

// { usd: 200 } sets it, { usd: null } takes it away
router.put('/limit', async (req, res) => {
  const { usd } = req.body || {};
  const value = usd === null ? null : Number(usd);
  if (usd === undefined || usd === '' || (value !== null && !(value >= 1 && value <= 100000))) return res.status(400).json({ error: 'Write the limit in dollars, from 1 to 100,000' });
  try {
    await report.setLimit(value === null ? null : Math.round(value * 100) / 100, req.user.name || req.user.email);
    res.json(await report.spend());
  } catch (e) { console.error('[ai-spend]', e.message); res.status(500).json({ error: 'The limit wasn’t saved. Try again' }); }
});

// the team's Higgsfield credits; who used how many: only for super admins
router.get('/team', async (req, res) => {
  try {
    const { people, ...t } = await report.team(req.query.month);
    if (!req.user.super_admin) return res.json(t);
    const { rows } = await db.query('SELECT lower(email) AS email, name FROM users WHERE lower(email) = ANY($1::text[])', [people.map(p => p.email)]);
    const names = new Map(rows.map(r => [r.email, r.name]));
    res.json({ ...t, people: people.map(p => ({ ...p, name: names.get(p.email) || p.email.split('@')[0] })) });
  } catch (e) {
    console.warn('[ai-spend] team:', e.message);
    res.status(502).json({ error: e.code === 'HF_NOT_CONNECTED' ? 'Higgsfield isn’t connected (Settings → Integrations)' : 'Higgsfield didn’t answer. Try again in a minute' });
  }
});

module.exports = router;
