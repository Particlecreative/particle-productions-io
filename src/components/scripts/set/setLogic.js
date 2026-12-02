// On set (Tomer, 1 Dec 2026: "do all") — the Shoot Mode plan in shooting order, the progress, and the ticks a phone
// keeps when the signal drops. Pure functions (no React, no DOM): the page uses them and backend/test/scriptsHome.test.js
// runs them.
//
// Shooting order: set-ups in the order Shoot Mode planned them (all shots at one location / lighting together, inserts
// and packshots last), shots inside a set-up in story order. Shots whose set-up is unknown come last, under "Other".
// Ticks: { [shotId]: { done, at } } from the server, plus a local queue of ticks not yet saved. A tick wins over another
// for the same shot when it was made later (`at`), so the queue can be retried in any order.

export const OTHER = '__other__';

const byOrder = (a, b) => (Number(a.order) || 0) - (Number(b.order) || 0) || String(a.code || '').localeCompare(String(b.code || ''), undefined, { numeric: true });

/** Is this shot done, given the saved ticks and the unsaved queue? */
export function isDone(shotId, ticks = {}, queue = []) {
  return !!effectiveTicks(ticks, queue)[shotId]?.done;
}

/** Saved ticks with the unsaved queue laid over them (a queued tick wins unless the saved one is newer). */
export function effectiveTicks(ticks = {}, queue = []) {
  const out = { ...(ticks && typeof ticks === 'object' ? ticks : {}) };
  for (const q of Array.isArray(queue) ? queue : []) {
    const have = out[q.shot_id];
    if (have?.at && q.at && have.at > q.at) continue;
    out[q.shot_id] = { done: !!q.done, at: q.at, pending: true };
  }
  return out;
}

/** The plan → [{ id, setup, shots, done, total, minutes }] in shooting order. */
export function shootingOrder(shoot = {}, ticks = {}, queue = []) {
  const eff = effectiveTicks(ticks, queue);
  const setups = Array.isArray(shoot?.setups) ? shoot.setups : [];
  const shots = (Array.isArray(shoot?.shots) ? shoot.shots : []).filter(s => s && s.id);
  const known = new Set(setups.map(s => s.id));
  const groups = setups.map(su => ({ id: su.id, setup: su, shots: shots.filter(s => s.setup === su.id).sort(byOrder) }));
  const rest = shots.filter(s => !known.has(s.setup)).sort(byOrder);
  if (rest.length) groups.push({ id: OTHER, setup: { id: OTHER, location: setups.length ? 'Other shots' : 'Shots', description: '', minutes: 0 }, shots: rest });
  return groups.filter(g => g.shots.length).map(g => {
    const done = g.shots.filter(s => eff[s.id]?.done).length;
    return { ...g, done, total: g.shots.length, minutes: Number(g.setup.minutes) || 0 };
  });
}

/** Totals over the groups: shots done, percent, minutes of set-ups not finished, seconds of footage still to shoot. */
export function progressOf(groups = []) {
  let done = 0, total = 0, minutesLeft = 0;
  for (const g of groups) {
    done += g.done; total += g.total;
    if (g.done < g.total && g.minutes) minutesLeft += Math.round(g.minutes * (1 - g.done / g.total));
  }
  return { done, total, pct: total ? Math.round((done / total) * 100) : 0, minutesLeft, finished: total > 0 && done === total };
}

/** The next shot to shoot: the first not-done shot in shooting order (null when all are done). */
export function nextShot(groups = [], ticks = {}, queue = []) {
  const eff = effectiveTicks(ticks, queue);
  for (const g of groups) for (const s of g.shots) if (!eff[s.id]?.done) return { shot: s, groupId: g.id };
  return null;
}

// ── the queue of unsaved ticks (kept in localStorage per script) ──
/** Add a tick; an older queued tick for the same shot is replaced. */
export function enqueueTick(queue = [], tick) {
  if (!tick?.shot_id) return queue;
  return [...(Array.isArray(queue) ? queue : []).filter(q => q.shot_id !== tick.shot_id), { shot_id: tick.shot_id, done: !!tick.done, at: tick.at || new Date().toISOString() }];
}

/** After a save: drop the ticks that were sent — unless the same shot was ticked again since (a newer `at`). */
export function ackTicks(queue = [], sent = []) {
  const key = new Set((sent || []).map(s => `${s.shot_id}|${s.at}`));
  return (Array.isArray(queue) ? queue : []).filter(q => !key.has(`${q.shot_id}|${q.at}`));
}

/** Seconds to wait before retry n (1, 2, 3…): 2s, 4s, 8s … at most a minute. */
export function retryDelay(attempt = 1) {
  return Math.min(60000, 2000 * 2 ** Math.max(0, attempt - 1));
}

export function loadQueue(storage, key) {
  try {
    const raw = storage?.getItem(key);
    const q = raw ? JSON.parse(raw) : [];
    return Array.isArray(q) ? q.filter(t => t && typeof t.shot_id === 'string') : [];
  } catch { return []; }
}

export function saveQueue(storage, key, queue) {
  try {
    if (!queue?.length) storage?.removeItem(key);
    else storage?.setItem(key, JSON.stringify(queue));
  } catch { /* private window / storage full — the queue stays in memory */ }
}

export const queueKey = (scriptId) => `cp_set_ticks_${scriptId}`;
