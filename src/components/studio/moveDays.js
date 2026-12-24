// Moving tasks by workdays (Sun–Thu) — the Workload's "pick several, move them together" (Tomer, 24 Dec 2026:
// "move a couple of tasks together to X time back / forward"). Fri and Sat are skipped, so a task keeps its length
// in workdays: a Sun–Tue task moved 2 workdays later is Tue–Thu, moved 3 it's Wed–Sun.
import { addDays } from './Filters';

const dow = (d) => new Date(`${d}T12:00:00Z`).getUTCDay();
export const isWorkday = (d) => dow(d) <= 4;

/** d moved n workdays (n < 0 = earlier). From a Fri/Sat, the first workday reached counts as one. */
export function shiftWork(d, n) {
  if (!d || !n) return d;
  const step = n > 0 ? 1 : -1;
  let left = Math.abs(n);
  let x = d;
  while (left > 0) { x = addDays(x, step); if (isWorkday(x)) left--; }
  return x;
}

/** How many workdays from a to b (negative when b is earlier). A Fri/Sat b counts as the next workday when later, the one before when earlier. */
export function workBetween(a, b) {
  if (!a || !b || a === b) return 0;
  const later = b > a;
  let t = b;
  while (!isWorkday(t)) t = addDays(t, later ? 1 : -1);
  let n = 0;
  if (later) { for (let d = addDays(a, 1); d <= t; d = addDays(d, 1)) if (isWorkday(d)) n++; }
  else { for (let d = t; d < a; d = addDays(d, 1)) if (isWorkday(d)) n--; }
  return n;
}

/** "2 workdays later", "1 week earlier" (5 workdays = a week). */
export function howFar(n) {
  const a = Math.abs(n);
  if (!a) return 'not moved';
  const unit = a % 5 === 0 ? `${a / 5} week${a === 5 ? '' : 's'}` : `${a} workday${a === 1 ? '' : 's'}`;
  return `${unit} ${n > 0 ? 'later' : 'earlier'}`;
}
