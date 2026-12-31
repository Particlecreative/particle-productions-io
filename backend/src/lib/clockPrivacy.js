/**
 * Who sees hours (31 Dec 2026, the CP review).
 *   Clock-in times are for managers: the Studio's numbers are built from everyone's BambooHR clock, and the answer used
 *   to carry each person's clock-in and clock-out per day to whoever opened the Workload.
 *   Task hours (phase 3 — Tomer: "Each person sees their own, managers see the team"): how long somebody worked on a task,
 *   in a week or in a day reaches managers and that person, nobody else. A task's own total is a person's hours too.
 *
 *   studioFor(user, data, me)   the Studio dataset · me = the reader's Monday id (null = unknown → no hours at all)
 *   taskFor(user, answer, me)   the "Time on this task" box
 *   deckFor(user, report, me)   a Creative Weekly deck
 *   plainSnapshot(snap, me)     the same for a deck's share link, where nobody is known
 * Team totals and medians (by task type, by requester, the week's sum) stay: they aren't one person's hours. So does how
 * long a task sat in a status, which anyone can read on Monday. Nothing is changed in place: the data is shared by
 * everyone through the cache. A person's own clock comes from /api/hr/me and /api/timetrack/me.
 */
const CLOCK_KEYS = ['clock_by_day', 'clocked_s', 'unassigned_s'];
const PERSON_HOURS = ['effort_s', 'effort_by_day'];
const TASK_HOURS = ['effort_s', 'effort_total_s', 'effort_week_s', 'effort_by_person', 'effort_days'];
const seesClocks = (u) => !!u?.super_admin || u?.role === 'Admin' || u?.role === 'Editor';

const without = (o, keys) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => !keys.includes(k)));
const each = (o, fn) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, fn(v, k)]));

/** The reader's Monday id, only looked up for people who don't see everyone's. */
async function meFor(user) {
  if (seesClocks(user)) return null;
  const me = await require('./studio/myRequests').mondayIdOf(user || {}).catch(() => null);
  return me?.id ? String(me.id) : null;
}

/** One task with the reader's own share of its hours, or none. */
function ownTask(it, me) {
  const out = without(it, TASK_HOURS);
  const days = me && it.effort_days?.[me], now = me && it.effort_by_person?.[me];
  if (days || now) {
    out.effort_days = { [me]: days || {} };
    out.effort_by_person = { [me]: now || 0 };
    out.effort_s = now || 0;
    out.effort_total_s = Object.values(days || {}).reduce((a, s) => a + s, 0);
  }
  return out;
}

function studioFor(user, data, me = null) {
  if (seesClocks(user) || !data?.people) return data;
  return { ...data, people: each(data.people, (p, id) => without(p, id === me ? CLOCK_KEYS : [...CLOCK_KEYS, ...PERSON_HOURS])),
    ...(data.items ? { items: data.items.map(it => ownTask(it, me)) } : {}) };
}

function taskFor(user, answer, me = null) {
  const m = answer?.task?.metrics;
  if (seesClocks(user) || !m) return answer;
  const own = (me && m.worked_by_person?.[me]) || 0;
  const metrics = { ...without(m, ['fixes_worked_ms']), worked_ms: own, worked_by_person: own ? { [me]: own } : {}, own_hours: true };
  return { ...answer, task: { ...answer.task, metrics } };
}

/** by_person rows without hours (the reader keeps their own hands-on hours; never the clock). */
const HOURS = ['clocked', 'not_on_task'];
const ownRow = (me) => (p, id) => {
  if (!p || typeof p !== 'object') return p;
  if (id !== me) return without(p, ['hours', 'tracked_hours']);
  return p.hours ? { ...p, hours: without(p.hours, HOURS) } : p;
};
function plainSnapshot(snap, me = null) {
  if (!snap || typeof snap !== 'object') return snap;
  const out = { ...snap };
  if (snap.metrics) {
    out.metrics = { ...snap.metrics };
    if (snap.metrics.by_person) out.metrics.by_person = each(snap.metrics.by_person, ownRow(me));
    if (snap.metrics.hours) out.metrics.hours = without(snap.metrics.hours, HOURS);
  }
  if (snap.workload?.hours) out.workload = { ...snap.workload, hours: me && snap.workload.hours[me] ? { [me]: each(snap.workload.hours[me], (d) => without(d, HOURS)) } : {} };
  if (snap.items && !Array.isArray(snap.items)) out.items = each(snap.items, (it) => without(it, [...TASK_HOURS, 'tracked_s_week']));
  return out;
}
const deckFor = (user, report, me = null) => (seesClocks(user) || !report?.snapshot ? report : { ...report, snapshot: plainSnapshot(report.snapshot, me) });

module.exports = { seesClocks, meFor, studioFor, taskFor, deckFor, plainSnapshot };
