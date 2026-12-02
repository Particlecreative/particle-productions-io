/**
 * Background jobs for the script start box: reading a file or writing options can take longer than nginx's 120 s,
 * so the request answers 202 + a job id and the page polls (the same pattern as the storyboard image jobs).
 * In memory — a server restart loses running jobs, and the page says so ("try again").
 */
const crypto = require('crypto');

const jobs = new Map();
const KEEP_MS = 30 * 60 * 1000;

/** Run fn(job) in the background. fn may set job.stage (a short line the page shows while it waits). */
function start(owner, kind, fn) {
  for (const [id, j] of jobs) if (Date.now() - j.started_at > KEEP_MS) jobs.delete(id);
  const job = { id: crypto.randomUUID(), owner: String(owner ?? ''), kind, status: 'working', stage: '', started_at: Date.now() };
  jobs.set(job.id, job);
  Promise.resolve()
    .then(() => fn(job))
    .then((result) => Object.assign(job, { status: 'done', result, ended_at: Date.now() }))
    .catch((err) => {
      if (!err?.expose) console.error(`[scripts-create] ${kind} job failed:`, err);
      Object.assign(job, { status: 'failed', error: err?.message || 'Something went wrong — try again', code: err?.code, ended_at: Date.now() });
    });
  return job;
}

/** The job, only for the person who started it. */
function get(id, owner) {
  const j = jobs.get(id);
  return j && j.owner === String(owner ?? '') ? j : null;
}

const view = (j) => ({ id: j.id, kind: j.kind, status: j.status, stage: j.stage, result: j.result, error: j.error, code: j.code });

module.exports = { start, get, view, _jobs: jobs };
