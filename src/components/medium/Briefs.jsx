import { useEffect, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { LANE_LABEL, MOVE_INFO, MOVE_LABEL, READY_ORDER, readiness } from './util';
import { BriefRow } from './BriefItems';

const FORMATS = [['', 'All'], ['video', '🎬 Video'], ['design', '🎨 Design']];
const FORMAT_KEY = 'cp_medium_briefs_format';
const FILTER_KEY = 'cp_medium_briefs_filters';   // this tab only (sessionStorage): survives opening a brief or a reload, not a new day
const isFormat = (b, f) => !f || (f === 'design' ? b.format === 'design' : b.format !== 'design');

const VIEWS = [
  ['waiting', 'Waiting for you', ['PENDING_REVIEW']],
  ['writing', 'Being written', ['QUEUED', 'WRITING']],
  ['approved', 'Approved', ['APPROVED', 'SUBMITTED']],
  ['archive', 'Not used', ['REJECTED', 'DROPPED', 'ERROR']],
  ['all', 'Everything', null],
];
const NOUN = { waiting: 'briefs waiting for you', writing: 'briefs being written', approved: 'approved briefs', archive: 'unused briefs', all: 'briefs' };
const inView = (b, view) => { const st = VIEWS.find(v => v[0] === view)?.[2]; return !st || st.includes(b.status); };

/** The dropdown filters: what a brief is filed under for each. */
const MAKER = { autopilot: 'Autopilot', holiday: 'Holiday plan', mass: 'Mass production' };
const CHECK_LABEL = { ready: 'Ready to approve', almost: 'Almost there', work: 'Needs work', fix: 'Needs a fix', unchecked: 'Not checked yet' };
const DIMS = {
  product: { label: 'Product', all: 'All products', of: (b) => String(b.product || '').trim() || '—', name: (v) => (v === '—' ? 'No product' : v) },
  move: { label: 'Type', all: 'All types', of: (b) => b.move || 'OTHER', name: (v) => (MOVE_INFO[v] ? `${MOVE_INFO[v][0]} ${MOVE_LABEL[v]}` : 'Other') },
  maker: { label: 'Made by', all: 'Anyone', of: (b) => MAKER[b.source] || String(b.author || '').trim() || 'Medium', name: (v) => v },   // the person (their own ideas too), or the robot that wrote it
  lane: { label: 'Lane', all: 'All lanes', of: (b) => b.lane || 'Particle', name: (v) => LANE_LABEL[v] || v },
  check: { label: 'Captain’s check', all: 'Any result', of: (b) => readiness(b)?.key || '', name: (v) => CHECK_LABEL[v] || v, only: ['waiting'] },
};

/** When it was made: presets in local time, or two dates. */
const DATES = [['', 'Any time'], ['today', 'Today'], ['yesterday', 'Yesterday'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['month', 'This month'], ['last_month', 'Last month'], ['custom', 'Pick dates…']];
const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
function dateRange(f) {
  const now = new Date(); const today = dayStart(now); const DAY = 864e5;
  switch (f.date) {
    case 'today': return [today, null];
    case 'yesterday': return [new Date(today - DAY), today];
    case '7d': return [new Date(today - 6 * DAY), null];
    case '30d': return [new Date(today - 29 * DAY), null];
    case 'month': return [new Date(now.getFullYear(), now.getMonth(), 1), null];
    case 'last_month': return [new Date(now.getFullYear(), now.getMonth() - 1, 1), new Date(now.getFullYear(), now.getMonth(), 1)];
    case 'custom': {
      const from = f.from ? new Date(`${f.from}T00:00:00`) : null;
      const to = f.to ? new Date(new Date(`${f.to}T00:00:00`).getTime() + DAY) : null;   // "to" includes that whole day
      return [from, to];
    }
    default: return [null, null];
  }
}
const shortDate = (s) => (s ? new Date(`${s}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '');

const SORTS = [['new', 'Newest first'], ['old', 'Oldest first'], ['ready', 'Readiest first'], ['product', 'Product A–Z']];
const EMPTY = { product: '', move: '', maker: '', lane: '', check: '', date: '', from: '', to: '', sort: 'new' };

/** Every brief: a view, video or design, then filter by product, type, who made it, lane, Captain's check and when it was made. */
export default function Briefs({ briefs, onOpen }) {
  const [view, setView] = useState('waiting');
  const [q, setQ] = useState('');
  const [format, setFormatState] = useState(() => { try { const v = localStorage.getItem(FORMAT_KEY) || ''; return FORMATS.some(([k]) => k === v) ? v : ''; } catch { return ''; } });
  const setFormat = (v) => { setFormatState(v); try { localStorage.setItem(FORMAT_KEY, v); } catch { /* private window */ } };
  const [f, setF] = useState(() => { try { return { ...EMPTY, ...JSON.parse(sessionStorage.getItem(FILTER_KEY) || '{}') }; } catch { return EMPTY; } });
  useEffect(() => { try { sessionStorage.setItem(FILTER_KEY, JSON.stringify(f)); } catch { /* private window */ } }, [f]);
  const set = (k, v) => setF(prev => ({ ...prev, [k]: v }));

  const all = briefs || [];
  // a dropdown with only one possible answer (e.g. every brief is in the Particle lane) isn't shown — unless it's set
  const spread = useMemo(() => Object.fromEntries(Object.entries(DIMS).map(([k, d]) => [k, new Set(all.map(d.of)).size])), [all]);
  const dims = Object.entries(DIMS).filter(([k, d]) => (!d.only || d.only.includes(view)) && (spread[k] > 1 || f[k]));
  const [from, to] = useMemo(() => dateRange(f), [f]);
  const needle = q.trim().toLowerCase();
  // does a brief pass every filter — leaving one out (for that dropdown's own counts)
  const passes = (b, skip) => (skip === 'format' || isFormat(b, format))
    && (skip === 'date' || ((!from || new Date(b.created_at) >= from) && (!to || new Date(b.created_at) < to)))
    && dims.every(([k, d]) => k === skip || !f[k] || d.of(b) === f[k])
    && (!needle || [b.hook, b.ticket_name, b.product, b.why, b.author, b.note, b.req_headline].some(x => String(x || '').toLowerCase().includes(needle)));

  // the view counts follow every filter, so "Waiting for you · 12" means 12 of what you're looking at
  const counts = Object.fromEntries(VIEWS.map(([k]) => [k, all.filter(b => inView(b, k) && passes(b)).length]));
  const formatCounts = Object.fromEntries(FORMATS.map(([k]) => [k, all.filter(b => inView(b, view) && passes(b, 'format') && isFormat(b, k)).length]));
  // each dropdown lists what's there, with how many — counted with the other filters on, so you never pick a dead end
  const options = Object.fromEntries(dims.map(([k, d]) => {
    const n = new Map();
    for (const b of all) if (inView(b, view) && passes(b, k)) n.set(d.of(b), (n.get(d.of(b)) || 0) + 1);
    if (f[k] && !n.has(f[k])) n.set(f[k], 0);   // the chosen one stays listed even at 0
    return [k, [...n.entries()].filter(([v]) => v !== '').sort((a, b) => (k === 'check' ? (READY_ORDER[a[0]] ?? 9) - (READY_ORDER[b[0]] ?? 9) : b[1] - a[1] || String(d.name(a[0])).localeCompare(d.name(b[0]))))];
  }));

  const list = useMemo(() => {
    const out = all.filter(b => inView(b, view) && passes(b));
    const t = (b) => new Date(b.created_at).getTime();
    if (f.sort === 'old') out.sort((a, b) => t(a) - t(b));
    else if (f.sort === 'ready') out.sort((a, b) => (READY_ORDER[readiness(a)?.key] ?? 9) - (READY_ORDER[readiness(b)?.key] ?? 9) || t(b) - t(a));
    else if (f.sort === 'product') out.sort((a, b) => String(a.product || '~').localeCompare(String(b.product || '~')) || t(b) - t(a));
    else out.sort((a, b) => t(b) - t(a));
    return out;
  }, [all, view, f, format, needle, from, to]);   // eslint-disable-line react-hooks/exhaustive-deps

  // what's on, in words, each with its own ×
  const active = [
    ...dims.filter(([k]) => f[k]).map(([k, d]) => ({ key: k, text: `${d.label}: ${d.name(f[k])}`, clear: () => set(k, '') })),
    ...(f.date && (f.date !== 'custom' || f.from || f.to) ? [{ key: 'date', text: `Made: ${f.date === 'custom' ? [f.from ? `from ${shortDate(f.from)}` : '', f.to ? `to ${shortDate(f.to)}` : ''].filter(Boolean).join(' ') : DATES.find(([k]) => k === f.date)[1]}`, clear: () => setF(p => ({ ...p, date: '', from: '', to: '' })) }] : []),
    ...(needle ? [{ key: 'q', text: `“${q.trim()}”`, clear: () => setQ('') }] : []),
  ];
  const clearAll = () => { setF(prev => ({ ...EMPTY, sort: prev.sort })); setQ(''); };
  const inViewTotal = all.filter(b => inView(b, view) && isFormat(b, format)).length;

  return (
    <div className="trk-glass rounded-3xl p-4 sm:p-6">
      <div className="flex flex-wrap items-center gap-3">
        <div className="trk-seg overflow-x-auto max-w-full">
          {VIEWS.map(([k, label]) => <button key={k} type="button" className={view === k ? 'on' : ''} onClick={() => setView(k)}>{label}{counts[k] ? ` · ${counts[k]}` : ''}</button>)}
        </div>
        <div className="trk-seg ml-auto" role="group" aria-label="Video or design">
          {FORMATS.map(([k, label]) => <button key={k || 'all'} type="button" aria-pressed={format === k} className={format === k ? 'on' : ''} onClick={() => setFormat(k)}>{label}{k && formatCounts[k] ? ` · ${formatCounts[k]}` : ''}</button>)}
        </div>
      </div>

      <div className="md-filters mt-3">
        <label className="relative md-filter-search"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 trk-dim" /><input className="trk-input !pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search hooks, products, names…" aria-label="Search briefs" /></label>
        {dims.map(([k, d]) => (
          <select key={k} className={`trk-input md-filter${f[k] ? ' on' : ''}`} value={f[k]} onChange={(e) => set(k, e.target.value)} aria-label={d.label} title={d.label}>
            <option value="">{d.all}</option>
            {options[k].map(([v, n]) => <option key={v} value={v}>{d.name(v)} · {n}</option>)}
          </select>
        ))}
        <select className={`trk-input md-filter${f.date ? ' on' : ''}`} value={f.date} onChange={(e) => set('date', e.target.value)} aria-label="Made when" title="When it was made">
          {DATES.map(([k, label]) => <option key={k || 'any'} value={k}>{k ? label : 'Made any time'}</option>)}
        </select>
        {f.date === 'custom' && (
          <span className="md-filter-dates">
            <input type="date" className="trk-input" value={f.from} max={f.to || undefined} onChange={(e) => set('from', e.target.value)} aria-label="Made from" />
            <span className="trk-dim">to</span>
            <input type="date" className="trk-input" value={f.to} min={f.from || undefined} onChange={(e) => set('to', e.target.value)} aria-label="Made until" />
          </span>
        )}
        <select className="trk-input md-filter md-filter-sort" value={f.sort} onChange={(e) => set('sort', e.target.value)} aria-label="Sort">
          {SORTS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
      </div>

      {active.length > 0 && (
        <div className="md-active mt-2">
          <span className="trk-muted">Showing <b style={{ color: 'var(--trk-text)' }}>{list.length}</b> of {inViewTotal} {NOUN[view]}</span>
          {active.map(a => <button key={a.key} type="button" className="md-active-chip" onClick={a.clear} title="Remove this filter">{a.text}<X size={12} aria-hidden /></button>)}
          {active.length > 1 && <button type="button" className="md-active-clear" onClick={clearAll}>Clear all</button>}
        </div>
      )}

      <div className="mt-3">
        {list.length ? list.map(b => <BriefRow key={b.id} b={b} ahead={b.status === 'QUEUED' ? all.filter(x => ['QUEUED', 'WRITING'].includes(x.status) && new Date(x.created_at) < new Date(b.created_at)).length : 0} onOpen={() => onOpen(b.id)} />)
          : <div className="md-empty"><div className="md-emoji" aria-hidden>🔍</div><div className="mt-2 font-semibold">Nothing here</div><div className="md-sub mt-1">{active.length || format ? <>None of the {NOUN[view]} match these filters. <button type="button" className="underline" onClick={clearAll}>Clear the filters</button>{format ? ` or switch to ${format === 'video' ? 'Design' : 'Video'}` : ''}.</> : 'Briefs show up here as soon as Medium writes them.'}</div></div>}
      </div>
    </div>
  );
}
