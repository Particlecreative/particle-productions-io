import { useCallback, useEffect, useRef, useState } from 'react';
import { TrendingUp, Search, Link2, X, Loader2, ExternalLink, Tv, Megaphone, AlertCircle, Plus } from 'lucide-react';
import clsx from 'clsx';
import Sheet from './Sheet';
import { homeApi } from './homeApi';
import { money, ratio, relTime } from './format';

const KIND = {
  meta: { label: 'Meta', icon: Megaphone, pill: 'bg-blue-100 text-blue-700', ret: 'ROAS' },
  tv: { label: 'TV', icon: Tv, pill: 'bg-violet-100 text-violet-600', ret: 'MER' },
};

function Tile({ label, value, sub, tone }) {
  return (
    <div className="rounded-2xl border border-gray-200/70 bg-white p-3 shadow-sm dark:border-white/10">
      <div className="text-[11px] font-medium uppercase tracking-wide text-gray-400">{label}</div>
      <div className={clsx('mt-1 text-lg font-semibold tabular-nums', tone === 'good' ? 'text-emerald-600' : 'text-gray-900')}>{value}</div>
      {sub && <div className="mt-0.5 text-[11px] text-gray-500">{sub}</div>}
    </div>
  );
}

function LinkRow({ link, onRemove }) {
  const [asking, setAsking] = useState(false);
  const k = KIND[link.kind] || KIND.meta;
  const s = link.snapshot || {};
  return (
    <li className="flex items-start gap-3 rounded-2xl border border-gray-200/70 bg-white p-3 shadow-sm dark:border-white/10">
      {link.thumb
        ? <img src={link.thumb} alt="" loading="lazy" className="h-12 w-12 shrink-0 rounded-xl object-cover" />
        : <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gray-100 text-gray-400"><k.icon size={18} /></span>}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className={clsx('rounded-full px-2 py-px text-[10.5px] font-medium', k.pill)}>{k.label}</span>
          {s.live && <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-emerald-600"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />Live</span>}
          {link.kind === 'tv' && <span className="font-mono text-[10.5px] text-gray-400">{link.ref}</span>}
        </div>
        <div className="mt-1 truncate text-sm font-medium text-gray-800" title={link.label}>{link.label}</div>
        {link.snapshot ? (
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-gray-600">
            <span><span className="font-semibold text-gray-800">{money(s.spend)}</span> spent</span>
            <span>{k.ret} <span className="font-semibold text-gray-800">{ratio(s.roas)}</span></span>
            {link.kind === 'meta' && s.cpa != null && <span>CPA <span className="font-semibold text-gray-800">{money(s.cpa)}</span></span>}
            {link.kind === 'tv' && s.cpo != null && <span>CPO <span className="font-semibold text-gray-800">{money(s.cpo)}</span></span>}
            {s.spend_7 ? <span className="text-gray-500">{money(s.spend_7)} last 7 days</span> : null}
          </div>
        ) : <div className="mt-1 text-xs text-gray-500">No numbers yet — they show once it runs.</div>}
        <div className="mt-1 text-[10.5px] text-gray-400">
          {link.fresh ? 'Up to date' : link.snapshot_at ? `Last seen ${relTime(link.snapshot_at)}` : ''}{link.linked_by ? ` · linked by ${link.linked_by.split(' ')[0]}` : ''}
        </div>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        {link.ads_manager && <a href={link.ads_manager} target="_blank" rel="noopener noreferrer" className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700" title="Open in Ads Manager"><ExternalLink size={14} /></a>}
        {asking ? (
          <span className="flex items-center gap-1">
            <button onClick={() => setAsking(false)} className="rounded-lg px-2 py-1 text-[11px] text-gray-500 hover:bg-gray-100">Keep</button>
            <button onClick={() => onRemove(link)} className="rounded-lg bg-red-50 px-2 py-1 text-[11px] font-medium text-red-600 hover:bg-red-100">Unlink</button>
          </span>
        ) : (
          <button onClick={() => setAsking(true)} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700" title="Unlink"><X size={14} /></button>
        )}
      </div>
    </li>
  );
}

/**
 * The results of a script — Meta creatives (On Air · AfterLife) and TV codes (On Air · TV) linked to it, with the
 * newest numbers, and a search to link more. Mount inline anywhere (the editor can) or in the ResultsPanel sheet.
 * Props: scriptId (required), onChanged(summary) — called after a link / unlink with the new card summary.
 */
export function ResultsBody({ scriptId, onChanged }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState('meta');
  const [q, setQ] = useState('');
  const [found, setFound] = useState(null);
  const [searching, setSearching] = useState(false);
  const [busyRef, setBusyRef] = useState('');
  const seq = useRef(0);

  const load = useCallback(async () => {
    setError('');
    try { setData(await homeApi.results(scriptId)); } catch (e) { setError(e.message); }
  }, [scriptId]);
  useEffect(() => { setData(null); load(); }, [load]);

  useEffect(() => {
    if (!adding) return undefined;
    const n = ++seq.current;
    setSearching(true);
    const t = setTimeout(async () => {
      try {
        const r = await homeApi.searchResults(kind, q, scriptId);
        if (n === seq.current) setFound(r);
      } catch (e) { if (n === seq.current) setFound({ results: [], error: e.message }); }
      if (n === seq.current) setSearching(false);
    }, q ? 300 : 0);
    return () => clearTimeout(t);
  }, [adding, kind, q, scriptId]);

  async function link(item) {
    setBusyRef(item.ref);
    try {
      const r = await homeApi.linkResult(scriptId, { kind: item.kind, ref: item.ref, label: item.label, product: item.product });
      onChanged?.(r.summary);
      await load();
    } catch (e) { setError(e.message); }
    setBusyRef('');
  }
  async function unlink(l) {
    try {
      const r = await homeApi.unlinkResult(scriptId, l.kind, l.ref);
      onChanged?.(r.summary);
      await load();
    } catch (e) { setError(e.message); }
  }

  const linked = new Set((data?.links || []).map(l => `${l.kind}|${l.ref}`));
  const sum = data?.summary;
  const onlyTv = sum?.kinds?.length === 1 && sum.kinds[0] === 'tv';

  if (!data && !error) {
    return <div className="space-y-3">{[0, 1, 2].map(i => <div key={i} className="skeleton-block h-20 rounded-2xl" />)}</div>;
  }
  return (
    <div className="space-y-5">
      {error && <div className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-xs text-red-600"><AlertCircle size={14} className="mt-px shrink-0" /> {error}</div>}
      {data && data.money === false && <div className="rounded-xl bg-gray-100 p-3 text-xs text-gray-600">Results come from On Air, which is for Particle.</div>}

      {sum?.spend != null && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Tile label="Spend" value={money(sum.spend)} sub={`${sum.count} linked`} />
          <Tile label={onlyTv ? 'MER' : 'ROAS'} value={ratio(sum.roas)} tone={sum.roas >= (onlyTv ? 0.5 : 1.5) ? 'good' : null} sub="revenue ÷ spend" />
          <Tile label="Revenue" value={money(sum.revenue)} />
          <Tile label={sum.cpo != null ? 'CPO' : 'Status'} value={sum.cpo != null ? money(sum.cpo) : sum.live ? 'Live' : 'Off air'} sub={sum.cpo != null ? 'TV orders' : null} />
        </div>
      )}

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-gray-800">Linked ads</h3>
          {!adding && data?.money !== false && (
            <button onClick={() => setAdding(true)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-50"><Plus size={14} /> Link ads</button>
          )}
        </div>
        {data?.links?.length ? (
          <ul className="space-y-2">{data.links.map(l => <LinkRow key={`${l.kind}|${l.ref}`} link={l} onRemove={unlink} />)}</ul>
        ) : (
          <div className="rounded-2xl border border-dashed border-gray-300 bg-white p-6 text-center">
            <TrendingUp size={20} className="mx-auto text-gray-300" />
            <p className="mt-2 text-sm text-gray-600">No ads linked yet</p>
            <p className="mt-1 text-xs text-gray-500">Link the Meta creatives or TV spots made from this script to see how it did.</p>
          </div>
        )}
      </section>

      {adding && (
        <section className="rounded-2xl border border-gray-200/70 bg-white p-3 shadow-sm dark:border-white/10">
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg bg-gray-100 p-0.5">
              {['meta', 'tv'].map(k => (
                <button key={k} onClick={() => { setKind(k); setFound(null); }}
                  className={clsx('inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition', kind === k ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700')}>
                  {k === 'meta' ? <Megaphone size={12} /> : <Tv size={12} />} {KIND[k].label}
                </button>
              ))}
            </div>
            <button onClick={() => { setAdding(false); setQ(''); setFound(null); }} className="ml-auto rounded-lg p-1 text-gray-400 hover:bg-gray-100" aria-label="Close search"><X size={15} /></button>
          </div>
          <div className="relative mt-2">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={kind === 'meta' ? 'Search creatives on Meta (name, product, campaign)…' : 'Search TV spots (title, code, production)…'}
              className="h-9 w-full rounded-xl border border-gray-200 bg-white pl-9 pr-3 text-sm outline-none focus:border-indigo-300 focus:ring-2 focus:ring-indigo-100" />
          </div>
          {kind === 'meta' && <p className="mt-1.5 text-[11px] text-gray-400">On Air shows Meta creatives live or started in the last 14 days.</p>}
          <div className="mt-2 max-h-80 overflow-y-auto">
            {searching && !found ? <div className="flex justify-center py-6"><Loader2 size={18} className="animate-spin text-gray-400" /></div>
              : found?.error ? <p className="py-4 text-center text-xs text-red-600">{found.error}</p>
              : found && found.connected === false ? <p className="py-4 text-center text-xs text-gray-500">AfterLife isn’t connected, so Meta results aren’t available.</p>
              : found?.results?.length ? (
                <ul className="divide-y divide-gray-100">
                  {found.results.map(r => {
                    const already = linked.has(`${r.kind}|${r.ref}`);
                    return (
                      <li key={`${r.kind}|${r.ref}`} className="flex items-center gap-3 py-2">
                        {r.thumb ? <img src={r.thumb} alt="" loading="lazy" className="h-9 w-9 shrink-0 rounded-lg object-cover" /> : <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-400">{r.kind === 'tv' ? <Tv size={14} /> : <Megaphone size={14} />}</span>}
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[13px] font-medium text-gray-800">{r.label}</div>
                          <div className="truncate text-[11px] text-gray-500">
                            {[r.kind === 'tv' ? r.ref : null, r.product, r.project_name || r.campaign].filter(Boolean).join(' · ')}
                            {r.same_production && <span className="ml-1 rounded-full bg-indigo-50 px-1.5 text-[10px] font-medium text-indigo-600">this production</span>}
                            {r.snapshot?.spend != null && <span className="ml-1">· {money(r.snapshot.spend)}</span>}
                            {r.live && <span className="ml-1 text-emerald-600">· live</span>}
                          </div>
                        </div>
                        <button onClick={() => link(r)} disabled={already || busyRef === r.ref}
                          className={clsx('inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition', already ? 'text-gray-400' : 'bg-indigo-50 text-indigo-600 hover:bg-indigo-100')}>
                          {busyRef === r.ref ? <Loader2 size={12} className="animate-spin" /> : <Link2 size={12} />} {already ? 'Linked' : 'Link'}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : <p className="py-4 text-center text-xs text-gray-500">{q ? 'Nothing matches.' : 'Type to search.'}</p>}
          </div>
        </section>
      )}
    </div>
  );
}

/** The results in a side sheet. Props: scriptId, open, onClose, title (the script's), onChanged(summary). */
export default function ResultsPanel({ scriptId, open, onClose, title, onChanged }) {
  return (
    <Sheet open={open} onClose={onClose} title="Results" subtitle={title} icon={TrendingUp}>
      {open && scriptId && <ResultsBody scriptId={scriptId} onChanged={onChanged} />}
    </Sheet>
  );
}
