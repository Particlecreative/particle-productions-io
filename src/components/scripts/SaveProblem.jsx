// The bar above a script when a save didn't go through (30 Dec 2026). Before this the page said "Saved" either way.
// On a phone, and on the shared link's page (which scrolls), it stays at the bottom of the screen.
import { useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';

const btn = 'inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-sm font-semibold disabled:opacity-60';

export default function SaveProblem({ problem, onRetry, onUseMine, onOpenNewest, versions = true, floating = false }) {
  const [busy, setBusy] = useState(null);
  if (!problem) return null;
  const go = (k, fn) => async () => { setBusy(k); try { await fn?.(); } finally { setBusy(null); } };
  const conflict = problem.kind === 'conflict';
  const at = problem.at ? new Date(problem.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : null;
  return (
    <div role="alert" className={`scripts-no-print flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900 ${floating
      ? 'fixed inset-x-3 bottom-3 z-50 mx-auto max-w-3xl shadow-xl'
      : 'max-sm:fixed max-sm:inset-x-3 max-sm:bottom-3 max-sm:z-50 max-sm:shadow-xl sm:mb-3'}`}>
      <AlertTriangle size={18} className="shrink-0 text-red-600" />
      <div className="min-w-[220px] flex-1">
        <p className="font-semibold">{conflict ? `${problem.by || 'Someone'} changed this script${at ? ` at ${at}` : ''}` : 'Not saved'}</p>
        <p>{conflict
          ? `Your last changes are not saved over theirs. ${versions ? 'Both texts are kept in Versions.' : 'A copy of your text is kept.'}`
          : `${problem.text} Your changes are still on this page, so keep it open.${problem.retry ? ' CP keeps trying.' : ''}`}</p>
      </div>
      {conflict ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={!!busy} onClick={go('new', onOpenNewest)} className={`${btn} bg-red-600 text-white hover:bg-red-700`}>{busy === 'new' && <Loader2 size={14} className="animate-spin" />} Open the newest</button>
          <button type="button" disabled={!!busy} onClick={go('mine', onUseMine)} className={`${btn} border border-red-300 bg-white text-red-800 hover:bg-red-100`}>{busy === 'mine' && <Loader2 size={14} className="animate-spin" />} Use mine instead</button>
        </div>
      ) : problem.kind !== 'gone' && (
        <button type="button" disabled={!!busy} onClick={go('retry', onRetry)} className={`${btn} bg-red-600 text-white hover:bg-red-700`}>{busy === 'retry' && <Loader2 size={14} className="animate-spin" />} Try again</button>
      )}
    </div>
  );
}
