import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, Loader2, RefreshCw, Inbox, Link2 } from 'lucide-react';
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

/** A Monday ticket link (…/boards/…/pulses/123, …/items/123) or a bare id → the item id. */
export function itemIdFrom(text) {
  const t = String(text || '').trim();
  const m = t.match(/\/(?:pulses|items)\/(\d{5,20})/) || t.match(/[?&]item(?:_id)?=(\d{5,20})/) || t.match(/^(\d{5,20})$/);
  return m ? m[1] : null;
}

/** /swipe — the queue (Form Requests, Pending …) and "paste a Monday link". Quiet: only low confidence is coloured. */
export default function Tickets({ overview }) {
  const go = useSwipeNav();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [sort, setSort] = useState('newest');
  const [filter, setFilter] = useState('all');
  const [link, setLink] = useState('');
  const [linkError, setLinkError] = useState('');
  const openLink = (e) => {
    e?.preventDefault();
    const id = itemIdFrom(link);
    if (!id) { setLinkError('That isn’t a Monday ticket link — copy it from the ticket (…/pulses/123…)'); return; }
    setLinkError(''); go(`/swipe/t/${id}`);
  };

  const load = () => { setLoading(true); swipeApi.tickets().then(d => { setData(d); setError(null); }).catch(setError).finally(() => setLoading(false)); };
  useEffect(load, []);

  const rows = useMemo(() => {
    let r = [...(data?.items || [])];
    if (filter === 'inbox') r = r.filter(t => t.destination?.route?.inbox);
    if (filter === 'placed') r = r.filter(t => !t.destination?.route?.inbox);
    if (filter.startsWith('g:')) r = r.filter(t => t.group === filter.slice(2));
    if (filter.startsWith('s:')) r = r.filter(t => t.status === filter.slice(2));
    if (sort === 'deadline') r.sort((a, b) => String(a.deadline || '9999').localeCompare(String(b.deadline || '9999')));
    if (sort === 'confidence') r.sort((a, b) => (a.destination?.route?.confidence ?? 0) - (b.destination?.route?.confidence ?? 0));
    return r;
  }, [data, sort, filter]);

  return (
    <div className="flex flex-col gap-4">
      <form className="sw-panel flex flex-wrap items-center gap-2 px-3 py-2.5" onSubmit={openLink}>
        <Link2 size={16} className="flex-none" style={{ color: 'var(--sw-muted)' }} />
        <input className="sw-input flex-1 min-w-[240px] !border-0 !shadow-none" value={link} onChange={e => { setLink(e.target.value); setLinkError(''); }}
          placeholder="Paste a Monday ticket link — any Design ticket, wherever it is" aria-label="Monday ticket link" />
        <button type="submit" className="sw-btn small" disabled={!link.trim()}>Open ticket</button>
        {linkError && <div className="w-full text-[13px]" style={{ color: 'var(--sw-kill)' }}>{linkError}</div>}
      </form>

      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h2 className="sw-h2">Tickets{data ? <span className="sw-note"> ({data.items.length}{data.total > data.items.length ? ` of ${data.total}` : ''})</span> : null}</h2>
          {data && <div className="sw-note">Particle · Meta work in {[...(data.groups || []).map(g => `the ${g} group`), ...(data.statuses || [])].join(', ') || '—'}</div>}
        </div>
        <span className="ml-auto flex items-center gap-2">
          <select className="sw-input !py-1.5 text-[13px]" value={filter} onChange={e => setFilter(e.target.value)} aria-label="Filter">
            <option value="all">All tickets</option><option value="placed">Has a page</option><option value="inbox">Inbox</option>
            {(data?.groups || []).map(g => <option key={g} value={`g:${g}`}>In {g}</option>)}
            {(data?.statuses || []).map(st => <option key={st} value={`s:${st}`}>{st}</option>)}
          </select>
          <select className="sw-input !py-1.5 text-[13px]" value={sort} onChange={e => setSort(e.target.value)} aria-label="Sort">
            {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <button type="button" className="sw-btn ghost small" onClick={load} disabled={loading} title="Read the board again">{loading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}</button>
        </span>
      </div>

      {data?.missing_trigger?.length > 0 && (
        <div className="sw-note flex items-center gap-1.5"><AlertTriangle size={13} className="flex-none" /> No “{data.missing_trigger.join('” / “')}” status on the Design board yet — once it’s added, those tickets show here too.</div>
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
                <div className="sw-row-meta">{t.group === 'Form Requests' ? 'Form Requests' : t.status || t.group || ''} · {d?.parts?.creator && d.parts.creator !== 'SWIPE' ? d.parts.creator : 'no designer'} · {d?.variants || t.versions || 1} cop{(d?.variants || t.versions || 1) === 1 ? 'y' : 'ies'}</div>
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
