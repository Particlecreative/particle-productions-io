/**
 * How long a task has been waiting in review, for the people it belongs to (Tomer, 23 Dec 2026: "add it to the creative
 * panel and the growth panel — growth: this task of yours is waiting X for your review; designers / editors: the task X
 * asked for, that you put in review, is waiting X").
 *
 * My requests (growth) and My tasks (creative) don't read status history, so the open tasks in a review status get the
 * same in_status + review the Studio lists have (lib/studio/data.js): work time in the current status (back to zero on
 * every status change) and all the review time over the task's life. Only those tasks are looked up, one history call
 * per board, and a task's history is kept for 10 minutes while its status stays the same (the Creative pages refresh
 * every 30 s).
 */
const monday = require('../monday');
const { statusSpans, statusSince, workMs, reviewTime } = require('./effort');

const LIFETIME_DAYS = 180;
const DAY = 86400000;
const TTL = 10 * 60 * 1000;
const memo = new Map();   // `${board}:${id}:${status}` → { at, evs }

/** in_status + review for one task from its status events (the Studio's numbers). */
function clockFor(it, evs, { now = Date.now(), categoryOf }) {
  const c = Date.parse(it.created_at);
  const lifeFrom = now - LIFETIME_DAYS * DAY;
  const startMs = Math.max(Number.isFinite(c) ? c : lifeFrom, lifeFrom);
  const partial = !Number.isFinite(c) || c < lifeFrom;
  const spans = statusSpans(evs, { fromMs: startMs, toMs: now, initialLabel: evs.length ? '' : it.status.label });
  const since = statusSince(spans, it.status.label);
  const rv = reviewTime(spans, (label) => (label ? categoryOf(label) : 'queued'));
  return {
    in_status: since != null ? { label: it.status.label, since: new Date(since).toISOString(), s: Math.round(workMs(since, now) / 1000), partial: partial && since <= startMs } : null,
    review: {
      s: Math.round(rv.total_ms / 1000),
      rounds: rv.rounds,
      by: Object.fromEntries(Object.entries(rv.by).map(([k, v]) => [k, Math.round(v / 1000)]).filter(([, v]) => v > 0)),
      partial,
    },
  };
}

/**
 * Adds in_status + review (in place) to this board's open tasks that are in review now.
 * Never throws: a failed history call adds a warning and leaves the tasks without a clock.
 */
async function addReviewClocks(items, { board, statusCategory }, { now = Date.now(), deadline, warnings = [] } = {}) {
  const want = items.filter(it => it.open && statusCategory(it.status?.label) === 'review');
  if (!want.length) return items;
  for (const [k, v] of memo) if (now - v.at > TTL) memo.delete(k);
  const keyOf = (it) => `${board.board_id}:${it.id}:${it.status.label}`;
  const missing = want.filter(it => !memo.has(keyOf(it)));
  for (let i = 0; i < missing.length; i += 100) {
    const chunk = missing.slice(i, i + 100);
    const created = chunk.map(it => Date.parse(it.created_at)).filter(Number.isFinite);
    const from = Math.max(created.length ? Math.min(...created) : now, now - LIFETIME_DAYS * DAY);
    try {
      const r = await monday.activityLogs(board.board_id, {
        fromIso: new Date(from).toISOString(), toIso: new Date(now).toISOString(),
        columnIds: [board.columns.status], itemIds: chunk.map(it => it.id), deadline,
      });
      const byId = new Map(chunk.map(it => [String(it.id), []]));
      for (const e of r.events) if (e.column_id === board.columns.status && !e.parent_item_id && byId.has(e.pulse_id)) byId.get(e.pulse_id).push(e);
      for (const it of chunk) memo.set(keyOf(it), { at: now, evs: byId.get(String(it.id)) });
    } catch (e) { warnings.push(`${board.label}: how long tasks wait in review is unavailable (${e.message})`); }
  }
  for (const it of want) {
    const m = memo.get(keyOf(it));
    if (m) Object.assign(it, clockFor(it, m.evs, { now, categoryOf: statusCategory }));
  }
  return items;
}

module.exports = { addReviewClocks, clockFor };
