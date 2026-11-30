/**
 * SWIPE 🃏 — the bridge to the "Swipe builder" Figma plugin. /api/swipe-bridge/*
 *
 * The plugin runs inside Figma (its UI is an iframe with origin "null"), so these calls are plain text POSTs — no
 * preflight, the plugin key in the body, never in a URL — and the answers carry Access-Control-Allow-Origin: *.
 * The key is made in Swipe → Backpanel → Connections; only its hash is stored. Work is handed out only for the file the
 * plugin is open in, and Rehearsal plans only ever target the test file.
 *   POST /next {key, file_key, file_name}         → { plan } | { op } | { idle }
 *   POST /img  {key, run_id, i | image_id}        → image bytes (snapshot of a real section, or a generated scene)
 *   POST /progress {key, run_id, done, total, note} · /done {…ids} · /op-done {key, run_id, op_id, ok} · /fail
 */
const express = require('express');
const build = require('../lib/swipe/build');
const { ensure } = require('../lib/swipe/schema');

const router = express.Router();
router.use((req, res, next) => {
  res.set('Access-Control-Allow-Origin', '*').set('Cross-Origin-Resource-Policy', 'cross-origin').set('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.set('Access-Control-Allow-Methods', 'POST').set('Access-Control-Allow-Headers', 'Content-Type').sendStatus(204);
  next();
});
router.use(express.text({ type: ['text/plain', 'application/json'], limit: '2mb' }));
const body = (req) => { try { return typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {}); } catch { return {}; } };
const wrap = (fn) => (req, res) => Promise.resolve().then(() => ensure()).then(() => fn(body(req), res)).catch((e) => {
  const status = e.status && e.status >= 400 && e.status < 600 ? e.status : 500;
  if (status >= 500) console.error('[swipe-bridge]', req.path, e.message);
  res.status(status).json({ error: e.message || 'Something went wrong' });
});

router.post('/next', wrap(async (b, res) => res.json(await build.next(b))));
router.post('/img', wrap(async (b, res) => res.set('Content-Type', 'application/octet-stream').send(await build.image(b))));
router.post('/progress', wrap(async (b, res) => res.json(await build.progress(b))));
router.post('/done', wrap(async (b, res) => res.json(await build.done(b))));
router.post('/op-done', wrap(async (b, res) => res.json(await build.opDone(b))));
router.post('/fail', wrap(async (b, res) => res.json(await build.fail(b))));

module.exports = router;
