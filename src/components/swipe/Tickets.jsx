import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, Loader2, RefreshCw, Inbox } from 'lucide-react';
import { swipeApi } from '../../lib/swipeService';
import { useSwipeNav } from './nav';

const SORTS = { newest: 'Newest', deadline: 'Deadline', confidence: 'Lowest confidence' };

/** Where a ticket lands, in one line: "→ MEDIA-Products-2026 › Face Cream" or "→ Swipe Inbox". */
export function destLine(d) {
  if (!d) return '—';
  if (d.error) return d.error;
  if (d.needs_crawl) return 'Waiting for the first crawl of the MEDIA files';
  if (d.route?.inbox) return 'Swipe Inbox · no confident page';
  return `${d.route.file_name} › ${d.route.page_label}`;
}

/** /swipe — the queue. Quiet: only low placement confidence is coloured. */
export default function Tickets({ overview }) {
  const go = useSwipeNav();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [sort, setSort] = useState('newest');
  const [filter, setFilter] = useState('all');

  const load = () => { setLoading(true); swipeApi.tickets().then(d => { setData(d); setError(null); }).catch(setError).finally(() => setLoading(false)); };
  useEffect(load, []);

  const rows = useMemo(() => {
    let r = [...(data?.items || [])];
    if (filter === 'inbox') r = r.filter(t => t.destination?.route?.inbox);
    if (filter === 'placed') r = r.filter(t => !t.destination?.route?.inbox);
    if (sort === 'deadline') r.sort((a, b) => String(a.deadline || '9999').localeCompare(String(b.deadline || '9999')));
    if (sort === 'confidence') r.sort((a, b) => (a.destination?.route?.confidence ?? 0) - (b.destination?.route?.confidence ?? 0));
    return r;
  }, [data, sort, filter]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="sw-h2">{data?.fallback ? 'Waiting for a designer' : 'Ready for Swipe'}{data ? <span className="sw-note"> ({data.items.length})</span> : null}</h2>
        <span className="ml-auto flex items-center gap-2">
          <select className="sw-input !py-1.5 text-[13px]" value={filter} onChange={e => setFilter(e.target.value)} aria-label="Filter">
            <option value="all">All tickets</option><option value="placed">Has a page</option><option value="inbox">Inbox</option>
          </select>
          <select className="sw-input !py-1.5 text-[13px]" value={sort} onChange={e => setSort(e.target.value)} aria-label="Sort">
            {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <button type="button" className="sw-btn ghost small" onClick={load} disabled={loading} title="Read the board again">{loading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}</button>
        </span>
      </div>

      {data?.fallback && (
        <div className="sw-panel px-4 py-3 text-[13px] flex items-start gap-2 sw-warn" style={{ border: 0 }}>
          <AlertTriangle size={15} className="flex-none mt-0.5" />
          <span>The Design board has no “{data.missing_trigger.join('” / “')}” status yet, so this shows Particle · Meta tickets in {data.statuses.join(', ')}. Add the status on Monday (or pick another in the backpanel) and the queue switches over.</span>
        </div>
      )}
      {overview?.structure && !overview.structure.version && (
        <div className="sw-panel px-4 py-3 text-[13px] sw-warn" style={{ border: 0 }}>Swipe hasn’t read the MEDIA files yet, so it can’t place tickets. Run the first crawl from the backpanel (read-only, a minute or two).</div>
      )}
      {error && <div className="sw-panel p-4 text-sm" style={{ color: 'var(--sw-kill)' }}>{error.message}</div>}

      <div className="sw-panel">
        {!data && !error && <div className="p-10 text-center text-sm" style={{ color: 'var(--sw-muted)' }}><Loader2 className="animate-spin inline" size={18} /></div>}
        {data && !rows.length && <div className="p-10 text-center sw-note"><Inbox size={20} className="inline mb-1" /><br />Nothing waiting.</div>}
        <div className="sw-rows" role="list">
          {rows.map(t => {
            const d = t.destination;
            const conf = d?.route?.confidence ?? 0;
            const low = !d?.route || d.route.inbox || conf < 0.8;
            return (
              <button key={t.id} type="button" role="listitem" className="sw-row" style={{ viewTransitionName: `sw-t-${t.id}` }}
                onClick={() => go(`/swipe/t/${t.id}`, { state: { row: t } })}>
                <div className="sw-row-title" title={t.name}>{t.lane && t.lane !== 'Particle' && <span className="sw-chip mr-2 align-middle">{t.lane}</span>}{(t.products || []).join(' + ') || '—'} · {d?.parts?.concept || d?.concept || t.name}</div>
                <div className="sw-row-meta">{d?.parts?.creator && d.parts.creator !== 'SWIPE' ? d.parts.creator : '—'} · {d?.variants || t.versions || 1} cop{(d?.variants || t.versions || 1) === 1 ? 'y' : 'ies'}</div>
                <div className="sw-row-dest flex items-center gap-1"><ArrowRight size={12} className="flex-none" /> {destLine(d)}</div>
                <div className={`sw-conf ${low ? 'low' : ''}`}>{d?.route && !d.route.inbox ? `${Math.round(conf * 100)}%` : <span className="inline-flex items-center gap-1"><AlertTriangle size={12} /> check</span>}</div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
