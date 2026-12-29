/**
 * Plan mode for the Production Tracker timeline (Tomer, 16 Dec 2026: "make the timeline editable for when Ayal changes
 * priorities and we need to play with delivery dates — I want to be more accurate about this in 2027").
 *
 * Moves are drafts first: nothing changes for anyone until "Save all". A draft is { [productionId]: { [key]: { from, to } } }
 * where `from` is the date the server had when it was drafted (so a draft made on stale data is dropped, not saved over
 * someone else's change). Keys: start · end · delivery · air · deadline.
 */
import { addDays, isDone, isWrap, shortDate } from './parts';

export const FIELDS = [
  { key: 'start', label: 'Start', api: 'planned_start' },
  { key: 'end', label: 'End', api: 'planned_end' },
  { key: 'delivery', label: 'Delivery', api: 'delivery_date' },
  { key: 'air', label: 'On air', api: 'air_date' },
  { key: 'deadline', label: 'Our deadline', api: 'deadline' },
];
export const LABEL = Object.fromEntries(FIELDS.map(f => [f.key, f.label]));
const KEYS = FIELDS.map(f => f.key);

const DAY = 86400000;
const utc = (d) => Date.parse(`${d}T00:00:00Z`);
export const diffDays = (a, b) => (a && b ? Math.round((utc(b) - utc(a)) / DAY) : null);
const shift = (d, n) => (d ? addDays(d, n) : d);
const maxOf = (list) => list.filter(Boolean).sort().pop() || null;

/** The date the server has now. */
export function baseOf(p, key) {
  const d = p?.dates || {};
  const v = { start: d.planned_start, end: d.planned_end, delivery: d.delivery, air: d.air, deadline: p?.tracker?.deadline }[key];
  return v ? String(v).slice(0, 10) : null;
}
/** The dates as planned: the server's, with this production's drafts on top. */
export function datesOf(p, draft) {
  const out = {};
  for (const k of KEYS) out[k] = draft && k in draft ? draft[k].to : baseOf(p, k);
  return out;
}

/** Who can move what. Closed (locked) productions only for admins; finished ones stay as they are. */
export function editable(p, { isAdmin = false } = {}) {
  if (isDone(p.stage)) return { ok: false, why: 'Completed — its dates stay as they were' };
  if (p.locked && !isAdmin) return { ok: false, why: 'Closed (locked) — only an admin can move it' };
  return { ok: true, fromLines: !!p.dates?.from_lines };
}

/**
 * One drag, as dates. mode: move (the whole production — its delivery and our deadline go with it; on-air stays,
 * it's the media date) · start · end · delivery · air · deadline. `alone` = move the bar only.
 */
export function dragDates(dates, mode, delta, { alone = false } = {}) {
  if (!delta) return dates;
  const d = { ...dates };
  if (mode === 'move') {
    d.start = shift(d.start, delta);
    d.end = shift(d.end, delta);
    if (!alone) { d.delivery = shift(d.delivery, delta); d.deadline = shift(d.deadline, delta); }
  } else if (mode === 'start') {
    d.start = shift(d.start, delta);
    if (d.end && d.start > d.end) d.start = d.end;
  } else if (mode === 'end') {
    d.end = shift(d.end, delta);
    if (d.start && d.end < d.start) d.end = d.start;
  } else if (KEYS.includes(mode)) {
    d[mode] = shift(d[mode], delta);
  }
  return d;
}

/** The new planned dates → this production's draft (only what differs from the server). Null = nothing drafted. */
export function draftFor(p, dates) {
  const out = {};
  for (const k of KEYS) {
    const from = baseOf(p, k);
    const to = dates[k] || null;
    if (to !== from) out[k] = { from, to };
  }
  return Object.keys(out).length ? out : null;
}

/** Every drafted move, in timeline order. */
export function changesOf(productions, drafts) {
  const out = [];
  for (const p of productions) {
    const dr = drafts[p.id];
    if (!dr) continue;
    for (const k of KEYS) if (dr[k]) out.push({ p, key: k, from: dr[k].from, to: dr[k].to, days: diffDays(dr[k].from, dr[k].to) });
  }
  return out;
}
export const draftCount = (drafts) => Object.values(drafts || {}).reduce((n, d) => n + Object.keys(d || {}).length, 0);

/**
 * Drafts made on data that has since changed (someone else moved that date) are dropped — returns { drafts, dropped }.
 * Productions that are gone or finished drop too.
 */
export function reconcile(productions, drafts) {
  const byId = Object.fromEntries(productions.map(p => [p.id, p]));
  const next = {};
  let dropped = 0;
  for (const [id, dr] of Object.entries(drafts || {})) {
    const p = byId[id];
    for (const [k, v] of Object.entries(dr || {})) {
      if (!p || !KEYS.includes(k) || baseOf(p, k) !== v.from || v.to === v.from) { dropped += 1; continue; }
      (next[id] = next[id] || {})[k] = v;
    }
  }
  return { drafts: next, dropped };
}

// ── Clashes ──
// Picture people only, whole words ("AI Credits" must not read as "edit"); sound mixers book short sessions, so they don't count
// — nor does "Sound Design" (the 2027 AI budget line), though it says "design"
const POST_ROLE = /\b(edit|offline|online|colou?r|grad|vfx|motion|anim|design|studio)/i;
const SOUND_ROLE = /\b(sound|audio|mix|soundmix|vo\b|voice)/i;
const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
const weekOf = (d) => addDays(d, -new Date(utc(d)).getUTCDay());   // Sunday — the Israeli work week

/** Editors / designers / post people on it (not the producer). */
export function postPeople(p) {
  const out = new Map();
  for (const m of [...(p.team?.internal || []), ...(p.team?.external || [])]) {
    if (!m?.name || /producer/i.test(m.role || '') || !POST_ROLE.test(m.role || '') || SOUND_ROLE.test(m.role || '')) continue;
    out.set(norm(m.name), m.name);
  }
  return out;
}
/** The post window: after the last shoot day (or the start) until delivery (or our deadline, or the end). */
export function postWindow(p, d) {
  const lastShoot = maxOf(p.shoot?.days || []);
  const from = lastShoot ? addDays(lastShoot, 1) : d.start;
  const to = d.delivery || d.deadline || d.end;
  return from && to && to >= from ? { from, to } : null;
}

/**
 * Clashes in a set of planned dates. Each: { key, kind, level: red|amber, ids, text, block? }.
 * `key` is stable, so the clashes a move creates are the planned ones whose key wasn't there before.
 */
export function clashesOf(productions, drafts, today) {
  // Wrap-up = post finished, only payments left; Paused = on hold — neither has dates to clash
  const live = productions.filter(p => !isDone(p.stage) && !isWrap(p.stage) && p.stage !== 'Paused');
  const out = [];
  const rows = live.map(p => ({ p, d: datesOf(p, drafts[p.id]) }));
  for (const { p, d } of rows) {
    const add = (kind, level, text, extra = {}) => out.push({ key: `${kind}:${p.id}`, kind, level, ids: [p.id], text: `${p.name}: ${text}`, ...extra });
    const lastShoot = maxOf(p.shoot?.days || []);
    if (d.start && d.end && d.end < d.start) add('end_before_start', 'red', 'ends before it starts', { block: true });
    if (d.delivery && lastShoot && d.delivery < lastShoot) add('delivery_before_shoot', 'red', `delivery (${shortDate(d.delivery)}) is before the shoot (${shortDate(lastShoot)})`);
    if (d.air && d.delivery && d.air < d.delivery) add('air_before_delivery', 'red', `on air (${shortDate(d.air)}) before delivery (${shortDate(d.delivery)})`);
    if (d.deadline && d.delivery && d.deadline > d.delivery) add('deadline_after_delivery', 'amber', `our deadline (${shortDate(d.deadline)}) is after delivery (${shortDate(d.delivery)})`);
    if (d.deadline && d.air && d.deadline > d.air) add('deadline_after_air', 'amber', `our deadline (${shortDate(d.deadline)}) is after on air (${shortDate(d.air)})`);
    const future = (p.shoot?.days || []).filter(s => s >= today);
    if (future.length && d.start && d.end && future.some(s => s < d.start || s > d.end)) add('shoot_outside', 'amber', 'a shoot day falls outside its planned dates');
    const dr = drafts[p.id] || {};
    // A due date (or the end) moved to a day that's gone — a start in the past is normal for a running production
    const past = Object.entries(dr).filter(([k, v]) => k !== 'start' && v.to && v.to < today && v.to !== v.from);
    if (past.length) add('moved_to_past', 'amber', `${past.map(([k]) => LABEL[k]).join(', ')} moved to a day that's passed`);
  }
  // Two or more deliveries in one week
  const weeks = {};
  for (const { p, d } of rows) {
    const due = d.delivery || d.deadline;
    if (due && due >= today) (weeks[weekOf(due)] = weeks[weekOf(due)] || []).push(p);
  }
  for (const [w, list] of Object.entries(weeks)) {
    if (list.length < 2) continue;
    const ids = list.map(p => p.id).sort();
    out.push({ key: `busy_week:${w}:${ids.join('|')}`, kind: 'busy_week', level: 'amber', ids, week: w, text: `${list.length} deliveries the week of ${shortDate(w)}: ${list.map(p => p.name).join(', ')}` });
  }
  // The same editor / designer on two productions in post at the same time
  const win = rows.map(({ p, d }) => ({ p, w: postWindow(p, d), people: postPeople(p) })).filter(x => x.w && x.w.to >= today && x.people.size);
  for (let i = 0; i < win.length; i += 1) {
    for (let j = i + 1; j < win.length; j += 1) {
      const a = win[i], b = win[j];
      const from = a.w.from > b.w.from ? a.w.from : b.w.from;
      const to = a.w.to < b.w.to ? a.w.to : b.w.to;
      if (to < from) continue;
      for (const [k, name] of a.people) {
        if (!b.people.has(k)) continue;
        const ids = [a.p.id, b.p.id].sort();
        out.push({ key: `person:${k}:${ids.join('|')}`, kind: 'person', level: 'amber', ids, person: name, text: `${name} is on ${a.p.name} and ${b.p.name} at the same time (${shortDate(from)} → ${shortDate(to)})` });
      }
    }
  }
  return out;
}

/** The clashes the drafts create (planned, not there before). */
export function newClashes(productions, drafts, today) {
  const before = new Set(clashesOf(productions, {}, today).map(c => c.key));
  return clashesOf(productions, drafts, today).filter(c => !before.has(c.key));
}

/**
 * What "Save all" sends for one production:
 *   shift  — whole move of a production whose start / end follow its budget lines (Finance → Shift dates)
 *   fields — production columns (start / end / delivery / on air)
 *   deadline — our deadline (tracker)
 * Throws when it can't be saved as drafted (a budget-lines production resized).
 */
export function requestsFor(p, draft) {
  const out = { shift: null, fields: {}, deadline: undefined };
  const has = (k) => draft && k in draft;
  if (p.dates?.from_lines && (has('start') || has('end'))) {
    // Only a whole move: start and end by the same number of days (a missing side doesn't count)
    const ds = has('start') ? diffDays(draft.start.from, draft.start.to) : null;
    const de = has('end') ? diffDays(draft.end.from, draft.end.to) : null;
    const n = ds ?? de;
    const whole = n != null && (ds == null || de == null || ds === de)
      && (has('start') || !baseOf(p, 'start')) && (has('end') || !baseOf(p, 'end'));
    if (!whole) throw new Error(`${p.name}: its start and end come from the budget lines — move the whole production, or change the line dates`);
    out.shift = n;
  } else {
    if (has('start')) out.fields.planned_start = draft.start.to;
    if (has('end')) out.fields.planned_end = draft.end.to;
  }
  if (has('delivery')) out.fields.delivery_date = draft.delivery.to;
  if (has('air')) out.fields.air_date = draft.air.to;
  if (has('deadline')) out.deadline = draft.deadline.to;
  return out;
}

/** Summary of logged moves (Changes panel): how many, later / earlier, average days. */
export function movesSummary(moves) {
  const dated = moves.filter(m => Number.isFinite(m.days) && m.days !== 0);
  const later = dated.filter(m => m.days > 0);
  const earlier = dated.filter(m => m.days < 0);
  const avg = (list) => (list.length ? Math.round(list.reduce((s, m) => s + Math.abs(m.days), 0) / list.length) : 0);
  const deliveries = moves.filter(m => m.field === 'delivery' || m.field === 'deadline');
  return { total: moves.length, later: later.length, earlier: earlier.length, avgLater: avg(later), avgEarlier: avg(earlier), deliveries: deliveries.length, productions: new Set(moves.map(m => m.production_id)).size };
}
