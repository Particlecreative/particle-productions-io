/**
 * swipe-worker — Swipe's separate process (docker-compose service "swipe-worker"). The API only queues; the structure
 * crawl (and, next, concept dealing and Figma builds) runs here so CP Panel never waits on Figma.
 * Its clock: the nightly read-only crawl of the MEDIA files at 05:00 Asia/Jerusalem (Settings → crawl), and with it the
 * daily read of Higgsfield's picture engines (prices included) and the product looks (sheets + Higgsfield elements).
 */
require('dotenv').config();

for (const key of ['DATABASE_URL']) {
  if (!process.env[key]) { console.error(`FATAL: Missing required environment variable: ${key}`); process.exit(1); }
}

require('./lib/vaultUpkeep').check().catch((e) => console.error('[vault] check failed:', e.message));   // the right DATA_KEY?
const { startWorker, enqueue } = require('./lib/swipe/queue');
const { getConfig } = require('./lib/swipe/config');
const db = require('./db');

startWorker({
  handlers: {
    swipe_crawl: (p) => require('./lib/swipe/structure').crawl({ by: p.by || 'manual' }),
    // the deal: Claude writes the concept cards (a failed deal says so on the run)
    swipe_deal: async (p) => {
      let out;
      try { out = await require('./lib/swipe/deal').dealConcepts(p.run_id); } catch (e) {
        await db.query(`UPDATE swipe_runs SET status = 'FAILED', error = $2, ended_at = NOW(), steps = steps || $3::jsonb WHERE id = $1`,
          [p.run_id, String(e.message).slice(0, 1000), JSON.stringify([{ at: new Date().toISOString(), text: `The deal failed: ${e.message}` }])]);
        throw Object.assign(e, { noRetry: true });
      }
      // an engine was picked with the deal → draw every card on it now (Higgsfield is a must, Tomer 1 Dec 2026)
      if (p.choice) {
        const { rows } = await db.query(`SELECT id FROM swipe_concepts WHERE run_id = $1 AND decision IS DISTINCT FROM 'kill' ORDER BY position`, [p.run_id]);
        const ids = rows.map(r => r.id);
        if (ids.length) {
          await db.query(`UPDATE swipe_concepts SET card = card || $2::jsonb WHERE run_id = $1 AND id = ANY($3::int[])`, [p.run_id, JSON.stringify({ render_status: 'queued', render_error: null }), ids]);
          await require('./lib/swipe/queue').enqueue('swipe_render', { run_id: p.run_id, concept_ids: ids, choice: p.choice, prompt: null, by: p.by || null }, { maxAttempts: 1 });
        }
      }
      return out;
    },
    // the new Swipe (13 Dec 2026): read the brief → a photo per version; a new photo for one draft; a product's cut-out
    swipe_drafts: (p) => require('./lib/swipe/drafts').draftJob(p),
    swipe_draft_photo: (p) => require('./lib/swipe/drafts').photoFor(Number(p.run_id), Number(p.concept_id), { prompt: p.prompt, choice: p.choice, by: p.by, life: typeof p.life === 'boolean' ? p.life : null })
      .catch((e) => { throw Object.assign(e, { noRetry: true }); }),
    swipe_cutout: (p) => require('./lib/swipe/drafts').cutoutJob(p),
    swipe_build: (p) => require('./lib/swipe/build').buildJob(p),
    // the cards drawn as finished ads, on the engine the person picked
    swipe_render: (p) => require('./lib/swipe/render').renderJob(p),
    // the daily reads: Higgsfield's engines (with prices) and how each product looks
    swipe_engines: (p) => require('./lib/swipe/engines').refresh({ by: p.by || 'nightly' }),
    swipe_products: async (p) => require('./lib/swipe/products').refresh(await getConfig(), { by: p.by }),
    // a variation's new image → swapped into Figma by the plugin when the run is built
    swipe_image: async (p) => {
      const step = (text) => db.query(`UPDATE swipe_runs SET steps = steps || $2::jsonb WHERE id = $1`, [p.run_id, JSON.stringify([{ at: new Date().toISOString(), text }])]);
      try {
        const { rows: [c] } = await db.query('SELECT card FROM swipe_concepts WHERE id = $1', [p.concept_id]);
        // a card rebuilt from a picture gets a new scene as an edit of its clean background (same composition)
        const r = c?.card?.render_id
          ? await require('./lib/swipe/render').newScene(p.run_id, p.concept_id, p.prompt, p.choice, { by: p.by })
          : await require('./lib/swipe/images').generateFor(p.run_id, p.concept_id, p.prompt, { by: p.by, choice: p.choice });
        await step('New scene image generated (Higgsfield)');
        await require('./lib/swipe/build').queueImageSwap(p.run_id, p.concept_id);
        return r;
      } catch (e) { await step(`The new image failed: ${e.message}`); throw Object.assign(e, { noRetry: true }); }
    },
  },
});
console.log('[swipe-worker] started');
require('./lib/health/beats').alive('swipe-worker');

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
    // and Higgsfield's engines + the product looks, once a day too
    await enqueue('swipe_engines', { by: 'nightly' }, { dedupeKey: `engines:${date}` });
    await enqueue('swipe_products', { by: 'nightly' }, { dedupeKey: `products:${date}` });
  } catch (e) { console.warn('[swipe-worker] tick failed:', e.message); }
};
setTimeout(tick, 20 * 1000);
setInterval(tick, 10 * 60 * 1000);
