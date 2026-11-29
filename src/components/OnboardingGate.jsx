// The first step after an invite (Tomer, 29 Nov 2026: "as a first step they need to connect their Monday and Bamboo").
// Until both are connected (or they said they aren't on BambooHR), people who joined by invite and the creative team
// land on /welcome whatever they open. The answer is cached for the session; before sending someone back it is checked
// again with the server, so finishing the steps (or coming back from Monday's sign-in) is never met by a stale "not yet".
import { useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { meApi } from '../lib/meService';

const cache = new Map();   // user id → onboarding state
export function rememberOnboarding(userId, st) { if (userId && st) cache.set(String(userId), st); }
const OPEN = ['/welcome', '/manual'];
const isOpen = (path) => OPEN.some(p => path === p || path.startsWith(`${p}/`));

export default function OnboardingGate({ children }) {
  const { user } = useAuth();
  const loc = useLocation();
  const id = String(user?.id || '');
  const [, bump] = useState(0);
  const [verified, setVerified] = useState(null);   // the path a fresh check confirmed "not done yet" for
  const cur = cache.get(id) || null;
  const blocked = !!cur && !cur.done && !isOpen(loc.pathname);

  // First answer of the session
  useEffect(() => {
    if (!id || cache.has(id)) return undefined;
    let alive = true;
    meApi.onboarding().then((r) => rememberOnboarding(id, r)).catch(() => rememberOnboarding(id, { done: true })).finally(() => { if (alive) bump(n => n + 1); });
    return () => { alive = false; };
  }, [id]);
  // About to send them back → ask again first
  useEffect(() => {
    if (!blocked) return undefined;
    let alive = true;
    meApi.onboarding().then((r) => rememberOnboarding(id, r)).catch(() => {}).finally(() => { if (alive) { setVerified(loc.pathname); bump(n => n + 1); } });
    return () => { alive = false; };
  }, [blocked, loc.pathname, id]);

  if (id && !cur && !isOpen(loc.pathname)) return null;   // a moment, the first time — no flash of a page they can't use yet
  if (blocked) return verified === loc.pathname ? <Navigate to="/welcome" replace /> : null;
  return children;
}
