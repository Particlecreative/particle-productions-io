const router  = require('express').Router();
const bcrypt  = require('bcrypt');
const db      = require('../db');
const { verifyJWT, requireAdmin } = require('../middleware/auth');
const guard   = require('../lib/userGuard');   // super admins: only a super admin changes or makes one (30 Dec 2026)

const live = require('../lib/liveUser');
const { roleRefused } = require('../lib/archived');   // roles nobody has aren't given to anyone new (31 Dec 2026)

router.use(verifyJWT);

// GET /api/users
router.get('/', async (req, res) => {
  try {
    const includeDeleted = req.query.include_deleted === 'true';
    const { rows } = await db.query(
      includeDeleted
        ? "SELECT id, email, name, role, brand_id, active, avatar_url, super_admin, must_change_password, created_at, deleted_at, to_jsonb(users)->'studio_brands' AS studio_brands, to_jsonb(users)->'hr_off' AS hr_off FROM users ORDER BY name"
        : "SELECT id, email, name, role, brand_id, active, avatar_url, super_admin, must_change_password, created_at, to_jsonb(users)->'studio_brands' AS studio_brands, to_jsonb(users)->'hr_off' AS hr_off FROM users WHERE deleted_at IS NULL ORDER BY name"
    );

    // Attach brand access to each user
    const access = await db.query('SELECT user_id, brand_ids FROM user_brand_access');
    const accessMap = Object.fromEntries(access.rows.map(r => [r.user_id, r.brand_ids]));

    res.json(rows.map(u => ({ ...u, brand_ids: accessMap[u.id] ?? ['particle'], studio_brands: Array.isArray(u.studio_brands) ? u.studio_brands : [], hr_off: u.hr_off === true })));
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── Invites (Admin, 29 Nov 2026): personal join links — people choose their own password (lib/invites.js) ──
const appBase = (req) => (process.env.APP_URL || `https://${req.get('host')}`).replace(/\/$/, '');
const inviteErr = (res, err) => { const status = err.status && err.status < 500 ? err.status : 500; if (status === 500) console.error('[invites]', err); res.status(status).json({ error: status === 500 ? 'Server error' : err.message }); };
router.get('/invites', requireAdmin, async (req, res) => {
  try { res.json({ invites: await require('../lib/invites').list({ appUrl: appBase(req) }) }); } catch (err) { inviteErr(res, err); }
});
router.post('/invites', requireAdmin, async (req, res) => {
  try {
    const out = await require('../lib/invites').create({ emails: req.body?.emails, role: req.body?.role || 'Creative', brandIds: req.body?.brand_ids, studioBrands: req.body?.studio_brands, hrOff: req.body?.hr_off === true, by: req.user, appUrl: appBase(req) });
    res.json({ invites: out });
  } catch (err) { inviteErr(res, err); }
});
router.post('/invites/:id/renew', requireAdmin, async (req, res) => {
  try { res.json(await require('../lib/invites').renew(req.params.id, { by: req.user, appUrl: appBase(req) })); } catch (err) { inviteErr(res, err); }
});
router.delete('/invites/:id', requireAdmin, async (req, res) => {
  try { res.json(await require('../lib/invites').revoke(req.params.id)); } catch (err) { inviteErr(res, err); }
});

// POST /api/users  (Admin only)
router.post('/', requireAdmin, async (req, res) => {
  const { email, name, role, brand_id, password, brand_ids, must_change_password, super_admin, studio_brands } = req.body;
  if (!email || !name || !role || !password) {
    return res.status(400).json({ error: 'email, name, role, password required' });
  }
  if (roleRefused(role)) return res.status(400).json({ error: roleRefused(role) });
  try {
    const no = await guard.check({ db, actorId: req.user.id, patch: { super_admin: super_admin === true } });
    if (no) return res.status(403).json({ error: no });
    const hash = await bcrypt.hash(password, 10);
    const { rows } = await db.query(
      `INSERT INTO users (email, name, role, brand_id, active, must_change_password, super_admin, password_hash)
       VALUES ($1,$2,$3,$4,true,$5,$6,$7) RETURNING id, email, name, role, brand_id, active, super_admin, must_change_password`,
      [email, name, role, brand_id || null, must_change_password || false, super_admin === true, hash]
    );
    const user = rows[0];

    // Set brand access
    const bids = brand_ids ?? ['particle'];
    await db.query(
      `INSERT INTO user_brand_access (user_id, brand_ids) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET brand_ids = EXCLUDED.brand_ids`,
      [user.id, bids]
    );

    // the studio brands their Growth pages start on (2 Dec 2026)
    const sb = studio_brands !== undefined ? await require('../lib/userBrands').set(user.id, studio_brands) : [];
    res.status(201).json({ ...user, brand_ids: bids, studio_brands: sb });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Email already exists' });
    console.error('POST /users error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// PATCH /api/users/:id  (Admin only — or self for non-sensitive fields)
router.patch('/:id', async (req, res) => {
  const RANK = { Viewer: 0, Accounting: 1, Editor: 2, Admin: 3 };
  const isAdmin = (RANK[req.user?.role] ?? 0) >= RANK.Admin;
  const isSelf  = req.user.id === req.params.id;

  if (!isAdmin && !isSelf) return res.status(403).json({ error: 'Forbidden' });
  try {
    const no = await guard.check({ db, actorId: req.user.id, targetId: req.params.id, patch: req.body || {} });
    if (no) return res.status(403).json({ error: no });
  } catch (err) {
    console.error('PATCH /users guard error:', err);
    return res.status(500).json({ error: 'Server error' });
  }

  // Handle restore (admin only)
  if (isAdmin && req.body.restore === true) {
    try {
      const { rows } = await db.query(
        'UPDATE users SET deleted_at = NULL, updated_at = NOW() WHERE id = $1 RETURNING id, email, name, role, brand_id, active, super_admin, must_change_password',
        [req.params.id]
      );
      if (!rows.length) return res.status(404).json({ error: 'User not found' });
      live.forget(req.params.id);
      const access = await db.query('SELECT brand_ids FROM user_brand_access WHERE user_id = $1', [req.params.id]);
      return res.json({ ...rows[0], brand_ids: access.rows[0]?.brand_ids ?? ['particle'] });
    } catch (err) {
      console.error('PATCH /users restore error:', err);
      return res.status(500).json({ error: 'Server error' });
    }
  }

  // Guard: non-admins can NEVER set role, active, or super_admin — even on themselves
  const adminFields   = ['role', 'active', 'super_admin', 'must_change_password'];
  if (!isAdmin && adminFields.some(f => f in req.body)) {
    return res.status(403).json({ error: 'Cannot modify admin-level fields' });
  }
  const allowedFields = isAdmin
    ? ['name', 'email', 'role', 'brand_id', 'active', 'super_admin', 'must_change_password', 'avatar_url']
    : ['name', 'avatar_url'];

  const updates = Object.entries(req.body).filter(([k]) => allowedFields.includes(k));

  // Handle password reset by admin
  if (isAdmin && req.body.password) {
    const hash = await bcrypt.hash(req.body.password, 10);
    updates.push(['password_hash', hash]);
  }

  if (!updates.length && !req.body.brand_ids && !(isAdmin && (req.body.studio_brands !== undefined || req.body.hr_off !== undefined))) {
    return res.status(400).json({ error: 'No valid fields' });
  }

  try {
    if (isAdmin && roleRefused(req.body.role)) {   // someone who already has that role keeps it
      const { rows: [now] } = await db.query('SELECT role FROM users WHERE id = $1', [req.params.id]);
      const no = roleRefused(req.body.role, now?.role);
      if (no) return res.status(400).json({ error: no });
    }
    if (updates.length) {
      const set    = updates.map(([k], i) => `"${k}" = $${i + 2}`).join(', ');
      const values = updates.map(([, v]) => v);
      await db.query(
        `UPDATE users SET ${set}, updated_at = NOW() WHERE id = $1`,
        [req.params.id, ...values]
      );
      live.forget(req.params.id);   // counts from their next click
    }

    // Update brand access
    if (isAdmin && req.body.brand_ids !== undefined) {
      await db.query(
        `INSERT INTO user_brand_access (user_id, brand_ids) VALUES ($1, $2)
         ON CONFLICT (user_id) DO UPDATE SET brand_ids = EXCLUDED.brand_ids`,
        [req.params.id, req.body.brand_ids]
      );
    }

    // the studio brands their Growth pages start on (2 Dec 2026) — admins only
    if (isAdmin && req.body.studio_brands !== undefined) await require('../lib/userBrands').set(req.params.id, req.body.studio_brands);
    if (isAdmin && req.body.hr_off !== undefined) await require('../lib/userBrands').setHrOff(req.params.id, req.body.hr_off === true);

    const { rows } = await db.query(
      'SELECT id, email, name, role, brand_id, active, super_admin, must_change_password FROM users WHERE id = $1',
      [req.params.id]
    );
    const access = await db.query('SELECT brand_ids FROM user_brand_access WHERE user_id = $1', [req.params.id]);
    res.json({ ...rows[0], brand_ids: access.rows[0]?.brand_ids ?? ['particle'], studio_brands: await require('../lib/userBrands').of(req.params.id), hr_off: await require('../lib/userBrands').hrOff(req.params.id) });
  } catch (err) {
    console.error('PATCH /users error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// DELETE /api/users/:id  (Admin only)
router.delete('/:id', requireAdmin, async (req, res) => {
  if (req.params.id === req.user.id) {
    return res.status(400).json({ error: 'Cannot delete yourself' });
  }
  try {
    const no = await guard.check({ db, actorId: req.user.id, targetId: req.params.id, removing: true });
    if (no) return res.status(403).json({ error: no });
    const { rowCount } = await db.query(
      'UPDATE users SET deleted_at = NOW(), super_admin = false, updated_at = NOW() WHERE id = $1 AND deleted_at IS NULL',
      [req.params.id]
    );
    live.forget(req.params.id);
    if (rowCount === 0) return res.status(404).json({ error: 'User not found or already deleted' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
