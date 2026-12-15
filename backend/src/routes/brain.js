/**
 * Particle Brain → CP (15 Dec 2026). Read-only; never a CP login — a Brain key (Settings → Integrations) in
 * `Authorization: Bearer pcp_…` (or X-API-Key). Every request is logged and a key gets 120 a minute.
 *   POST /api/brain/mcp                      MCP (Streamable HTTP, JSON answers) — the same tools as below
 *   GET  /api/brain/v1                       what's here
 *   GET  /api/brain/v1/search?q=             one search over everything ("fc commercials", "latest logo")
 *   GET  /api/brain/v1/products              product names + short names
 *   GET  /api/brain/v1/commercials           ?product= &q= &market= &on_air= &year= &limit=
 *   GET  /api/brain/v1/productions           ?product= &q= &stage= &year= &limit=
 *   GET  /api/brain/v1/productions/:id
 *   GET  /api/brain/v1/brand-kit             ?product=
 *   GET  /api/brain/v1/brand-files           ?q= &product= &kind= &section= &include_working= &limit=
 *   GET  /api/brain/v1/product-images        ?product=
 *   GET  /api/brain/f/:kind/:key?k&s         a product picture   } links from the answers: no expiry, always the file as
 *   GET  /api/brain/b/:fileId/:variant?k&s   a brand kit file    } it is now; they stop when their key is revoked
 * Keys (super admins, CP login): GET/POST /api/brain/keys · DELETE /api/brain/keys/:id · GET /api/brain/log
 */
const express = require('express');
const db = require('../db');
const A = require('../lib/brain/access');
const L = require('../lib/brain/links');
const { verifyJWT, requireSuperAdmin } = require('../middleware/auth');

const router = express.Router();
const data = () => require('../lib/brain/data');

// ── File links from the answers (no key header: the signature is the permission, while its key is active) ─────────
// Never expire; always the file as it is now (no-cache: browsers check again each time — express's ETag makes a
// repeat of an unchanged product picture a 304). Revoking the key in Settings stops them.
async function linkKey(req, res, what, ref) {
  const keyId = L.verifyLink(what, ref, req.query.k, req.query.s);
  const key = keyId && await A.activeKey(keyId);
  if (!key) res.status(403).end();
  return key || null;
}
router.get('/f/:kind/:key', async (req, res) => {
  const { kind, key } = req.params;
  try {
    if (!await linkKey(req, res, kind, key)) return;
    let row = null;
    if (kind === 'sheet') {
      const { rows } = await db.query('SELECT sheet_jpeg AS bytes, label FROM swipe_products WHERE key = $1', [key]);
      if (rows[0]?.bytes) row = { bytes: rows[0].bytes, mime: 'image/jpeg', name: `${rows[0].label} - product sheet.jpg` };
    } else {
      const { rows } = await db.query(`SELECT i.bytes, i.mime, p.label FROM swipe_products p JOIN swipe_images i ON i.id = p.cutout_id
        WHERE p.key = $1 AND p.cutout_meta->>'status' = 'done'`, [key]);
      if (rows[0]?.bytes) row = { bytes: rows[0].bytes, mime: rows[0].mime || 'image/png', name: `${rows[0].label} - cut-out.png` };
    }
    if (!row) return res.status(404).end();
    const ascii = row.name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
    res.set('Content-Type', row.mime).set('Cache-Control', 'no-cache').set('X-Content-Type-Options', 'nosniff')
      .set('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(row.name)}`)
      .send(row.bytes);
  } catch (e) {
    console.warn('[brain file]', e.message);
    if (!res.headersSent) res.status(502).end();
  }
});
router.get('/b/:fileId/:variant', async (req, res) => {
  const { fileId, variant } = req.params;
  if (!['view', 'download', 'thumb'].includes(variant)) return res.status(404).end();
  try {
    const key = await linkKey(req, res, 'brand', fileId);
    if (!key) return;
    const BA = require('../lib/studio/brandAssets');
    const file = await BA.fileFor(key.brandId, fileId);
    if (!file) return res.status(404).end();
    if (variant === 'thumb') {
      const out = await BA.thumb(file);
      if (!out) return res.status(404).end();
      return res.set('Content-Type', out.type).set('Cache-Control', 'no-cache').send(out.bytes);
    }
    await BA.pipe(file, req, res, { download: variant === 'download', cache: 'no-cache' });
  } catch (e) {
    console.warn('[brain brand file]', e.message);
    if (!res.headersSent) res.status(502).end();
  }
});

// ── Keys (super admins) ─────────────────────────────────────────────────────────────────────────────────────────────
const errorJson = (res, err) => res.status(err.status || 500).json({ error: err.status ? err.message : 'Something went wrong' });
router.get('/keys', verifyJWT, requireSuperAdmin, async (req, res) => {
  try { res.json({ keys: await A.listKeys(), endpoint: `${L.appBase()}/api/brain`, mcp: `${L.appBase()}/api/brain/mcp` }); } catch (err) { console.error('[brain keys]', err.message); errorJson(res, err); }
});
router.post('/keys', verifyJWT, requireSuperAdmin, async (req, res) => {
  try {
    const brandId = String(req.body?.brand_id || 'particle').trim();
    const { rows } = await db.query('SELECT id FROM brands WHERE id = $1', [brandId]);
    if (!rows.length) return res.status(400).json({ error: 'Unknown brand' });
    res.json({ key: await A.createKey({ label: req.body?.label, brandId, user: req.user }) });
  } catch (err) { console.error('[brain keys]', err.message); errorJson(res, err); }
});
router.delete('/keys/:id', verifyJWT, requireSuperAdmin, async (req, res) => {
  try { res.json({ revoked: await A.revokeKey(req.params.id, req.user) }); } catch (err) { console.error('[brain keys]', err.message); errorJson(res, err); }
});
router.get('/log', verifyJWT, requireSuperAdmin, async (req, res) => {
  try { res.json({ log: await A.recentLog(req.query.limit) }); } catch (err) { console.error('[brain log]', err.message); errorJson(res, err); }
});

// ── Brain's key ─────────────────────────────────────────────────────────────────────────────────────────────────────
async function keyAuth(req, res, next) {
  try {
    const raw = A.keyFrom(req);
    const key = raw && await A.verify(raw);
    if (!key) {
      A.log({ keyId: null, via: req.path.startsWith('/mcp') ? 'mcp' : 'rest', tool: 'auth', args: null, status: 401 });
      return res.status(401).set('WWW-Authenticate', 'Bearer').json({ error: 'A valid CP key is needed (Authorization: Bearer pcp_…). Keys are made in CP → Settings → Integrations.' });
    }
    if (!A.allow(key.id)) return res.status(429).set('Retry-After', '60').json({ error: `Up to ${A.RATE_PER_MIN} requests a minute per key` });
    req.brainKey = key;
    next();
  } catch (err) {
    console.error('[brain auth]', err.message);
    res.status(500).json({ error: 'Something went wrong' });
  }
}

// ── MCP ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
router.post('/mcp', keyAuth, async (req, res) => {
  const key = req.brainKey;
  const { status, body } = await require('../lib/brain/mcp').respond(req.body, {
    brandId: key.brandId,
    keyId: key.id,
    onCall: (c) => A.log({ keyId: key.id, via: 'mcp', ...c }),
  });
  if (!body) return res.status(status).end();
  res.status(status).json(body);
});
router.all('/mcp', (req, res) => res.status(405).set('Allow', 'POST').json({ error: 'POST JSON-RPC messages here (no event stream is offered).' }));

// ── REST ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const ROUTES = [
  ['/v1/search', 'search', (q) => ({ query: q.q || q.query, limit: q.limit })],
  ['/v1/products', 'list_products', () => ({})],
  ['/v1/commercials', 'list_tv_commercials', (q) => ({ product: q.product, query: q.q || q.query, market: q.market, on_air: q.on_air, year: q.year, limit: q.limit })],
  ['/v1/productions', 'list_productions', (q) => ({ product: q.product, query: q.q || q.query, stage: q.stage, year: q.year, limit: q.limit })],
  ['/v1/productions/:id', 'get_production', (q, p) => ({ id: p.id })],
  ['/v1/brand-kit', 'get_brand_kit', (q) => ({ product: q.product, logos: q.logos })],
  ['/v1/brand-files', 'find_brand_files', (q) => ({ query: q.q || q.query, product: q.product, kind: q.kind, section: q.section, include_working: q.include_working, limit: q.limit })],
  ['/v1/product-images', 'get_product_images', (q) => ({ product: q.product, photos: q.photos })],
];
const one = (v) => (Array.isArray(v) ? v[0] : v);
for (const [path, tool, argsOf] of ROUTES) {
  router.get(path, keyAuth, async (req, res) => {
    const q = Object.fromEntries(Object.entries(req.query).map(([k, v]) => [k, one(v)]));
    const args = Object.fromEntries(Object.entries(argsOf(q, req.params)).filter(([, v]) => v !== undefined && v !== ''));
    const t0 = Date.now();
    try {
      const out = await data().TOOLS[tool].run(req.brainKey.brandId, args, { keyId: req.brainKey.id });
      A.log({ keyId: req.brainKey.id, via: 'rest', tool, args, status: 200, results: data().countOf(out), ms: Date.now() - t0 });
      res.json(out);
    } catch (err) {
      console.error('[brain]', tool, err.message);
      A.log({ keyId: req.brainKey.id, via: 'rest', tool, args, status: 500, ms: Date.now() - t0 });
      res.status(500).json({ error: 'CP couldn’t answer that just now — try again in a minute.' });
    }
  });
}
router.get('/v1', keyAuth, (req, res) => {
  const T = data().TOOLS;
  res.json({
    about: 'Particle CP, read-only: productions, TV commercials, brand kit, product images. The same tools are on POST /api/brain/mcp (MCP).',
    endpoints: ROUTES.map(([path, tool]) => ({ path: `/api/brain${path}`, tool, description: T[tool].description, params: Object.keys(T[tool].input.properties || {}) })),
  });
});

module.exports = router;
