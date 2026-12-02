const router  = require('express').Router();
const bcrypt  = require('bcrypt');
const jwt     = require('jsonwebtoken');
const db      = require('../db');
const rateLimit = require('express-rate-limit');
const { verifyJWT } = require('../middleware/auth');

// Rate limit for master key password reset (3 attempts per 15 min)
const resetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 3,
  message: { error: 'Too many reset attempts, please try again later' },
});

// ── Invites (29 Nov 2026): the join page — public; the personal link is the permission (lib/invites.js) ──
const joinLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, message: { error: 'Too many tries — wait a few minutes and try again' } });
router.get('/invite/:token', joinLimiter, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try { res.json(await require('../lib/invites').peek(req.params.token)); } catch (err) { console.error('invite peek', err.message); res.status(500).json({ error: 'Server error' }); }
});
router.post('/invite/:token/accept', joinLimiter, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try { res.json(await require('../lib/invites').accept(req.params.token, req.body || {})); } catch (err) {
    const status = err.status && err.status < 500 ? err.status : 500;
    if (status === 500) console.error('invite accept', err);
    res.status(status).json({ error: status === 500 ? 'Server error' : err.message, code: err.code || null });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password required' });
  }

  try {
    const { rows } = await db.query(
      'SELECT * FROM users WHERE lower(email) = lower($1) AND active = true',
      [email]
    );
    const user = rows[0];
    if (!user) {
      // Invited but never finished joining → say where to go (29 Nov 2026)
      const hint = await require('../lib/invites').pendingHint(email);
      if (hint) return res.status(401).json({ error: hint, code: 'invite_pending' });
      return res.status(401).json({ error: 'Wrong e-mail or password' });
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) return res.status(401).json({ error: 'Wrong e-mail or password' });

    // Fetch brand access
    const accessRow = await db.query(
      'SELECT brand_ids FROM user_brand_access WHERE user_id = $1',
      [user.id]
    );
    const brandIds = accessRow.rows[0]?.brand_ids ?? ['particle'];

    const payload = {
      id:          user.id,
      email:       user.email,
      name:        user.name,
      role:        user.role,
      brand_id:    user.brand_id,
      super_admin: user.super_admin,
      brand_ids:   brandIds,
      must_change_password: user.must_change_password,
      studio_brands: Array.isArray(user.studio_brands) ? user.studio_brands : [],   // the brands their Growth pages start on (2 Dec 2026)
      hr_off: user.hr_off === true,                                                 // no BambooHR features (2 Dec 2026)
    };

    const token = jwt.sign(payload, process.env.JWT_SECRET, {
      expiresIn: process.env.JWT_EXPIRES_IN || '24h',
    });

    // Audit log
    const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.ip || 'unknown';
    console.log(`[AUTH] Login: ${user.email} (${user.role}) from ${ip}`);
    if (!user.super_admin) require('../lib/activity').record(payload, { kind: 'signin', label: 'Signed in' });   // Team activity — everyone but the super admin

    res.json({ token, user: payload });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/auth/me — validate token and return current user
router.get('/me', verifyJWT, async (req, res) => {
  try {
    const { rows } = await db.query(
      "SELECT id, email, name, role, brand_id, super_admin, must_change_password, active, to_jsonb(users)->'studio_brands' AS studio_brands, to_jsonb(users)->'hr_off' AS hr_off FROM users WHERE id = $1",
      [req.user.id]
    );
    if (!rows[0] || !rows[0].active) {
      return res.status(401).json({ error: 'User not found or inactive' });
    }

    const [accessRow, groupsRow] = await Promise.all([
      db.query('SELECT brand_ids FROM user_brand_access WHERE user_id = $1', [req.user.id]),
      db.query('SELECT page_access FROM user_groups WHERE $1 = ANY(members)', [req.user.id]),
    ]);
    const brandIds = accessRow.rows[0]?.brand_ids ?? ['particle'];
    const allPages = groupsRow.rows.flatMap(r => r.page_access || []);
    const page_access = allPages.length > 0 ? [...new Set(allPages)] : null;

    res.json({ ...rows[0], studio_brands: Array.isArray(rows[0].studio_brands) ? rows[0].studio_brands : [], hr_off: rows[0].hr_off === true, brand_ids: brandIds, page_access });
  } catch (err) {
    console.error('GET /me error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/auth/change-password
router.post('/change-password', verifyJWT, async (req, res) => {
  const { current_password, new_password } = req.body || {};
  if (!new_password || new_password.length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters' });
  }

  try {
    const { rows } = await db.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
    if (!rows[0]) return res.status(404).json({ error: 'User not found' });

    if (current_password) {
      const valid = await bcrypt.compare(current_password, rows[0].password_hash);
      if (!valid) return res.status(401).json({ error: 'Current password incorrect' });
    }

    const hash = await bcrypt.hash(new_password, 10);
    await db.query(
      'UPDATE users SET password_hash = $1, must_change_password = false, updated_at = NOW() WHERE id = $2',
      [hash, req.user.id]
    );

    // Audit log
    console.log(`[AUTH] Password changed: ${req.user.email || req.user.id}`);

    res.json({ success: true });
  } catch (err) {
    console.error('Change password error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/auth/forgot-password — reset with master key (no auth required, rate-limited)
router.post('/forgot-password', resetLimiter, async (req, res) => {
  const { email, master_key, new_password } = req.body || {};
  if (!email || !master_key || !new_password) {
    return res.status(400).json({ error: 'Email, master key, and new password required' });
  }
  if (new_password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters' });
  }

  // Validate master key from env
  const serverKey = process.env.MASTER_KEY;
  if (!serverKey || master_key !== serverKey) {
    return res.status(403).json({ error: 'Incorrect master key. Please ask your admin.' });
  }

  try {
    const { rows } = await db.query(
      'SELECT id FROM users WHERE lower(email) = lower($1)',
      [email]
    );
    if (!rows[0]) return res.status(404).json({ error: 'User not found' });

    const hash = await bcrypt.hash(new_password, 10);
    await db.query(
      'UPDATE users SET password_hash = $1, must_change_password = false, updated_at = NOW() WHERE id = $2',
      [hash, rows[0].id]
    );

    res.json({ success: true });
  } catch (err) {
    console.error('Forgot password error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/auth/set-password — first-login forced password change
router.post('/set-password', verifyJWT, async (req, res) => {
  const { password } = req.body || {};
  if (!password || password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }

  try {
    const hash = await bcrypt.hash(password, 10);
    await db.query(
      'UPDATE users SET password_hash = $1, must_change_password = false, updated_at = NOW() WHERE id = $2',
      [hash, req.user.id]
    );

    // Notify all admins
    const admins = await db.query(
      "SELECT id FROM users WHERE role = 'Admin' AND id != $1",
      [req.user.id]
    );
    for (const admin of admins.rows) {
      await db.query(
        "INSERT INTO notifications (user_id, type, message, production_id) VALUES ($1, 'system', $2, null)",
        [admin.id, `${req.user.name} has changed their password`]
      );
    }

    res.json({ success: true });
  } catch (err) {
    console.error('Set password error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
