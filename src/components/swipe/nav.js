import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { flushSync } from 'react-dom';

/** Screen-to-screen changes as a View Transition (a ticket row grows into the ticket screen); plain navigation otherwise. */
export function useSwipeNav() {
  const navigate = useNavigate();
  return useCallback((to, opts) => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!document.startViewTransition || reduce) return navigate(to, opts);
    document.startViewTransition(() => flushSync(() => navigate(to, opts)));
    return undefined;
  }, [navigate]);
}
