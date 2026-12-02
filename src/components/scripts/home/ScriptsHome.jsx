import { useEffect, useMemo, useState } from 'react';
import { Plus, Search, X, MessageSquare, Layers, Scroll, RefreshCw, User, AlertCircle } from 'lucide-react';
import clsx from 'clsx';
import ScriptCard, { CardSkeleton } from './ScriptCard';
import { SCRIPT_STATUSES } from './status';
import { DEFAULT_FILTERS, filterCards, sortCards, groupCards, facets } from './homeFilters';

const PREFS_KEY = 'cp_scripts_home_filters';
function loadPrefs() {
  try { return { ...DEFAULT_FILTERS, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}'), q: '' }; } catch { return { ...DEFAULT_FILTERS }; }
}

function Select({ value, onChange, label, children, active }) {
  return (
    <label className="relative">
      <span className="sr-only">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}
        className={clsx('h-9 max-w-[11rem] cursor-pointer appearance-none truncate rounded-xl border bg-white pl-3 pr-7 text-xs font-medium outline-none transition focus:ring-2 focus:ring-indigo-200',
          active ? 'border-indigo-300 text-indigo-700' : 'border-gray-200 text-gray-600 hover:border-gray-300')}>
        {children}
      </select>
      <svg className="pointer-events-none absolute right-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-gray-400" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </label>
  );
}

/**
 * The Scripts home: every script as a card, with filters (status, product, production, owner, mine), sort and search,
 * optionally grouped by production.
 * Props: cards, loading, error, onOpen(id), onNew(), onInbox(), totalOpenComments, onAction(kind, card), onRefresh().
 */
export default function ScriptsHome({ cards = [], loading, error, onOpen, onNew, onInbox, totalOpenComments = 0, onAction, onRefresh }) {
  const [f, setF] = useState(loadPrefs);
  const set = (patch) => setF(prev => ({ ...prev, ...patch }));
  useEffect(() => {
    try { const { q: _q, ...keep } = f; localStorage.setItem(PREFS_KEY, JSON.stringify(keep)); } catch { /* storage off */ }
  }, [f]);

  const fac = useMemo(() => facets(cards), [cards]);
  const shown = useMemo(() => sortCards(filterCards(cards, f), f.sort), [cards, f]);
  const groups = useMemo(() => (f.group ? groupCards(shown) : null), [shown, f.group]);
  const filtered = f.q || f.product !== 'all' || f.production !== 'all' || f.owner !== 'all' || f.mine;
  const tabs = [{ key: 'all', label: 'All' }, ...SCRIPT_STATUSES, ...(fac.counts.archived ? [{ key: 'archived', label: 'Archived' }] : [])];

  const grid = (list) => (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
      {list.map(c => <ScriptCard key={c.id} card={c} onOpen={onOpen} onAction={onAction} />)}
    </div>
  );

  return (
    <div className="min-h-full bg-gray-50">
      <div className="mx-auto max-w-[1600px] px-4 pb-10 pt-5 sm:px-6">
        {/* Header */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight text-gray-900">
              <Scroll size={20} className="text-indigo-600" /> Scripts
              {!loading && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-500">{fac.counts.all}</span>}
            </h1>
            <p className="mt-0.5 text-sm text-gray-500">From the first draft to the shoot day — and how it did on air.</p>
          </div>
          <button onClick={onInbox}
            className={clsx('inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-sm font-medium transition',
              totalOpenComments > 0 ? 'border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50')}
            title="See and resolve open comments across scripts" aria-label="Open comments inbox">
            <MessageSquare size={15} /> {totalOpenComments > 0 ? totalOpenComments : <span className="hidden sm:inline">Comments</span>}
          </button>
          <button onClick={onNew} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-700" aria-label="Create new script">
            <Plus size={16} /> New script
          </button>
        </div>

        {/* Status tabs */}
        <div className="-mx-4 mt-5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <div className="inline-flex gap-1 rounded-xl border border-gray-200/70 bg-white p-1 shadow-sm dark:border-white/10" role="tablist" aria-label="Status">
            {tabs.map(t => (
              <button key={t.key} role="tab" aria-selected={f.status === t.key} onClick={() => set({ status: t.key })}
                className={clsx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition',
                  f.status === t.key ? 'bg-gray-900 text-white shadow-sm' : 'text-gray-600 hover:bg-gray-100')}>
                {t.dot && <span className={clsx('h-1.5 w-1.5 rounded-full', t.dot)} />}
                {t.label}
                <span className={clsx('tabular-nums', f.status === t.key ? 'text-white/70' : 'text-gray-400')}>{fac.counts[t.key] ?? 0}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Search + filters */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1 sm:max-w-sm">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={f.q} onChange={(e) => set({ q: e.target.value })} placeholder="Search title, product, production, owner…"
              className="h-9 w-full rounded-xl border border-gray-200 bg-white pl-9 pr-8 text-sm outline-none transition placeholder:text-gray-400 focus:border-indigo-300 focus:ring-2 focus:ring-indigo-100"
              aria-label="Search scripts" />
            {f.q && <button onClick={() => set({ q: '' })} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-gray-400 hover:text-gray-600" aria-label="Clear search"><X size={14} /></button>}
          </div>
          <Select label="Product" value={f.product} onChange={(v) => set({ product: v })} active={f.product !== 'all'}>
            <option value="all">All products</option>
            {fac.products.map(p => <option key={p} value={p}>{p}</option>)}
          </Select>
          <Select label="Production" value={f.production} onChange={(v) => set({ production: v })} active={f.production !== 'all'}>
            <option value="all">All productions</option>
            <option value="none">No production</option>
            {fac.productions.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
          <Select label="Owner" value={f.owner} onChange={(v) => set({ owner: v })} active={f.owner !== 'all'}>
            <option value="all">Anyone</option>
            {fac.owners.map(o => <option key={o} value={o}>{o}</option>)}
          </Select>
          <button onClick={() => set({ mine: !f.mine })} aria-pressed={f.mine}
            className={clsx('inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition',
              f.mine ? 'border-indigo-300 bg-indigo-50 text-indigo-700' : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300')}>
            <User size={13} /> Mine
          </button>
          <div className="ml-auto flex items-center gap-2">
            <Select label="Sort" value={f.sort} onChange={(v) => set({ sort: v })}>
              <option value="updated">Last edited</option>
              <option value="created">Newest</option>
              <option value="title">Title A–Z</option>
            </Select>
            <button onClick={() => set({ group: !f.group })} aria-pressed={f.group} title="Group by production"
              className={clsx('inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition',
                f.group ? 'border-indigo-300 bg-indigo-50 text-indigo-700' : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300')}>
              <Layers size={13} /> <span className="hidden sm:inline">By production</span>
            </button>
          </div>
        </div>

        {filtered && !loading && (
          <div className="mt-2 flex items-center gap-2 text-xs text-gray-500">
            {shown.length} of {cards.length}
            <button onClick={() => set({ q: '', product: 'all', production: 'all', owner: 'all', mine: false })} className="font-medium text-indigo-600 hover:underline">Clear filters</button>
          </div>
        )}

        {/* Body */}
        <div className="mt-5">
          {error && !loading && !cards.length ? (
            <div className="mx-auto max-w-md rounded-2xl border border-gray-200/70 bg-white p-8 text-center shadow-sm dark:border-white/10">
              <AlertCircle size={22} className="mx-auto text-red-500" />
              <p className="mt-2 text-sm font-medium text-gray-800">Couldn’t load the scripts</p>
              <p className="mt-1 text-xs text-gray-500">{error}</p>
              <button onClick={onRefresh} className="mt-4 inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50"><RefreshCw size={14} /> Try again</button>
            </div>
          ) : loading ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {Array.from({ length: 8 }, (_, i) => <CardSkeleton key={i} />)}
            </div>
          ) : !cards.length ? (
            <div className="mx-auto max-w-md rounded-2xl border border-dashed border-gray-300 bg-white p-10 text-center">
              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600"><Scroll size={22} /></span>
              <p className="mt-3 text-sm font-semibold text-gray-800">No scripts yet</p>
              <p className="mt-1 text-sm text-gray-500">Write one, paste one or import a PDF — the storyboard follows.</p>
              <button onClick={onNew} className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white shadow-sm hover:bg-indigo-700"><Plus size={15} /> New script</button>
            </div>
          ) : !shown.length ? (
            <div className="py-16 text-center">
              <Search size={22} className="mx-auto text-gray-300" />
              <p className="mt-2 text-sm text-gray-500">No scripts match{f.q ? ` “${f.q}”` : ' these filters'}.</p>
            </div>
          ) : groups ? (
            <div className="space-y-8">
              {groups.map(g => (
                <section key={g.id || 'none'}>
                  <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-gray-700">
                    {g.name}
                    {g.id && g.name !== g.id && <span className="font-mono text-[11px] font-normal text-gray-400">{g.id}</span>}
                    <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-500">{g.cards.length}</span>
                  </h2>
                  {grid(g.cards)}
                </section>
              ))}
            </div>
          ) : grid(shown)}
        </div>
      </div>
    </div>
  );
}
