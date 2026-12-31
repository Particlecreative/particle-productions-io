/** Settings → Connection health (admins): what works, what doesn't, and "Check now". */
const router = require('express').Router();
const { verifyJWT, requireAdmin } = require('../middleware/auth');
const health = require('../lib/health');

router.use(verifyJWT, requireAdmin);
const fail = (res, e) => { console.error('[health]', e.message); res.status(500).json({ error: 'Couldn’t read the connections. Try again' }); };

router.get('/', async (_req, res) => { try { res.json(await health.overview()); } catch (e) { fail(res, e); } });

let last = 0;
router.post('/check', async (_req, res) => {
  try {
    if (Date.now() - last > 30 * 1000) { last = Date.now(); await health.run({ all: true }); }   // clicked twice: the first look is still fresh
    res.json(await health.overview());
  } catch (e) { fail(res, e); }
});

module.exports = router;
