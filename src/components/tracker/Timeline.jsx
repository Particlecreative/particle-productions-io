import { useEffect, useMemo, useRef, useState } from 'react';
import { Flag, Film, Send, Tv, ChevronLeft, ChevronRight, Pencil, History, AlertTriangle, Lock, X, RotateCcw, Layers } from 'lucide-react';
import { stageColor, addDays, daysUntil, shortDate, HealthDot, isDone } from './parts';
import { FIELDS, LABEL, baseOf, datesOf, dragDates, editable, clashesOf, diffDays } from './plan';

const PREF = 'cp_tracker_timeline_v1';
const readPref = () => { try { return JSON.parse(localStorage.getItem(PREF) || '{}'); } catch { return {}; } };
const RANGES = [['3m', '3 months'], ['6m', '6 months'], ['year', 'Year']];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LABEL_W = 230;
const MARK = { delivery: { icon: Send, color: '#8c93ff', size: 12 }, air: { icon: Tv, color: '#2fd38a', size: 13 }, deadline: { icon: Flag, color: '#fff', size: 15 } };
const sign = (n) => (n > 0 ? `+${n}` : `${n}`);

/** The window shown: 3 or 6 months from two weeks back (moved with ‹ ›), or a whole year by quarter. */
function windowOf(range, offset, year, today) {
  if (range === 'year') {
    const start = `${year}-01-01`;
    return { start, total: diffDays(start, `${year + 1}-01-01`) };
  }
  const total = range === '6m' ? 182 : 98;
  return { start: addDays(today, -14 + offset), total };
}

/**
 * Twelve weeks ahead (two back) by default — 6 months or a whole year on request: planned window, shoot days, the deadline
 * we chose, delivery and air dates. With `plan` (editors) it has a Plan mode: drag to move dates as drafts, save them all at once.
 */
export default function Timeline({ productions, today, onOpen, plan = null }) {
  const pref = useMemo(readPref, []);
  const [range, setRangeState] = useState(pref.range || '3m');
  const [offset, setOffset] = useState(0);
  const [year, setYear] = useState(() => { const y = +today.slice(0, 4); return +today.slice(5, 7) >= 11 ? y + 1 : y; });
  const setRange = (r) => { setRangeState(r); setOffset(0); try { localStorage.setItem(PREF, JSON.stringify({ ...readPref(), range: r })); } catch { /* ignore */ } };

  const on = !!plan?.on;
  const drafts = plan?.drafts || {};
  const { start, total } = windowOf(range, offset, year, today);
  const end = addDays(start, total);
  const x = (d) => (daysUntil(d, start) / total) * 100;
  const inView = (d) => d && d >= start && d < end;

  // ── Dragging (Plan mode) ──
  const [drag, setDrag] = useState(null);   // { id, mode, x0, ppd, base, delta, alone }
  const dragRef = useRef(null);
  dragRef.current = drag;
  const [editing, setEditing] = useState(null);   // { id, focus }
  const begin = (e, p, mode) => {
    if (!on || e.button !== 0) return;
    const ed = editable(p, { isAdmin: plan.isAdmin });
    if (!ed.ok) return;
    if (ed.fromLines && (mode === 'start' || mode === 'end')) mode = 'move';
    const track = e.currentTarget.closest('[data-track]');
    if (!track) return;
    e.preventDefault();
    e.stopPropagation();
    setDrag({ id: p.id, mode, x0: e.clientX, ppd: track.getBoundingClientRect().width / total, base: datesOf(p, drafts[p.id]), delta: 0, alone: e.altKey });
  };
  useEffect(() => {
    if (!drag) return undefined;
    const move = (e) => setDrag(d => (d ? { ...d, delta: Math.round((e.clientX - d.x0) / d.ppd), alone: e.altKey } : d));
    const up = () => {
      const d = dragRef.current;
      setDrag(null);
      if (!d) return;
      const p = productions.find(r => r.id === d.id);
      if (!p) return;
      if (d.delta) plan.onDraft(p, dragDates(d.base, d.mode, d.delta, { alone: d.alone }));
      else setEditing({ id: p.id, focus: d.mode === 'move' ? 'start' : d.mode });   // a click — type the dates
    };
    const cancel = () => setDrag(null);
    const key = (e) => { if (e.key === 'Escape') cancel(); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key);
    };
  }, [drag?.id, drag?.mode]); // eslint-disable-line react-hooks/exhaustive-deps

  // Planned dates (drafts, and the drag in progress)
  const planned = (p) => {
    if (drag && drag.id === p.id) return dragDates(drag.base, drag.mode, drag.delta, { alone: drag.alone });
    return on ? datesOf(p, drafts[p.id]) : datesOf(p, null);
  };

  // ── Clashes (Plan mode) ──
  const clashInfo = useMemo(() => {
    if (!on) return null;
    // During a drag the moving production's planned dates are set in full (from = server value) so the clash check sees them
    const live = { ...drafts };
    if (drag) {
      const p = productions.find(r => r.id === drag.id);
      const d = dragDates(drag.base, drag.mode, drag.delta, { alone: drag.alone });
      live[drag.id] = Object.fromEntries(FIELDS.map(f => [f.key, { from: baseOf(p, f.key), to: d[f.key] || null }]));
    }
    const pool = plan.all || productions;   // clashes with productions the filters hide still count
    const before = new Set(clashesOf(pool, {}, today).map(c => c.key));
    const all = clashesOf(pool, live, today);
    const byId = {};
    const weeks = {};
    for (const c of all) {
      const fresh = !before.has(c.key);
      for (const id of c.ids) (byId[id] = byId[id] || []).push({ ...c, fresh });
      if (c.week) weeks[c.week] = { n: c.ids.length, fresh: fresh || weeks[c.week]?.fresh };
    }
    return { byId, weeks };
  }, [on, drafts, drag, productions, plan?.all, today]);

  // ── Ticks ──
  const ticks = useMemo(() => {
    const weeks = [];
    let d = start;
    while (new Date(`${d}T00:00:00Z`).getUTCDay() !== 0) d = addDays(d, 1);
    for (; d < end; d = addDays(d, 7)) weeks.push(d);
    const months = [];
    for (let m = `${start.slice(0, 7)}-01`; m < end; m = (() => { const y = +m.slice(0, 4), mo = +m.slice(5, 7); return mo === 12 ? `${y + 1}-01-01` : `${y}-${String(mo + 1).padStart(2, '0')}-01`; })()) {
      if (m >= start) months.push(m);
    }
    return { weeks, months };
  }, [start, end]);
  const monthLabel = (m) => `${MON[+m.slice(5, 7) - 1]}${m.slice(5, 7) === '01' || (range !== 'year' && m === ticks.months[0]) ? ` ${m.slice(0, 4)}` : ''}`;

  // ── Rows ──
  const rows = productions.filter(p => {
    const d = planned(p);
    const dates = [d.start, d.end, d.deadline, d.delivery, d.air, ...(p.shoot?.days || [])].filter(Boolean);
    if (dates.some(inView) || (d.start && d.start < start && d.end && d.end >= end)) return true;
    return on && !isDone(p.stage);   // Plan mode: every live production, so one without dates (or off-screen) can be planned
  });

  const minW = range === 'year' ? 1500 : range === '6m' ? 1100 : 860;
  const editP = editing && productions.find(p => p.id === editing.id);

  return (
    <div className="trk-glass p-4" style={on ? { userSelect: 'none' } : undefined}>
      {/* Range */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <div className="trk-seg">
          {RANGES.map(([k, label]) => <button key={k} type="button" className={range === k ? 'on' : ''} onClick={() => setRange(k)}>{label}</button>)}
        </div>
        <div className="flex items-center gap-1">
          <button type="button" className="trk-btn !px-2 !py-1.5" aria-label="Earlier" onClick={() => (range === 'year' ? setYear(y => y - 1) : setOffset(o => o - (range === '6m' ? 56 : 28)))}><ChevronLeft size={14} /></button>
          <button type="button" className="trk-btn !py-1.5 text-xs" onClick={() => { setOffset(0); setYear(+today.slice(0, 4)); }}>{range === 'year' ? year : offset ? 'Today' : `${shortDate(start)} – ${shortDate(addDays(end, -1))}`}</button>
          <button type="button" className="trk-btn !px-2 !py-1.5" aria-label="Later" onClick={() => (range === 'year' ? setYear(y => y + 1) : setOffset(o => o + (range === '6m' ? 56 : 28)))}><ChevronRight size={14} /></button>
        </div>
        {plan && (
          <div className="ml-auto flex items-center gap-2">
            <button type="button" className="trk-btn !py-1.5" onClick={plan.openHistory}><History size={14} /> Changes</button>
            <button type="button" className={`trk-btn !py-1.5 ${on ? '' : 'primary'}`} onClick={() => plan.setOn(!on)}>
              {on ? <><X size={14} /> Exit plan mode</> : <><Pencil size={14} /> Plan mode</>}
            </button>
          </div>
        )}
      </div>

      {on && (
        <div className="mb-3 text-[11.5px] trk-muted leading-relaxed">
          <b className="text-white">Drag a bar</b> to move a production — its delivery and our deadline go with it (hold <kbd className="px-1 rounded bg-white/10">⌥ / Alt</kbd> to move the bar only).
          {' '}<b className="text-white">Drag an end</b> to make it longer or shorter, <b className="text-white">drag a marker</b> to move one date, <b className="text-white">click a name</b> to type exact dates.
          {' '}Nothing changes for anyone until you save.
        </div>
      )}

      <div className="overflow-x-auto trk-scroll">
        <div style={{ minWidth: minW }}>
          {/* Header: quarters (year), months, weeks */}
          <div className="flex">
            <div className="flex-none" style={{ width: LABEL_W }} />
            <div className="relative flex-1 text-[10px] font-semibold trk-muted" style={{ height: range === 'year' ? 34 : 24 }}>
              {range === 'year' && [0, 1, 2, 3].map(q => {
                const qs = `${year}-${String(q * 3 + 1).padStart(2, '0')}-01`;
                return <span key={q} className="absolute top-0 text-[11px] font-bold text-white/80" style={{ left: `calc(${x(qs)}% + 4px)` }}>Q{q + 1}</span>;
              })}
              {range === '3m'
                ? ticks.weeks.filter(w => x(w) > 2 && x(w) < 96).map(w => (
                  <span key={w} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${x(w)}%`, color: clashInfo?.weeks[w] ? '#ffb547' : undefined }}
                    title={clashInfo?.weeks[w] ? `${clashInfo.weeks[w].n} deliveries this week` : undefined}>
                    {shortDate(w)}{clashInfo?.weeks[w] ? ` · ${clashInfo.weeks[w].n}` : ''}
                  </span>
                ))
                : ticks.months.map(m => <span key={m} className="absolute whitespace-nowrap" style={{ left: `calc(${x(m)}% + 4px)`, bottom: 4 }}>{monthLabel(m)}</span>)}
            </div>
          </div>

          <div className="relative">
            {/* Grid */}
            <div className="absolute inset-y-0 right-0 pointer-events-none" style={{ left: LABEL_W }}>
              {range !== 'year' && ticks.weeks.map(w => (
                <span key={w} className="absolute inset-y-0" style={{ left: `${x(w)}%`, width: `${(7 / total) * 100}%`, borderLeft: '1px solid rgba(232,236,255,.06)', background: clashInfo?.weeks[w] ? (clashInfo.weeks[w].fresh ? 'rgba(255,181,71,.10)' : 'rgba(255,181,71,.04)') : undefined }} />
              ))}
              {range !== '3m' && ticks.months.map(m => <span key={m} className="absolute inset-y-0" style={{ left: `${x(m)}%`, borderLeft: `1px solid rgba(232,236,255,${m.slice(5, 7) % 3 === 1 && range === 'year' ? '.16' : '.09'})` }} />)}
              {inView(today) && <span className="absolute inset-y-0" style={{ left: `${x(today)}%`, borderLeft: '2px solid #4a55ff', boxShadow: '0 0 12px #4a55ff' }} />}
            </div>

            {rows.map(p => {
              const d = planned(p);
              const was = on && (drafts[p.id] || drag?.id === p.id) ? datesOf(p, null) : null;
              const ed = on ? editable(p, { isAdmin: plan.isAdmin }) : { ok: false };
              const color = stageColor(p.stage);
              const clashes = clashInfo?.byId[p.id] || [];
              const fresh = clashes.filter(c => c.fresh);
              const drafted = on && !!drafts[p.id];
              const dragging = drag?.id === p.id;
              const clip = (s, e) => (s && e && e >= s && e >= start && s < end ? { s: s < start ? start : s, e: e >= end ? addDays(end, -1) : e } : null);
              const bar = clip(d.start, d.end);
              const ghost = was && clip(was.start, was.end);
              const off = on && ![d.start, d.end, d.delivery, d.air, d.deadline].some(inView) && !(d.start && d.start < start && d.end && d.end >= end);
              const anyDate = [d.start, d.end, d.delivery, d.air, d.deadline].filter(Boolean).sort();
              const dlTone = d.deadline ? (d.deadline < today ? '#ff5c7a' : daysUntil(d.deadline, today) <= 7 ? '#ffb547' : '#fff') : null;
              const draggable = on && ed.ok;

              const marker = (k, at, ghostAt) => {
                const m = MARK[k];
                const Icon = m.icon;
                const tone = k === 'deadline' ? dlTone : m.color;
                return (
                  <span key={k} className="contents">
                    {ghostAt && ghostAt !== at && inView(ghostAt) && (
                      <span className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 opacity-30 pointer-events-none" style={{ left: `${x(ghostAt)}%`, color: tone }}><Icon size={m.size} /></span>
                    )}
                    {inView(at) && (
                      <span title={`${LABEL[k]} · ${shortDate(at)}${draggable ? ' — drag to move' : ''}`}
                        onPointerDown={draggable ? (e) => begin(e, p, k) : undefined}
                        className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 flex items-center justify-center ${draggable ? 'cursor-ew-resize p-1 rounded-md hover:bg-white/10' : ''}`}
                        style={{ left: `${x(at)}%`, color: tone, touchAction: draggable ? 'none' : undefined, zIndex: 2 }}>
                        <Icon size={m.size} fill={k === 'deadline' ? (tone || 'none') : 'none'} />
                      </span>
                    )}
                  </span>
                );
              };

              const label = (
                <div className="flex-none pr-3 flex items-center gap-2 min-w-0" style={{ width: LABEL_W }}>
                  <span className="w-1.5 h-6 rounded-full flex-none" style={{ background: color }} />
                  <span className="min-w-0">
                    <span className="block text-[13px] font-semibold truncate">
                      {drafted && <span className="inline-block w-1.5 h-1.5 rounded-full mr-1.5 align-middle" style={{ background: '#8c93ff' }} title="Moved — not saved yet" />}
                      {p.name}
                    </span>
                    <span className="block text-[10px] trk-muted">{p.id} · {p.stage}</span>
                  </span>
                  <span className="ml-auto flex items-center gap-1.5">
                    {clashes.length > 0 && (
                      <span title={clashes.map(c => `${c.fresh ? 'NEW · ' : ''}${c.text}`).join('\n')}
                        className={`flex items-center ${fresh.length ? 'trk-pulse' : ''}`} style={{ color: clashes.some(c => c.level === 'red') ? '#ff5c7a' : '#ffb547', opacity: fresh.length ? 1 : 0.55 }}>
                        <AlertTriangle size={13} />
                      </span>
                    )}
                    {on && !ed.ok && <span title={ed.why}><Lock size={12} className="trk-dim" /></span>}
                    <HealthDot health={p.tracker?.health} />
                  </span>
                </div>
              );

              const track = (
                <div className="relative flex-1 h-full" data-track>
                  {ghost && (ghost.s !== bar?.s || ghost.e !== bar?.e) && (
                    <span className="absolute top-1/2 -translate-y-1/2 h-3 rounded-full pointer-events-none"
                      style={{ left: `${x(ghost.s)}%`, width: `${Math.max(0.6, x(addDays(ghost.e, 1)) - x(ghost.s))}%`, border: `1px dashed ${color}88` }} />
                  )}
                  {bar && (
                    <span className={`absolute top-1/2 -translate-y-1/2 h-3 rounded-full ${draggable ? 'cursor-grab active:cursor-grabbing' : ''}`}
                      title={`${shortDate(d.start)} → ${shortDate(d.end)}${draggable ? (ed.fromLines ? ' — dates follow the budget lines: drag to move it whole' : ' — drag to move') : ''}`}
                      onPointerDown={draggable ? (e) => begin(e, p, 'move') : undefined}
                      style={{ left: `${x(bar.s)}%`, width: `${Math.max(0.6, x(addDays(bar.e, 1)) - x(bar.s))}%`, background: `${color}${dragging ? '88' : '55'}`, boxShadow: `inset 0 0 0 1px ${color}${drafted || dragging ? ', 0 0 0 2px rgba(140,147,255,.55)' : ''}`, touchAction: draggable ? 'none' : undefined }}>
                      {draggable && !ed.fromLines && bar.s === d.start && <span onPointerDown={(e) => begin(e, p, 'start')} className="absolute -left-1 top-1/2 -translate-y-1/2 w-2.5 h-5 rounded cursor-ew-resize hover:bg-white/40" title="Drag to change the start" />}
                      {draggable && !ed.fromLines && bar.e === d.end && <span onPointerDown={(e) => begin(e, p, 'end')} className="absolute -right-1 top-1/2 -translate-y-1/2 w-2.5 h-5 rounded cursor-ew-resize hover:bg-white/40" title="Drag to change the end" />}
                      {draggable && ed.fromLines && <Layers size={9} className="absolute left-1 top-1/2 -translate-y-1/2 opacity-70" />}
                    </span>
                  )}
                  {(p.shoot?.days || []).filter(inView).map(s => (
                    <span key={s} title={`Shoot · ${shortDate(s)}`} className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 pointer-events-none" style={{ left: `${x(s)}%`, color: '#fff' }}><Film size={13} /></span>
                  ))}
                  {marker('delivery', d.delivery, was?.delivery)}
                  {marker('air', d.air, was?.air)}
                  {marker('deadline', d.deadline, was?.deadline)}
                  {dragging && drag.delta !== 0 && (() => {
                    const k = drag.mode === 'move' ? 'start' : drag.mode;
                    const at = d[k] && (d[k] < start ? start : d[k] >= end ? addDays(end, -1) : d[k]);
                    return at ? (
                      <span className="absolute -top-3 -translate-x-1/2 px-2 py-0.5 rounded-full text-[10.5px] font-bold whitespace-nowrap pointer-events-none" style={{ left: `${x(at)}%`, background: '#fff', color: '#030b2e', zIndex: 5 }}>
                        {drag.mode === 'move' ? `${shortDate(d.start)} → ${shortDate(d.end)}` : `${LABEL[k]} ${shortDate(d[k])}`} · {sign(drag.delta)}d
                      </span>
                    ) : null;
                  })()}
                  {off && anyDate.length > 0 && (
                    <button type="button" onClick={() => setEditing({ id: p.id, focus: 'start' })}
                      className={`absolute top-1/2 -translate-y-1/2 text-[10.5px] trk-muted hover:text-white ${anyDate[0] >= end ? 'right-1' : 'left-1'}`}>
                      {anyDate[0] >= end ? `${shortDate(anyDate[0])} →` : `← ${shortDate(anyDate[anyDate.length - 1])}`}
                    </button>
                  )}
                  {on && !anyDate.length && (
                    <span className="absolute top-1/2 -translate-y-1/2 left-2 text-[11px] trk-dim">No dates yet{ed.ok ? ' — click the name to set them' : ''}</span>
                  )}
                </div>
              );

              return on ? (
                <div key={p.id} className={`w-full flex items-center h-11 rounded-xl ${drafted ? 'bg-white/[.035]' : ''}`}>
                  <button type="button" className="text-left rounded-lg hover:bg-white/[.05]" onClick={() => (ed.ok ? setEditing({ id: p.id, focus: 'start' }) : onOpen(p))}
                    title={ed.ok ? 'Type exact dates' : ed.why}>{label}</button>
                  {track}
                </div>
              ) : (
                <button key={p.id} type="button" onClick={() => onOpen(p)} className="w-full flex items-center h-11 rounded-xl hover:bg-white/[.04] text-left">
                  {label}
                  {track}
                </button>
              );
            })}
            {!rows.length && <div className="py-10 text-center text-sm trk-muted">Nothing scheduled in this period.</div>}
          </div>

          <div className="mt-3 flex flex-wrap gap-4 text-[11px] trk-muted" style={{ paddingLeft: LABEL_W }}>
            <span className="flex items-center gap-1.5"><span className="w-5 h-2 rounded-full" style={{ background: 'rgba(139,147,199,.4)', boxShadow: 'inset 0 0 0 1px #8b93c7' }} /> Planned</span>
            <span className="flex items-center gap-1.5"><Flag size={12} /> Our deadline</span>
            <span className="flex items-center gap-1.5"><Film size={12} /> Shoot</span>
            <span className="flex items-center gap-1.5"><Send size={12} /> Delivery</span>
            <span className="flex items-center gap-1.5"><Tv size={12} /> On air</span>
            {on && <span className="flex items-center gap-1.5"><span className="w-5 h-2 rounded-full" style={{ border: '1px dashed #8b93c7' }} /> Where it was</span>}
            {on && <span className="flex items-center gap-1.5"><Layers size={11} /> Dates follow the budget lines (moves whole)</span>}
            {on && <span className="flex items-center gap-1.5" style={{ color: '#ffb547' }}><AlertTriangle size={11} /> Clash (blinking = caused by your moves)</span>}
          </div>
        </div>
      </div>

      {editP && <DateEditor p={editP} focus={editing.focus} draft={drafts[editP.id]} fromLines={!!editP.dates?.from_lines}
        onClose={() => setEditing(null)} onApply={(dates) => { plan.onDraft(editP, dates); setEditing(null); }} onOpen={() => { setEditing(null); onOpen(editP); }} />}
    </div>
  );
}

/** Type exact dates for one production (Plan mode). Applies as drafts, like a drag. */
function DateEditor({ p, focus, draft, fromLines, onClose, onApply, onOpen }) {
  const [d, setD] = useState(() => datesOf(p, draft));
  const server = datesOf(p, null);
  const set = (k, v) => setD((cur) => {
    const next = { ...cur, [k]: v || null };
    // Budget-lines productions move whole: a new start moves the end by the same days
    if (fromLines && k === 'start' && cur.start && v && cur.end) next.end = addDays(cur.end, diffDays(cur.start, v));
    return next;
  });
  useEffect(() => {
    const key = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  const bad = d.start && d.end && d.end < d.start;
  return (
    <div className="trk fixed inset-0 z-[60] flex items-center justify-center p-4" style={{ background: 'rgba(3,11,46,.6)' }} onMouseDown={onClose}>
      <div className="w-full max-w-md rounded-2xl p-5 shadow-2xl" style={{ background: '#0b1546', border: '1px solid rgba(232,236,255,.14)', userSelect: 'text' }} onMouseDown={e => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="trk-label">Plan dates</div>
            <div className="text-lg font-bold truncate">{p.name}</div>
            <div className="text-[11px] trk-muted">{p.id} · {p.stage}</div>
          </div>
          <button type="button" className="trk-btn !p-1.5" aria-label="Close" onClick={onClose}><X size={14} /></button>
        </div>
        <div className="mt-4 grid grid-cols-[110px_1fr_auto] items-center gap-x-3 gap-y-2.5">
          {FIELDS.map(f => {
            const locked = fromLines && f.key === 'end';
            const moved = d[f.key] !== server[f.key];
            return (
              <div key={f.key} className="contents">
                <label htmlFor={`pd-${f.key}`} className="text-[12.5px] font-semibold">{f.label}</label>
                <input id={`pd-${f.key}`} type="date" className="trk-input !py-1.5" style={{ colorScheme: 'dark' }} autoFocus={f.key === focus}
                  value={d[f.key] || ''} disabled={locked} onChange={(e) => set(f.key, e.target.value)} />
                <span className="text-[11px] whitespace-nowrap" style={{ color: moved ? '#aab0ff' : 'var(--trk-dim)' }}>
                  {moved ? <button type="button" title="Back to the saved date" onClick={() => set(f.key, server[f.key])} className="inline-flex items-center gap-1">
                    <RotateCcw size={11} /> {server[f.key] ? shortDate(server[f.key]) : 'none'}{d[f.key] && server[f.key] ? ` (${sign(diffDays(server[f.key], d[f.key]))}d)` : ''}
                  </button> : 'saved'}
                </span>
              </div>
            );
          })}
        </div>
        {fromLines && <div className="mt-3 text-[11.5px] trk-muted flex gap-1.5"><Layers size={12} className="mt-0.5 flex-none" /> Its start and end come from the budget lines, so it moves whole — change the start and the end follows. To change its length, change the line dates in the production.</div>}
        {bad && <div className="mt-3 text-[12px]" style={{ color: '#ff5c7a' }}>The end is before the start.</div>}
        <div className="mt-5 flex items-center gap-2">
          <button type="button" className="trk-btn !py-1.5 text-xs" onClick={onOpen}>Open production</button>
          <button type="button" className="trk-btn ml-auto" onClick={onClose}>Cancel</button>
          <button type="button" className="trk-btn primary" disabled={bad} onClick={() => onApply(d)}>Apply</button>
        </div>
      </div>
    </div>
  );
}
