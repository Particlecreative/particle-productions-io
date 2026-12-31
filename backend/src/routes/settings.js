const router = require('express').Router();
const db     = require('../db');
const { verifyJWT, requireAdmin } = require('../middleware/auth');

router.use(verifyJWT);

// Monday board settings. Before /:brand_id on purpose: it used to come after, so "monday-config" was read as a brand and the
// saved boards never loaded (fixed 30 Dec 2026). Only these four fields are kept — older saves carried a brand row's fields too.
const MONDAY_FIELDS = ['video_board_id', 'design_board_id', 'video_dept_col', 'design_dept_col'];
const mondayFields = (o) => (o && typeof o === 'object' ? Object.fromEntries(MONDAY_FIELDS.filter(k => typeof o[k] === 'string' && o[k].trim()).map(k => [k, o[k].trim()])) : null);
// GET /api/settings/monday-config  (Admin only)
router.get('/monday-config', requireAdmin, async (req, res) => {
  const brand_id = req.user.brand_id || 'particle';
  try {
    const { rows } = await db.query(
      'SELECT monday_config FROM settings WHERE brand_id = $1',
      [brand_id]
    );
    res.json(mondayFields(rows[0]?.monday_config));
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/settings/monday-config  (Admin)
// Migration note: requires `monday_config JSONB` column on settings table:
//   ALTER TABLE settings ADD COLUMN IF NOT EXISTS monday_config JSONB;
router.post('/monday-config', requireAdmin, async (req, res) => {
  const brand_id = req.user.brand_id || 'particle';
  const monday_config = mondayFields(req.body);
  if (!monday_config || !Object.keys(monday_config).length) return res.status(400).json({ error: 'Nothing to save' });
  try {
    const { rows } = await db.query(
      `INSERT INTO settings (brand_id, monday_config)
       VALUES ($1, $2)
       ON CONFLICT (brand_id) DO UPDATE SET
         monday_config = EXCLUDED.monday_config,
         updated_at    = NOW()
       RETURNING monday_config`,
      [brand_id, JSON.stringify(monday_config)]
    );
    res.json(rows[0].monday_config);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/settings/:brand_id
// Non-admins get the brand look only — the row also holds Google / Dropbox / Frame.io / Higgsfield tokens and the
// integration configs, which used to go to any signed-in user (fixed 17 Nov 2026, before the Growth team joined)
// An admin's browser doesn't need the connections either: no screen reads them (31 Dec 2026)
const withoutKeys = (row) => row && Object.fromEntries(Object.entries(row).filter(([k]) => !/_tokens$/.test(k)));
const PUBLIC_SETTINGS = 'brand_id, logo_url, colors, fonts, updated_at';
router.get('/:brand_id', async (req, res) => {
  try {
    const admin = req.user?.role === 'Admin' || req.user?.super_admin;
    const { rows } = await db.query(`SELECT ${admin ? '*' : PUBLIC_SETTINGS} FROM settings WHERE brand_id = $1`, [req.params.brand_id]);
    res.json(withoutKeys(rows[0]) ?? { brand_id: req.params.brand_id, logo_url: null, colors: {}, fonts: {} });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// PATCH /api/settings/:brand_id
router.patch('/:brand_id', requireAdmin, async (req, res) => {
  const { logo_url, colors, fonts } = req.body;
  try {
    const { rows } = await db.query(
      `INSERT INTO settings (brand_id, logo_url, colors, fonts)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (brand_id) DO UPDATE SET
         logo_url   = COALESCE(EXCLUDED.logo_url, settings.logo_url),
         colors     = COALESCE(EXCLUDED.colors, settings.colors),
         fonts      = COALESCE(EXCLUDED.fonts, settings.fonts),
         updated_at = NOW()
       RETURNING *`,
      [req.params.brand_id, logo_url ?? null, JSON.stringify(colors ?? {}), JSON.stringify(fonts ?? {})]
    );
    res.json(withoutKeys(rows[0]));
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/settings/view-order/:view_key
router.get('/view-order/:view_key', async (req, res) => {
  try {
    // Personal first, then global
    const personal = await db.query(
      'SELECT "order" FROM view_orders WHERE view_key = $1 AND user_id = $2',
      [req.params.view_key, req.user.id]
    );
    if (personal.rows[0]) return res.json(personal.rows[0].order);

    const global = await db.query(
      'SELECT "order" FROM view_orders WHERE view_key = $1 AND for_all = true ORDER BY user_id LIMIT 1',
      [req.params.view_key]
    );
    res.json(global.rows[0]?.order ?? null);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// PUT /api/settings/view-order/:view_key
router.put('/view-order/:view_key', async (req, res) => {
  const { order, for_all } = req.body;
  try {
    await db.query(
      `INSERT INTO view_orders (view_key, user_id, "order", for_all)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (view_key, user_id) DO UPDATE SET "order" = EXCLUDED."order", for_all = EXCLUDED.for_all`,
      // only an admin sets the default everyone else starts from (25 Nov 2026 — anyone could before)
      [req.params.view_key, req.user.id, JSON.stringify(order), !!for_all && (req.user?.role === 'Admin' || !!req.user?.super_admin)]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
