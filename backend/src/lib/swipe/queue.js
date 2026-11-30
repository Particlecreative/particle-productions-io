/**
 * SWIPE 🃏 — its own job queue (swipe_jobs), the same FOR UPDATE SKIP LOCKED pattern as the Captain's, so the
 * swipe-worker only ever takes Swipe's jobs. One job at a time; a job stuck "running" for 30 min goes back to the queue.
 */
const os = require('os');
const db = require('../../db');
const { ensure } = require('./schema');

const WORKER_ID = `${os.hostname()}:${process.pid}`;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function enqueue(kind, payload = {}, { dedupeKey = null, delaySec = 0, maxAttempts = 2 } = {}) {
  await ensure();
  const { rows } = await db.query(
    `INSERT INTO swipe_jobs (kind, payload, dedupe_key, run_after, max_attempts)
     VALUES ($1, $2, $3, NOW() + make_interval(secs => $4), $5)
     ON CONFLICT (dedupe_key) WHERE status IN ('queued', 'running') AND dedupe_key IS NOT NULL DO NOTHING
     RETURNING id`, [kind, JSON.stringify(payload), dedupeKey, delaySec, maxAttempts]);
  return rows[0]?.id || null;
}

async function claim() {
  const { rows } = await db.query(
    `UPDATE swipe_jobs SET status = 'running', locked_at = NOW(), locked_by = $1, attempts = attempts + 1
      WHERE id = (SELECT id FROM swipe_jobs WHERE status = 'queued' AND run_after <= NOW() ORDER BY run_after, id FOR UPDATE SKIP LOCKED LIMIT 1)
      RETURNING *`, [WORKER_ID]);
  return rows[0] || null;
}

async function finish(id, result) {
  await db.query(`UPDATE swipe_jobs SET status = 'done', finished_at = NOW(), locked_at = NULL, result = $2 WHERE id = $1`, [id, result ? JSON.stringify(result) : null]);
}

async function fail(job, err) {
  const retry = job.attempts < job.max_attempts && !err?.noRetry;
  await db.query(
    `UPDATE swipe_jobs SET status = $2, last_error = $3, locked_at = NULL,
            run_after = CASE WHEN $2 = 'queued' THEN NOW() + INTERVAL '2 minutes' ELSE run_after END,
            finished_at = CASE WHEN $2 = 'failed' THEN NOW() ELSE NULL END WHERE id = $1`,
    [job.id, retry ? 'queued' : 'failed', String(err?.message || err).slice(0, 2000)]);
}

async function heartbeat(extra = {}) {
  await db.query(`UPDATE swipe_settings SET config = jsonb_set(config, '{worker}', $1::jsonb) WHERE id = 1`,
    [JSON.stringify({ at: new Date().toISOString(), id: WORKER_ID, ...extra })]).catch(() => null);
}

/** The worker loop: claim → run the handler for its kind → done / retry / failed. */
function startWorker({ handlers }) {
  let stopping = false;
  (async () => {
    await ensure();
    await db.query(`UPDATE swipe_jobs SET status = 'queued', locked_at = NULL WHERE status = 'running' AND locked_at < NOW() - INTERVAL '30 minutes'`).catch(() => null);
    let beat = 0;
    while (!stopping) {
      if (Date.now() - beat > 60000) { beat = Date.now(); heartbeat(); }
      let job = null;
      try { job = await claim(); } catch (e) { console.warn('[swipe-worker] claim failed:', e.message); await sleep(5000); continue; }
      if (!job) { await sleep(3000); continue; }
      const fn = handlers[job.kind];
      try {
        if (!fn) throw Object.assign(new Error(`No handler for ${job.kind}`), { noRetry: true });
        const result = await fn(job.payload || {}, job);
        await finish(job.id, result);
      } catch (e) {
        console.warn(`[swipe-worker] job ${job.id} (${job.kind}) failed:`, e.message);
        await fail(job, e).catch(() => null);
      }
    }
  })();
  return () => { stopping = true; };
}

async function recent(limit = 20) {
  await ensure();
  const { rows } = await db.query('SELECT id, kind, status, attempts, last_error, created_at, finished_at, result FROM swipe_jobs ORDER BY id DESC LIMIT $1', [limit]);
  return rows;
}

module.exports = { enqueue, startWorker, recent, heartbeat };
