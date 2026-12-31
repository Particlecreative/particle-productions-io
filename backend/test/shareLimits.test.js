// A script link's limits (31 Dec 2026): the voice stops at its ceiling, another link and comments keep working.
//   cd backend && node --test test/shareLimits.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const L = require('../src/lib/shareLimits');

test('voice stops at the limit for one link only; comments and saves have their own', async () => {
  const app = express();
  let paid = 0;
  app.post('/s/:token/tts', L.voiceScene, (q, r) => { paid++; r.json({ ok: 1 }); });
  app.post('/s/:token/full', L.voiceFull, (q, r) => { paid++; r.json({ ok: 1 }); });
  app.post('/s/:token/comments', L.comments, (q, r) => r.json({ ok: 1 }));
  const srv = http.createServer(app); await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const hit = async (p) => { const r = await fetch(`http://127.0.0.1:${srv.address().port}${p}`, { method: 'POST' }); return { status: r.status, body: await r.json() }; };
  try {
    for (let i = 0; i < L.LIMITS.full.quarter; i++) assert.equal((await hit('/s/a/full')).status, 200);
    const no = await hit('/s/a/full');
    assert.equal(no.status, 429); assert.match(no.body.error, /try again later/);
    assert.equal(paid, L.LIMITS.full.quarter);                      // the refused one never reached the voice service
    assert.equal((await hit('/s/b/full')).status, 200);             // another link
    assert.equal((await hit('/s/a/tts')).status, 200);
    assert.equal((await hit('/s/a/comments')).status, 200);
  } finally { srv.close(); srv.closeAllConnections?.(); }
});
