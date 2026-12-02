// Brand partners' tickets (2 Dec 2026): the pieces Home, Requests and the Ads Library share — the brand chips, the
// status tiles, one row per ticket, and who asked for it.
import { ExternalLink } from 'lucide-react';
import { Avatar, StatusPill, ProductTag, DIVISION, NAVY } from '../studio/Bits';
import { TaskThumb } from '../studio/TaskThumb';
import { STUDIO_BRANDS } from '../growth/BrandScope';
import { dueOf, fmtDay, first, touchedOf } from './PartnerShell';

export const brandColor = (name) => STUDIO_BRANDS.find(b => b.name === name)?.color || '#c4c4c4';
const DAY = 86400000;

/** The status tiles — what a brand wants to know first. (pure) */
export const TILES = [
  { key: 'queued', label: 'Pending', color: '#9aa1c7', match: (it) => it.open && ['queued', 'paused', 'other'].includes(it.status?.category) },
  { key: 'in_progress', label: 'Working', color: '#579bfc', match: (it) => it.open && it.status?.category === 'in_progress' },
  { key: 'review', label: 'In review', color: '#a25ddc', match: (it) => it.open && it.status?.category === 'review' },
  { key: 'fixes', label: 'Fixes', color: '#fdab3d', match: (it) => it.open && it.status?.category === 'fixes' },
  { key: 'stuck', label: 'Stuck', color: '#e2445c', match: (it) => it.open && it.status?.category === 'stuck' },
  { key: 'late', label: 'Late', color: '#e2445c', match: (it, today) => it.open && !!dueOf(it) && dueOf(it) < today },
  { key: 'delivered', label: 'Delivered', sub: 'last 30 days', color: '#00c875', match: (it) => !it.open && Date.now() - (Date.parse(touchedOf(it)) || 0) < 30 * DAY },
];

/** Who asked: a teammate's first name, "you", or "Particle studio". (pure) */
export function askedBy(it, data) {
  const team = data?.team || [];
  const me = data?.me?.monday_id ? String(data.me.monday_id) : null;
  const ids = (it.requested_by || []).map(String);
  if (me && ids.includes(me)) return { key: 'me', label: 'You' };
  const mate = team.find(t => t.monday_id && ids.includes(String(t.monday_id)));
  if (mate) return { key: `m:${mate.monday_id}`, label: first(mate.name) };
  const p = ids.map(id => data?.people?.[id]).find(Boolean);
  return { key: 'studio', label: p ? `${first(p.name)} · Particle` : 'Particle studio' };
}

export function BrandChips({ brands = [], value, onChange, counts = {} }) {
  if (brands.length < 2) return null;
  const chip = (key, label, color) => {
    const on = value === key;
    return (
      <button key={key} type="button" onClick={() => onChange(key)} aria-pressed={on}
        className={`flex min-h-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-[13px] font-semibold transition-colors ${on ? 'border-[#030b2e] bg-[#030b2e] text-white' : 'border-gray-200 bg-white text-gray-700 hover:border-gray-300'}`}>
        {color && <span className="h-2.5 w-2.5 rounded-full" style={{ background: color }} />}
        {label}
        {counts[key] != null && <span className={`tabular-nums text-[11px] ${on ? 'text-white/70' : 'text-gray-400'}`}>{counts[key]}</span>}
      </button>
    );
  };
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Brand">
      {chip('all', 'All brands', null)}
      {brands.map(b => chip(b, b, brandColor(b)))}
    </div>
  );
}

export function Tile({ label, sub, value, color, on, onClick }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={!!on}
      className={`rounded-2xl border bg-white px-4 py-3 text-left transition-all ${on ? 'border-[#030b2e] ring-2 ring-[#030b2e]/10' : 'border-gray-200 hover:border-gray-300 hover:shadow-sm'}`}>
      <div className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">{label}{sub && <span className="normal-case tracking-normal text-gray-400"> · {sub}</span>}</div>
      <div className="mt-0.5 text-3xl font-black leading-none tabular-nums" style={{ fontFamily: '"Sofia Sans Extra Condensed", sans-serif', color: value ? color : '#c4c7d4' }}>{value}</div>
    </button>
  );
}

export function RequestRow({ it, data, today, onOpen }) {
  const div = DIVISION[it.division] || DIVISION[it.board];
  const due = dueOf(it);
  const late = it.open && due && due < today;
  const people = (it.people || []).map(id => data?.people?.[id]).filter(Boolean);
  const who = askedBy(it, data);
  return (
    <div role="button" tabIndex={0} onClick={() => onOpen(it)} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(it); }}
      className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-gray-100 px-3 py-2.5 first:border-t-0 hover:bg-[#f5f6ff] sm:flex-nowrap sm:px-4">
      <TaskThumb it={it} compact className="h-11 w-[60px] flex-none" />
      <span className="min-w-0 flex-1 basis-[180px]">
        <span className={`block truncate text-sm ${it.open ? 'font-semibold' : 'text-gray-500'}`} style={it.open ? { color: NAVY } : undefined} title={it.name}>{it.title || it.name}</span>
        <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-gray-400">
          {it.brand?.label && <span className="inline-flex items-center gap-1 font-semibold text-gray-600"><span className="h-1.5 w-1.5 rounded-full" style={{ background: brandColor(it.brand.label) }} />{it.brand.label}</span>}
          {div && <span className="font-semibold" style={{ color: div.color }}>{div.label}</span>}
          <ProductTag product={it.product} />
          <span className="truncate">asked by {who.label}</span>
        </span>
      </span>
      <StatusPill status={it.status} small />
      <span className="flex w-[64px] items-center -space-x-1.5">
        {people.slice(0, 3).map(p => <Avatar key={p.id} person={p} size={22} ring="#fff" />)}
        {!people.length && <span className="pl-1 text-[11px] text-gray-300">not yet</span>}
      </span>
      <span className={`w-[84px] text-xs ${late ? 'font-semibold text-red-600' : 'text-gray-500'}`}>{it.open ? (due ? `${late ? 'Late · ' : 'Due '}${fmtDay(due)}` : '—') : `Done ${fmtDay(touchedOf(it))}`}</span>
      {it.monday_url && <a href={it.monday_url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} title="Open in Monday" className="hidden p-1 text-gray-300 hover:text-gray-700 sm:block"><ExternalLink size={14} /></a>}
    </div>
  );
}
