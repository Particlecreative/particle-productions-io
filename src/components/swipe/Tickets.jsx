import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, Loader2, RefreshCw, Inbox, Link2, Search, LayoutGrid, Table2, ChevronDown, X } from 'lucide-react';
import { swipeApi } from '../../lib/swipeService';
import { useSwipeNav } from './nav';

/** Where a ticket lands, in one line: "MEDIA-Products-2026 › Face Cream" or "Swipe Inbox". */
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

// ── looks: every product gets its own little colour story, all from the Particle palette ──
const PALETTES = [
  { bg: 'linear-gradient(135deg,#030B2E,#0d1a5c)', ads: ['#0808F8', '#F2F2F0', '#030B2E'], ink: ['#fff', '#030B2E', '#fff'], bar: ['#F5EDA0', '#0808F8', '#0808F8'] },
  { bg: 'linear-gradient(135deg,#0808F8,#4a55ff)', ads: ['#F2F2F0', '#030B2E', '#ffffff'], ink: ['#030B2E', '#fff', '#0808F8'], bar: ['#0808F8', '#F5EDA0', '#030B2E'] },
  { bg: 'linear-gradient(135deg,#E9E9E6,#cfd0d6)', ads: ['#030B2E', '#0808F8', '#F2F2F0'], ink: ['#fff', '#fff', '#030B2E'], bar: ['#0808F8', '#F2F2F0', '#E2483D'] },
  { bg: 'linear-gradient(135deg,#1b2038,#3a2f5c)', ads: ['#F5EDA0', '#F2F2F0', '#0808F8'], ink: ['#030B2E', '#030B2E', '#fff'], bar: ['#030B2E', '#E2483D', '#F5EDA0'] },
  { bg: 'linear-gradient(135deg,#F5EDA0,#efe07a)', ads: ['#030B2E', '#ffffff', '#0808F8'], ink: ['#F5EDA0', '#030B2E', '#fff'], bar: ['#F5EDA0', '#0808F8', '#F5EDA0'] },
];
const hash = (s) => { let h = 0; for (const c of String(s || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
const palette = (key) => PALETTES[hash(key) % PALETTES.length];
const AVATAR = ['#0808F8', '#030B2E', '#E2483D', '#1f9d62', '#7a4cff', '#c26a00'];
const initials = (n) => String(n || '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';

function dueOf(deadline) {
  if (!deadline) return null;
  const d = new Date(`${deadline}T12:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  const days = Math.round((d - new Date(`${new Date().toDateString()} 12:00`)) / 86400000);
  if (days < 0) return { text: `Overdue ${-days}d`, cls: 'late', days };
  if (days === 0) return { text: 'Due today', cls: 'late', days };
  if (days <= 6) return { text: `Due in ${days}d`, cls: 'soon', days };
  return { text: `Due ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`, cls: '', days };
}
const sourceOf = (t) => (t.group === 'Form Requests' ? 'Form Requests' : t.status || t.group || '—');
const designerOf = (t) => t.designer?.names?.[0] || '';
const conceptOf = (t) => t.destination?.parts?.concept || t.destination?.concept || t.name;
const productOf = (t) => (t.products || []).join(' + ') || '—';
const confOf = (t) => (t.destination?.route && !t.destination.route.inbox ? t.destination.route.confidence || 0 : 0);
const copiesOf = (t) => t.destination?.variants || t.versions || 1;

/** Three little ads — 1:1, 4:5, 9:16 — in the product's colours, with the concept as the headline. */
function Cover({ t }) {
  const p = palette(productOf(t));
  const sizes = [[78, 78, 9], [70, 88, 9], [56, 100, 8]];
  const words = conceptOf(t).split(/\s+/).slice(0, 4).join(' ');
  const d = t.destination;
  return (
    <div className="sw-cover" style={{ background: p.bg }}>
      <div className="tag">
        {t.lane && t.lane !== 'Particle' && <span>{t.lane}</span>}
        <span>{sourceOf(t)}</span>
      </div>
      {d?.route && !d.route.inbox && <div className="conf"><Ring value={confOf(t)} /></div>}
      {sizes.map(([w, h, fs], i) => (
        <div key={i} className="ad" style={{ width: w, height: h, background: p.ads[i], transform: `rotate(${[-3, 1.5, 4][i]}deg) translateY(${[4, 0, -2][i]}px)` }}>
          <i style={{ fontSize: fs, color: p.ink[i] }}>{words}</i>
          <s style={{ background: p.bar[i] }} />
        </div>
      ))}
    </div>
  );
}
function Ring({ value }) {
  const pct = Math.round((value || 0) * 100);
  return <span className={`sw-ring ${pct < 80 ? 'low' : ''}`} style={{ '--p': pct }} title={`Placement confidence ${pct}%`}>{pct}</span>;
}
function Avatar({ name }) {
  if (!name) return <span className="sw-avatar" style={{ background: 'var(--sw-line)', color: 'var(--sw-muted)' }} title="No designer yet">—</span>;
  return <span className="sw-avatar" style={{ background: AVATAR[hash(name) % AVATAR.length] }} title={name}>{initials(name)}</span>;
}

/** A pill that opens a checklist (Product, Designer, Source …). */
function Multi({ label, options, value, onChange }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);
  const on = value.length > 0;
  return (
    <div className="relative" ref={ref}>
      <button type="button" className={`sw-pill ${on ? 'on' : ''}`} onClick={() => setOpen(o => !o)} aria-expanded={open}>
        {label}{on ? `: ${value.length === 1 ? value[0] : value.length}` : ''} <ChevronDown size={13} />
      </button>
      {open && (
        <div className="sw-pop" role="listbox" aria-label={label}>
          {options.map(([v, n]) => (
            <label key={v}>
              <input type="checkbox" checked={value.includes(v)} onChange={() => onChange(value.includes(v) ? value.filter(x => x !== v) : [...value, v])} />
              <span className="flex-1 truncate">{v}</span><span className="sw-note text-[11px]">{n}</span>
            </label>
          ))}
          {!options.length && <div className="sw-note px-2 py-1">Nothing to pick</div>}
        </div>
      )}
    </div>
  );
}

const store = { get: (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window */ } } };
const SORTS = { newest: 'Newest', deadline: 'Deadline', product: 'Product', confidence: 'Lowest confidence' };
const GROUPS = { none: 'No grouping', product: 'By product', page: 'By Figma page', designer: 'By designer', source: 'By source' };
const DUE = ['Overdue', 'This week', 'Later', 'No date'];
const NO_FILTERS = { source: [], product: [], designer: [], lane: [], due: [], where: [] };

/** /swipe — every ticket Swipe can work on: cards or a table, with filters. Paste a link for anything else. */
export default function Tickets({ overview }) {
  const go = useSwipeNav();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState(() => store.get('sw_view', 'cards'));
  const [group, setGroup] = useState(() => store.get('sw_group', 'none'));
  const [sort, setSort] = useState(() => store.get('sw_sort', 'newest'));
  const [q, setQ] = useState('');
  const [f, setF] = useState(NO_FILTERS);
  const [link, setLink] = useState('');
  const [linkError, setLinkError] = useState('');
  const [tsort, setTsort] = useState(null);
  useEffect(() => store.set('sw_view', view), [view]);
  useEffect(() => store.set('sw_group', group), [group]);
  useEffect(() => store.set('sw_sort', sort), [sort]);

  const load = () => { setLoading(true); swipeApi.tickets().then(d => { setData(d); setError(null); }).catch(setError).finally(() => setLoading(false)); };
  useEffect(load, []);
  const open = (t) => go(`/swipe/t/${t.id}`, { state: { row: t } });
  const openLink = (e) => {
    e?.preventDefault();
    const id = itemIdFrom(link);
    if (!id) { setLinkError('That isn’t a Monday ticket link — copy it from the ticket (…/pulses/123…)'); return; }
    setLinkError(''); go(`/swipe/t/${id}`);
  };

  const all = useMemo(() => data?.items || [], [data]);
  const dueBucket = (t) => { const d = dueOf(t.deadline); return !d ? 'No date' : d.days < 0 ? 'Overdue' : d.days <= 6 ? 'This week' : 'Later'; };
  const opts = useMemo(() => {
    const count = (fn) => { const m = new Map(); for (const t of all) for (const v of [].concat(fn(t))) if (v) m.set(v, (m.get(v) || 0) + 1); return [...m.entries()].sort((a, b) => b[1] - a[1]); };
    return {
      source: count(sourceOf), product: count(t => (t.products?.length ? t.products : ['—'])), designer: count(t => designerOf(t) || 'No designer'),
      lane: count(t => t.lane || 'Particle'), due: DUE.map(d => [d, all.filter(t => dueBucket(t) === d).length]).filter(x => x[1]),
      where: [['Has a page', all.filter(t => !t.destination?.route?.inbox).length], ['Inbox', all.filter(t => t.destination?.route?.inbox).length]].filter(x => x[1]),
    };
  }, [all]);

  const rows = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    let r = all.filter(t => {
      if (words.length) { const hay = `${t.name} ${conceptOf(t)} ${productOf(t)} ${designerOf(t)} ${destLine(t.destination)}`.toLowerCase(); if (!words.every(w => hay.includes(w))) return false; }
      if (f.source.length && !f.source.includes(sourceOf(t))) return false;
      if (f.product.length && !(t.products?.length ? t.products : ['—']).some(p => f.product.includes(p))) return false;
      if (f.designer.length && !f.designer.includes(designerOf(t) || 'No designer')) return false;
      if (f.lane.length && !f.lane.includes(t.lane || 'Particle')) return false;
      if (f.due.length && !f.due.includes(dueBucket(t))) return false;
      if (f.where.length && !f.where.includes(t.destination?.route?.inbox ? 'Inbox' : 'Has a page')) return false;
      return true;
    });
    if (sort === 'deadline') r = [...r].sort((a, b) => String(a.deadline || '9999').localeCompare(String(b.deadline || '9999')));
    if (sort === 'product') r = [...r].sort((a, b) => productOf(a).localeCompare(productOf(b)));
    if (sort === 'confidence') r = [...r].sort((a, b) => confOf(a) - confOf(b));
    return r;
  }, [all, q, f, sort]);

  const groups = useMemo(() => {
    if (group === 'none') return [['', rows]];
    const key = { product: productOf, page: t => (t.destination?.route?.inbox ? 'Swipe Inbox' : t.destination?.route?.page_label || '—'), designer: t => designerOf(t) || 'No designer', source: sourceOf }[group] || productOf;
    const m = new Map();
    for (const t of rows) m.set(key(t), [...(m.get(key(t)) || []), t]);
    return [...m.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [rows, group]);

  const tableRows = useMemo(() => {
    if (!tsort) return rows;
    const get = { concept: conceptOf, product: productOf, designer: designerOf, source: sourceOf, deadline: t => t.deadline || '9999', page: t => destLine(t.destination), conf: confOf, copies: copiesOf }[tsort.k];
    return [...rows].sort((a, b) => { const x = get(a); const y = get(b); return (typeof x === 'number' ? x - y : String(x).localeCompare(String(y))) * tsort.dir; });
  }, [rows, tsort]);
  const th = (k, label) => <th onClick={() => setTsort(s => ({ k, dir: s?.k === k ? -s.dir : 1 }))} aria-sort={tsort?.k === k ? (tsort.dir > 0 ? 'ascending' : 'descending') : 'none'}>{label}{tsort?.k === k ? (tsort.dir > 0 ? ' ↑' : ' ↓') : ''}</th>;

  const active = Object.values(f).some(v => v.length) || !!q;
  const only = (k, v) => setF(x => ({ ...NO_FILTERS, [k]: x[k].length === v.length && v.every(y => x[k].includes(y)) ? [] : v }));
  const quick = data ? [
    ['All tickets', () => setF(NO_FILTERS), all.length, !Object.values(f).some(v => v.length)],
    ...opts.source.slice(0, 3).map(([s, n]) => [s, () => only('source', [s]), n, f.source.length === 1 && f.source[0] === s]),
    ['No designer yet', () => only('designer', ['No designer']), all.filter(t => !designerOf(t)).length, f.designer.length === 1 && f.designer[0] === 'No designer'],
    ['Due this week', () => only('due', ['Overdue', 'This week']), all.filter(t => ['Overdue', 'This week'].includes(dueBucket(t))).length, f.due.length === 2],
  ] : [];

  return (
    <div className="flex flex-col gap-4">
      <form className="sw-search !rounded-xl !py-2" onSubmit={openLink}>
        <Link2 size={16} style={{ color: 'var(--sw-muted)' }} />
        <input value={link} onChange={e => { setLink(e.target.value); setLinkError(''); }} placeholder="Paste a Monday ticket link — any Design ticket, wherever it is" aria-label="Monday ticket link" />
        <button type="submit" className="sw-btn small" disabled={!link.trim()}>Open</button>
      </form>
      {linkError && <div className="text-[13px] -mt-2" style={{ color: 'var(--sw-kill)' }}>{linkError}</div>}

      {data && (
        <div className="sw-stats">
          {quick.map(([label, fn, n, on]) => <button key={label} type="button" className={`sw-stat ${on ? 'on' : ''}`} onClick={fn}><b>{n}</b><span>{label}</span></button>)}
        </div>
      )}

      <div className="sw-bar">
        <label className="sw-search"><Search size={15} style={{ color: 'var(--sw-muted)' }} /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search concept, product, designer, page…" aria-label="Search tickets" />{q && <button type="button" onClick={() => setQ('')} aria-label="Clear search"><X size={14} /></button>}</label>
        <Multi label="Product" options={opts.product} value={f.product} onChange={v => setF({ ...f, product: v })} />
        <Multi label="Designer" options={opts.designer} value={f.designer} onChange={v => setF({ ...f, designer: v })} />
        <Multi label="Source" options={opts.source} value={f.source} onChange={v => setF({ ...f, source: v })} />
        <Multi label="Deadline" options={opts.due} value={f.due} onChange={v => setF({ ...f, due: v })} />
        {opts.lane.length > 1 && <Multi label="Lane" options={opts.lane} value={f.lane} onChange={v => setF({ ...f, lane: v })} />}
        <Multi label="Lands" options={opts.where} value={f.where} onChange={v => setF({ ...f, where: v })} />
        <span className="flex-1" />
        <select className="sw-pill !pr-2" value={group} onChange={e => setGroup(e.target.value)} aria-label="Group">{Object.entries(GROUPS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select className="sw-pill !pr-2" value={sort} onChange={e => setSort(e.target.value)} aria-label="Sort">{Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <div className="sw-seg" role="group" aria-label="View">
          <button type="button" className={view === 'cards' ? 'on' : ''} onClick={() => setView('cards')} aria-pressed={view === 'cards'}><LayoutGrid size={14} /> Cards</button>
          <button type="button" className={view === 'table' ? 'on' : ''} onClick={() => setView('table')} aria-pressed={view === 'table'}><Table2 size={14} /> Table</button>
        </div>
        <button type="button" className="sw-pill" onClick={load} disabled={loading} title="Read the board again" aria-label="Refresh">{loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}</button>
      </div>

      {data && (
        <div className="flex flex-wrap items-center gap-2 text-[13px]" style={{ color: 'var(--sw-muted)' }}>
          <span><b style={{ color: 'var(--sw-text)' }}>{rows.length}</b> of {data.total ?? all.length} tickets · Particle · Meta work in {[...(data.groups || []), ...(data.statuses || [])].join(', ')}</span>
          {active && <button type="button" className="sw-pill !py-1 !text-[12px]" onClick={() => { setQ(''); setF(NO_FILTERS); }}><X size={12} /> Clear filters</button>}
          {data.missing_trigger?.length > 0 && <span className="inline-flex items-center gap-1"><AlertTriangle size={12} /> No “{data.missing_trigger.join('” / “')}” status yet</span>}
        </div>
      )}
      {overview?.structure && !overview.structure.version && <div className="sw-panel px-4 py-3 text-[13px] sw-warn" style={{ border: 0 }}>Swipe hasn’t read the MEDIA files yet, so it can’t place tickets. Run the first crawl from the backpanel.</div>}
      {error && <div className="sw-panel p-4 text-sm" style={{ color: 'var(--sw-kill)' }}>{error.message}</div>}
      {!data && !error && <div className="sw-cards">{[0, 1, 2, 3, 4, 5].map(i => <div key={i} className="sw-card" style={{ height: 290, opacity: 0.5 }}><div className="sw-cover" style={{ background: 'var(--sw-card)' }} /></div>)}</div>}
      {data && !rows.length && <div className="sw-panel p-10 text-center sw-note"><Inbox size={22} className="inline mb-2" /><br />No tickets match{active ? ' — try clearing a filter' : ''}.</div>}

      {data && rows.length > 0 && view === 'cards' && groups.map(([name, list]) => (
        <section key={name || 'all'}>
          {name && <div className="sw-group-h"><h3>{name}</h3><span className="sw-note">{list.length}</span></div>}
          <div className="sw-cards">
            {list.map(t => {
              const d = t.destination;
              const due = dueOf(t.deadline);
              return (
                <button key={t.id} type="button" className="sw-card" style={{ viewTransitionName: `sw-t-${t.id}` }} onClick={() => open(t)}>
                  <Cover t={t} />
                  <div className="sw-card-body">
                    <div className="sw-card-sub">{productOf(t)}{t.campaigns?.length ? ` · ${t.campaigns[0]}` : ''}</div>
                    <div className="sw-card-title">{conceptOf(t)}</div>
                    <div className={`sw-dest ${d?.route?.inbox ? 'inbox' : ''}`}>
                      {d?.route?.inbox ? <AlertTriangle size={12} className="flex-none" /> : <ArrowRight size={12} className="flex-none" />}
                      <span>{d?.route?.inbox ? 'Swipe Inbox — pick a page' : d?.route ? `${d.route.page_label} · ${String(d.route.file_name || '').replace(/^MEDIA-/, '')}` : destLine(d)}</span>
                    </div>
                    <div className="sw-card-foot">
                      <Avatar name={designerOf(t)} />
                      <span className="truncate">{designerOf(t) || 'No designer'}</span>
                      <span className="flex-none">· {copiesOf(t)} cop{copiesOf(t) === 1 ? 'y' : 'ies'}</span>
                      {due && <span className={`sw-due ${due.cls} ml-auto flex-none`}>{due.text}</span>}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      ))}

      {data && rows.length > 0 && view === 'table' && (
        <div className="sw-panel overflow-auto" style={{ maxHeight: 'calc(100vh - 340px)' }}>
          <table className="sw-grid-table">
            <thead><tr>{th('concept', 'Concept')}{th('product', 'Product')}{th('source', 'Source')}{th('designer', 'Designer')}{th('copies', 'Copies')}{th('deadline', 'Deadline')}{th('page', 'Lands on')}{th('conf', 'Fit')}</tr></thead>
            <tbody>
              {tableRows.map(t => {
                const d = t.destination;
                const due = dueOf(t.deadline);
                return (
                  <tr key={t.id} onClick={() => open(t)} tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') open(t); }}>
                    <td className="font-semibold max-w-[320px] truncate" title={t.name}>{t.lane && t.lane !== 'Particle' && <span className="sw-chip mr-1.5">{t.lane}</span>}{conceptOf(t)}</td>
                    <td className="whitespace-nowrap">{productOf(t)}</td>
                    <td className="whitespace-nowrap sw-note">{sourceOf(t)}</td>
                    <td className="whitespace-nowrap"><span className="inline-flex items-center gap-2"><Avatar name={designerOf(t)} />{designerOf(t) || <span className="sw-note">—</span>}</span></td>
                    <td>{copiesOf(t)}</td>
                    <td className="whitespace-nowrap">{due ? <span className={`sw-due ${due.cls}`}>{due.text}</span> : <span className="sw-note">—</span>}</td>
                    <td className="max-w-[260px] truncate">{d?.route?.inbox ? <span className="sw-due soon">Swipe Inbox</span> : d?.route ? `${d.route.page_label} · ${String(d.route.file_name || '').replace(/^MEDIA-/, '')}` : '—'}</td>
                    <td>{d?.route && !d.route.inbox ? <Ring value={confOf(t)} /> : null}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
