// "Clock in at BambooHR" — and CP notices by itself (Tomer, 30 Nov 2026: "to clock in and out they click a button that
// takes them to BambooHR, but how much time they're clocked in should be dynamic").
// openBamboo() opens BambooHR in a new tab and, for clocking, watches: every 6 s for 3 minutes — and right away when the
// person comes back to CP — it reads their clock fresh from the server; the moment it changes (in → out or out → in) the
// header pill, Home and My HR all update (HR_CLOCK_EVENT) and watching stops. For time off it refreshes My HR on return.
import { useEffect, useState } from 'react';
import { hrApi, announceClock } from './hrService';

export const BAMBOO_WATCH_EVENT = 'cp:bamboo-watch';
const EVERY_MS = 6000;
const FOR_MS = 3 * 60 * 1000;

let timer = null;
let until = 0;
let base = null;      // the clock before they went to BambooHR
let kind = null;      // 'clock' | 'time_off'

const emit = () => { try { window.dispatchEvent(new CustomEvent(BAMBOO_WATCH_EVENT, { detail: { watching: !!timer, kind } })); } catch { /* ignore */ } };
const changed = (a, b) => !!a && !!b && (!!a.open !== !!b.open || (a.open && b.open && a.since !== b.since));

async function check() {
  if (!timer) return;
  try {
    const c = await hrApi.clock(true);
    if (kind === 'clock' && changed(base, c)) { announceClock({ ...c, source: 'bamboo' }); stop(); return; }
  } catch { /* try again on the next tick */ }
  if (Date.now() > until) stop();
}
function onBack() {
  if (document.visibilityState !== 'visible') return;
  if (kind === 'time_off') { announceClock({ source: 'bamboo-time-off' }); stop(); return; }
  check();
}

export function stop() {
  clearInterval(timer);
  timer = null;
  window.removeEventListener('focus', onBack);
  document.removeEventListener('visibilitychange', onBack);
  emit();
}

/** Open a BambooHR page in a new tab; watch for the clock change (or refresh time off) when they come back. */
export function openBamboo(url, { watch = 'clock', clock = null } = {}) {
  if (url) window.open(url, '_blank', 'noopener,noreferrer');
  if (!watch) return;
  stop();
  kind = watch;
  base = clock;
  until = Date.now() + FOR_MS;
  window.addEventListener('focus', onBack);
  document.addEventListener('visibilitychange', onBack);
  if (watch === 'clock') timer = setInterval(check, EVERY_MS);
  else timer = setInterval(() => { if (Date.now() > until) stop(); }, 30000);
  emit();
  // Local preview: "BambooHR" registers the click a few seconds later
  if (import.meta.env.DEV && watch === 'clock' && hrApi._devBambooClicked) setTimeout(() => { hrApi._devBambooClicked(); }, 4000);
}

/** True while CP is waiting for BambooHR to register a clock in / out. */
export function useBambooWatch() {
  const [w, setW] = useState(() => !!timer && kind === 'clock');
  useEffect(() => {
    const h = (e) => setW(!!e.detail?.watching && e.detail?.kind === 'clock');
    window.addEventListener(BAMBOO_WATCH_EVENT, h);
    return () => window.removeEventListener(BAMBOO_WATCH_EVENT, h);
  }, []);
  return w;
}
