/**
 * swipe-worker — Swipe's separate process (docker-compose service "swipe-worker"). The API only queues; the structure
 * crawl (and, next, concept dealing and Figma builds) runs here so CP Panel never waits on Figma.
 * Its clock: the nightly read-only crawl of the MEDIA files at 05:00 Asia/Jerusalem (Settings → crawl).
 */
require('dotenv').config();

for (const key of ['DATABASE_URL']) {
  if (!process.env[key]) { console.error(`FATAL: Missing required environment variable: ${key}`); process.exit(1); }
}

const { startWorker, enqueue } = require('./lib/swipe/queue');
const { getConfig } = require('./lib/swipe/config');
const db = require('./db');

startWorker({
  handlers: {
    swipe_crawl: (p) => require('./lib/swipe/structure').crawl({ by: p.by || 'manual' }),
    // the deal: Claude writes the concept cards (a failed deal says so on the run)
    swipe_deal: async (p) => {
      try { return await require('./lib/swipe/deal').dealConcepts(p.run_id); } catch (e) {
        await db.query(`UPDATE swipe_runs SET status = 'FAILED', error = $2, ended_at = NOW(), steps = steps || $3::jsonb WHERE id = $1`,
          [p.run_id, String(e.message).slice(0, 1000), JSON.stringify([{ at: new Date().toISOString(), text: `The deal failed: ${e.message}` }])]);
        throw Object.assign(e, { noRetry: true });
      }
    },
    swipe_build: (p) => require('./lib/swipe/build').buildJob(p),
    // a variation's new image → swapped into Figma by the plugin when the run is built
    swipe_image: async (p) => {
      const step = (text) => db.query(`UPDATE swipe_runs SET steps = steps || $2::jsonb WHERE id = $1`, [p.run_id, JSON.stringify([{ at: new Date().toISOString(), text }])]);
      try {
        const r = await require('./lib/swipe/images').generateFor(p.run_id, p.concept_id, p.prompt, { by: p.by });
        await step('New scene image generated (Higgsfield)');
        await require('./lib/swipe/build').queueImageSwap(p.run_id, p.concept_id);
        return r;
      } catch (e) { await step(`The new image failed: ${e.message}`); throw Object.assign(e, { noRetry: true }); }
    },
  },
});
console.log('[swipe-worker] started');

/** Local hour + date in the crawl's time zone. */
function localNow(tz) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false }).formatToParts(new Date());
  const get = (t) => parts.find(p => p.type === t)?.value;
  return { date: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) % 24 };
}

// Every 10 minutes: is it crawl time, and has today's crawl not run yet?
const tick = async () => {
  try {
    const cfg = await getConfig();
    const tz = cfg.crawl?.tz || 'Asia/Jerusalem';
    const { date, hour } = localNow(tz);
    if (hour !== Number(cfg.crawl?.hour ?? 5)) return;
    const { rows } = await db.query(`SELECT 1 FROM swipe_crawls WHERE started_by = 'nightly' AND (started_at AT TIME ZONE $1)::date = $2::date LIMIT 1`, [tz, date]);
    if (rows.length) return;
    const id = await enqueue('swipe_crawl', { by: 'nightly' }, { dedupeKey: `crawl:${date}` });
    if (id) console.log(`[swipe-worker] nightly crawl queued (job ${id})`);
  } catch (e) { console.warn('[swipe-worker] tick failed:', e.message); }
};
setTimeout(tick, 20 * 1000);
setInterval(tick, 10 * 60 * 1000);
