/**
 * Clock-in times are for managers (31 Dec 2026, phase 2 of the CP review). The Studio's numbers are built from everyone's
 * BambooHR clock, and until today the answer carried each person's clock-in and clock-out per day to whoever opened the
 * Workload — Growth and the Creative team too. The page never showed them there; the browser still got them.
 *   studioFor(user, data)   the Studio dataset without colleagues' clock data (hands-on hours per task stay)
 *   deckFor(user, report)   a Creative Weekly deck without the clocked hours an older snapshot still holds
 * A person's own clock comes from /api/hr/me and /api/timetrack/me, not from here. Nothing is changed in place: the
 * dataset is shared by everyone through the cache.
 */
const CLOCK_KEYS = ['clock_by_day', 'clocked_s', 'unassigned_s'];
const seesClocks = (u) => !!u?.super_admin || u?.role === 'Admin' || u?.role === 'Editor';

const without = (o, keys) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => !keys.includes(k)));
const each = (o, fn) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, fn(v)]));

function studioFor(user, data) {
  if (seesClocks(user) || !data?.people) return data;
  return { ...data, people: each(data.people, (p) => without(p, CLOCK_KEYS)) };
}

const HOURS = ['clocked', 'not_on_task'];
/** The snapshot with hands-on hours only. */
function plainSnapshot(snap) {
  if (!snap || typeof snap !== 'object') return snap;
  const out = { ...snap };
  if (snap.metrics) {
    out.metrics = { ...snap.metrics };
    if (snap.metrics.by_person) out.metrics.by_person = each(snap.metrics.by_person, (p) => (p?.hours ? { ...p, hours: without(p.hours, HOURS) } : p));
    if (snap.metrics.hours) out.metrics.hours = without(snap.metrics.hours, HOURS);
  }
  if (snap.workload?.hours) out.workload = { ...snap.workload, hours: each(snap.workload.hours, (days) => each(days, (d) => without(d, HOURS))) };
  return out;
}
const deckFor = (user, report) => (seesClocks(user) || !report?.snapshot ? report : { ...report, snapshot: plainSnapshot(report.snapshot) });

module.exports = { seesClocks, studioFor, deckFor, plainSnapshot };
