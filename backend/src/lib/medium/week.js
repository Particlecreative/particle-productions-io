/**
 * MEDIUM — how many briefs it may write by itself in a week (Tomer, 31 Dec 2026: "8 at most, instead of about 45").
 * One number for everything automatic: the Sunday run (videos + statics) and the Higgsfield story films. Briefs a person
 * asks for (a form, a holiday plan, "Write the film brief") are theirs and don't count. Weeks start on Sunday, Israel time.
 */
const db = require('../../db');

const WEEK_MAX = 8;
const whole = (v, fallback) => { const n = Math.floor(Number(v ?? fallback)); return Number.isFinite(n) ? Math.max(0, n) : fallback; };

/** What the settings ask for, before the limit (pure). Films only count while they are switched on. */
function asked(cfg = {}) {
  const ap = cfg.autopilot || {}, hf = cfg.higgsfield || {};
  const lanes = ap.mode === 'lanes';
  return { video: lanes ? whole(ap.per_week, 6) : whole(ap.video, 3), design: lanes ? 0 : whole(ap.design, 3), films: hf.enabled === false ? 0 : whole(hf.per_week, 2) };
}

/** What Medium may write this week: never more than WEEK_MAX together, whatever is saved (pure). */
function quota(cfg) {
  const a = asked(cfg);
  const video = Math.min(a.video, WEEK_MAX);
  const design = Math.min(a.design, WEEK_MAX - video);
  const films = Math.min(a.films, WEEK_MAX - video - design);
  return { video, design, films, total: video + design + films, max: WEEK_MAX };
}

/** Films are spread over the working week: 2 a week → Sunday and Wednesday (pure). weekday 0 = Sunday. */
const filmsDue = (perWeek, weekday) => (perWeek > 0 ? Math.min(perWeek, Math.floor((Math.min(weekday, 4) * perWeek) / 5) + 1) : 0);

const WEEK_START = `((date_trunc('day', NOW() AT TIME ZONE 'Asia/Jerusalem') - EXTRACT(DOW FROM NOW() AT TIME ZONE 'Asia/Jerusalem') * INTERVAL '1 day') AT TIME ZONE 'Asia/Jerusalem')`;

/** Automatic briefs since Sunday: { total, films, briefs }. One that failed to write doesn't count. */
async function written() {
  const { rows } = await db.query(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE move = 'HIGGSFIELD_DRAMA')::int AS films
    FROM medium_briefs WHERE source = 'autopilot' AND status <> 'ERROR' AND created_at >= ${WEEK_START}`);
  const r = rows[0] || {};
  return { total: r.total || 0, films: r.films || 0, briefs: (r.total || 0) - (r.films || 0) };
}

/** The only way an automatic brief is saved: the week's count is checked in the same step. → id, or null when it's full. */
async function addAutomatic({ author, lane, product, format, move, request }) {
  const { rows } = await db.query(`INSERT INTO medium_briefs (status, source, author, lane, product, format, move, request)
    SELECT 'QUEUED', 'autopilot', $1, $2, $3, $4, $5, $6::jsonb
    WHERE (SELECT COUNT(*) FROM medium_briefs WHERE source = 'autopilot' AND status <> 'ERROR' AND created_at >= ${WEEK_START}) < ${WEEK_MAX}
    RETURNING id`, [author, lane, product, format, move, JSON.stringify({ ...request, week_plan: true })]);
  return rows[0]?.id || null;
}

/** A saved setting that asks for more than the limit is refused, with the sum in the message. */
function check(cfg) {
  const a = asked(cfg), sum = a.video + a.design + a.films;
  if (sum <= WEEK_MAX) return;
  throw Object.assign(new Error(`That would be ${sum} automatic briefs a week, and the limit is ${WEEK_MAX}: now ${a.video} videos + ${a.design} statics + ${a.films} films. Lower one of them first.`), { status: 400 });
}

module.exports = { WEEK_MAX, asked, quota, filmsDue, written, addAutomatic, check };
