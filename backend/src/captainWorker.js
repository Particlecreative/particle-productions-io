/**
 * captain-worker — the separate process that runs Captain Caption's checks (docker-compose service "captain-worker").
 * The API only receives webhooks/clicks and queues jobs; downloads, Gemini calls and comments happen here, so heavy
 * work never slows CP Panel. One job at a time by default (Settings → worker.concurrency).
 */
require('dotenv').config();

for (const key of ['DATABASE_URL']) {
  if (!process.env[key]) { console.error(`FATAL: Missing required environment variable: ${key}`); process.exit(1); }
}

require('./lib/vaultUpkeep').check().catch((e) => console.error('[vault] check failed:', e.message));   // the right DATA_KEY?
const { startWorker } = require('./lib/captain/queue');
const { getConfig } = require('./lib/captain/config');
const { runVideoJob } = require('./lib/captain/video');
const { runDesignJob } = require('./lib/captain/design');
const importer = require('./lib/captain/importer');
const brief = require('./lib/captain/brief');
const medium = { corpus: require('./lib/medium/corpus'), writer: require('./lib/medium/writer') };

(async () => {
  const cfg = await getConfig().catch(() => null);
  const concurrency = Math.min(Math.max(Number(cfg?.worker?.concurrency) || 1, 1), 2);
  startWorker({
    concurrency,
    // over CP's monthly AI limit these wait in the queue, so no ticket gets an error note
    paid: new Set(['video_check', 'design_check', 'brief_check', 'brief_batch', 'medium_generate', 'medium_freeform', 'medium_improve', 'medium_market', 'medium_ranks',
      'medium_account_read', 'brand_site_read', 'brain_brand_sort']),
    handlers: {
      video_check: runVideoJob,
      autopilot_review: (p) => require('./lib/captain/autopilot').review(p),   // a ticket entered a review status
      studio_autoplan: (p) => require('./lib/studio/autoplan').run(p),          // a task went to Working → date suggestions (nothing changes without a click)
      design_check: runDesignJob,
      brief_check: brief.rerunBriefCheck,      // HQ → Re-run on a brief check
      brief_batch: brief.runBriefBatch,        // Holiday Builder: up to 200 briefs
      // MEDIUM 🔮 — the creative strategist shares this worker (the spec's "medium-worker")
      medium_ingest: medium.corpus.ingestCorpus,
      medium_generate: medium.writer.runGenerate,
      medium_freeform: medium.writer.runFreeform,
      medium_improve: medium.writer.runImprove,
      medium_market: () => require('./lib/medium/market').runMarket(),
      medium_ranks: () => require('./lib/medium/ranks').refresh(),
      medium_surveys_sync: () => require('./lib/medium/surveys').sync(),   // PFM Surveys → what customers tell us
      medium_account_read: () => require('./lib/medium/accountRead').syncAccountRead(),
      brand_site_read: (p) => require('./lib/captain/site').readSite(p.brand),
      brain_brand_sort: () => require('./lib/captain/brandScope').sortBrands(),   // Brain → Sort by brand
      import_start: (p) => importer.startImport(p),
      import_frameio_item: importer.importFrameioItem,
      import_figma_file: importer.importFigmaFile,
    },
  });
  console.log(`[captain-worker] started (concurrency ${concurrency})`);
  require('./lib/health/beats').alive('captain-worker');

  // Adobe refresh tokens lapse after ~14 days unused — keep the Captain's Frame.io sign-in alive
  const keep = () => require('./lib/captain/frameio').keepalive().catch(e => console.warn('[captain-worker] Frame.io keepalive failed:', e.message));
  setInterval(keep, 12 * 3600 * 1000);

  // The Captain on autopilot: every 2 minutes, tickets that just entered a review status (does nothing while it's off)
  const watch = () => require('./lib/captain/autopilot').watch()
    .then(r => { if (r && !r.off && Object.values(r).some(n => n > 0)) console.log('[captain-worker] autopilot queued:', JSON.stringify(r)); })
    .catch(e => console.warn('[captain-worker] autopilot watch failed:', e.message));
  setTimeout(watch, 30 * 1000);
  setInterval(watch, 2 * 60 * 1000);

  // Studio planner: every 2 minutes, tasks that just went to Working → suggestions in the Workload
  const plan = () => require('./lib/studio/autoplan').watch()
    .then(r => { if (r && !r.off && Object.values(r).some(n => n > 0)) console.log('[captain-worker] planner queued:', JSON.stringify(r)); })
    .catch(e => console.warn('[captain-worker] planner watch failed:', e.message));
  setTimeout(plan, 45 * 1000);
  setInterval(plan, 2 * 60 * 1000);

  // MEDIUM's clock: daily AfterLife outcomes (free) and, when switched on, the Sunday autopilot
  const mediumTick = () => require('./lib/medium/autopilot').tick()
    .then(r => { if (Object.keys(r).length) console.log('[captain-worker] medium:', JSON.stringify(r).slice(0, 300)); })
    .catch(e => console.warn('[captain-worker] medium tick failed:', e.message));
  setTimeout(mediumTick, 60 * 1000);
  setInterval(mediumTick, 10 * 60 * 1000);

  // Notifications (25 Nov 2026): every 2 minutes — status moves, people put on tasks, "Uploaded to Meta", new updates,
  // replies and tags on the Studio boards; AfterLife's new spenders every 30 minutes. lib/notify/watch.js
  let notifying = false;
  const notifyTick = () => {
    if (notifying) return;
    notifying = true;
    require('./lib/notify/watch').tick()
      .then(r => { if (Object.values(r).some(n => n > 0)) console.log('[captain-worker] notifications:', JSON.stringify(r)); })
      .catch(e => console.warn('[captain-worker] notifications failed:', e.message))
      .finally(() => { notifying = false; });
  };
  setTimeout(notifyTick, 75 * 1000);
  setInterval(notifyTick, 2 * 60 * 1000);

  // My HR reminders: ~10:00 "not clocked in yet" / ~19:00 "still clocked in", Sun–Thu Israel time, once a day each (lib/hr/reminders.js)
  let hrTicking = false;
  const hrTick = () => {
    if (hrTicking) return;
    hrTicking = true;
    require('./lib/hr/reminders').tick()
      .then(r => { if (r.notified || r.errors) console.log('[captain-worker] hr reminders:', JSON.stringify(r)); })
      .catch(e => console.warn('[captain-worker] hr reminders failed:', e.message))
      .then(() => require('./lib/hr/reminders').approvals())      // days 1–5: "9 December timesheets wait for your approval"
      .catch(e => console.warn('[captain-worker] timesheet reminder failed:', e.message))
      .finally(() => { hrTicking = false; });
  };
  setTimeout(hrTick, 90 * 1000);
  setInterval(hrTick, 5 * 60 * 1000);
})();

process.on('unhandledRejection', (e) => console.warn('[captain-worker] unhandled:', e?.message || e));
