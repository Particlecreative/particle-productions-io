import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Loader2, Plane, Mail, X, AlertTriangle, Inbox, Search, Check, PanelRightOpen, PanelRightClose, RefreshCw, Flag, ArrowUpDown, Sparkles, ChevronDown, ListChecks, Minus, Plus, MoveHorizontal } from 'lucide-react';
import { Avatar, Seg, StatusPill, ProductTag, BrandTag, brandsOf, textOn } from './Bits';
import { applyFilters, addDays, sundayOf, ymd } from './Filters';
import { studioApi } from '../../lib/studioService';
import { useStudio, lastWriteAt, outOn, checkSchedule, workdays } from './writes';
import { ideasFor, reasonText, whenText } from './suggest';
import { perDay, perWeek, loadByDay, tvDays } from './capacity';
import AutoPlan from './AutoPlan';
import WorkStats from './WorkStats';
import { SORTS, QUICK, groupFor, poolFor, urgencyOf, matches, forLine } from './scheduleOrder';
import { shiftWork, workBetween, howFar } from './moveDays';

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const LANE_H = 32;
const NAME_W = 230;
const TOP = 26; // room above the bars for the day's load pill
const WEEKEND = 0.36; // Fri/Sat columns, relative to a workday
const PANEL_KEY = 'cp_studio_wl_panel';
const ROLE_KEY = 'cp_studio_wl_role';
const WEEKS_KEY = 'cp_studio_wl_weeks';
const SORT_KEY = 'cp_studio_wl_sort';
const IDEAS_KEY = 'cp_studio_wl_ideas';
const CACHE_MS = 3 * 60 * 1000;
const cache = new Map(); // `${from}:${to}` → { data, at } — kept while you move between weeks

const dow = (d) => new Date(`${d}T12:00:00Z`).getUTCDay();
const fmt = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const fmtDow = (d) => `${DOW[dow(d)]} ${Number(d.slice(8))}`;
const first = (name) => (name || '').split(' ')[0];
const pref = (k, def) => { try { return localStorage.getItem(k) ?? def; } catch { return def; } };
const setPref = (k, v) => { try { localStorage.setItem(k, String(v)); } catch { /* ignore */ } };
const roleOf = (it) => (it.board === 'video' ? 'video' : 'design');
const keyOf = (it) => `${it.board}:${it.id}`;

/** Greedy lanes so overlapping bars stack. */
function lanes(bars) {
  const ends = [];
  return bars.sort((a, b) => a.from.localeCompare(b.from) || b.to.localeCompare(a.to)).map(b => {
    let lane = ends.findIndex(e => e < b.from);
    if (lane < 0) { lane = ends.length; ends.push(b.to); } else ends[lane] = b.to;
    return { ...b, lane };
  });
}

export default function Workload({ f }) {
  const today = ymd(new Date());
  const [role, setRoleState] = useState(() => pref(ROLE_KEY, 'all'));
  const [weeks, setWeeksState] = useState(() => Number(pref(WEEKS_KEY, 2)) || 2);
  const [start, setStart] = useState(() => sundayOf(today));
  const end = addDays(start, weeks * 7 - 1);
  const [data, setData] = useState(() => cache.get(`${sundayOf(today)}:${addDays(sundayOf(today), (Number(pref(WEEKS_KEY, 2)) || 2) * 7 - 1)}`)?.data || null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const { writes, openTask, readOnly = false } = useStudio();   // readOnly: Growth Studio — see who's on what, never move it
  const [drag, setDrag] = useState(null);
  const [hover, setHover] = useState(null);
  const [showEmails, setShowEmails] = useState(true);
  const [panel, setPanelState] = useState(() => pref(PANEL_KEY, '1') === '1');
  const [panelQ, setPanelQ] = useState('');
  const [panelWho, setPanelWho] = useState(null);
  // Pick several bars and move them together (Tomer, 24 Dec 2026): ⌘/Ctrl-click picks one, Shift-click picks it and
  // everything after it for that person, "Select" makes a plain click pick. shift = workdays (Fri/Sat skipped).
  const [sel, setSel] = useState(() => new Set());
  const [shift, setShift] = useState(0);
  const [picking, setPicking] = useState(false);
  const gridRef = useRef(null);
  const rowRefs = useRef(new Map());
  const keyRef = useRef('');
  const hoverTimer = useRef(null);
  const [width, setWidth] = useState(1100);
  const narrow = width < 640;                      // phones: a slim person column, days scroll sideways
  const nameW = narrow ? 118 : NAME_W;
  const setRole = (v) => { setRoleState(v); setPref(ROLE_KEY, v); };
  const setWeeks = (v) => { setWeeksState(v); setPref(WEEKS_KEY, v); };
  const setPanel = (v) => { setPanelState(v); setPref(PANEL_KEY, v ? '1' : '0'); };

  // ── Data: light schedule build, cached per window, next window prefetched ──
  const load = useCallback(async (force = false) => {
    const key = `${start}:${end}`;
    keyRef.current = key;
    const hit = cache.get(key);
    if (hit && !force && Date.now() - hit.at < CACHE_MS && hit.at > lastWriteAt()) { setData(hit.data); setError(null); setLoading(false); return; }
    setLoading(true); setError(null);
    try {
      const d = await studioApi.dashboard({ from: start, to: end, force, lite: true });
      cache.set(key, { data: d, at: Date.now() });
      if (keyRef.current === key) setData(d);
    } catch (e) { if (keyRef.current === key) setError(e.message); } finally { if (keyRef.current === key) setLoading(false); }
  }, [start, end]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!data || loading) return undefined;
    const t = setTimeout(() => {
      const from = addDays(start, 7 * weeks);
      const to = addDays(from, weeks * 7 - 1);
      const key = `${from}:${to}`;
      if (cache.has(key)) return;
      studioApi.dashboard({ from, to, lite: true }).then(d => cache.set(key, { data: d, at: Date.now() })).catch(() => {});
    }, 1200);
    return () => clearTimeout(t);
  }, [data, loading, start, weeks]);

  useEffect(() => {
    const el = gridRef.current;
    if (!el) return undefined;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => { ro.disconnect(); window.removeEventListener('resize', measure); };
  }, [data, panel]);

  // ── Keyboard: ← → weeks, T today · with tasks picked: ← → nudge them a workday (Shift: a week), Enter moves, Esc lets go ──
  const kbd = useRef({});
  useEffect(() => {
    const k = (e) => {
      if (document.querySelector('[data-task-panel]') || e.metaKey || e.ctrlKey || e.altKey || e.target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      const s = kbd.current;
      if (s.count) {
        if (e.key === 'Escape') s.clear();
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') setShift(v => v + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 5 : 1));
        else if (e.key === 'Enter' && !e.target?.closest?.('button')) s.move(s.shift);
        else return;
        e.preventDefault();
        return;
      }
      if (e.key === 'Escape' && s.picking) { s.stopPicking(); e.preventDefault(); return; }
      if (e.key === 'ArrowLeft') setStart(s => addDays(s, -7));
      else if (e.key === 'ArrowRight') setStart(s => addDays(s, 7));
      else if (e.key === 't' || e.key === 'T') setStart(sundayOf(today));
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [today]);

  // ── Columns: workdays wide, Fri/Sat narrow ──
  const days = useMemo(() => { const o = []; for (let d = start; d <= end; d = addDays(d, 1)) o.push(d); return o; }, [start, end]);
  const cols = useMemo(() => {
    const avail = Math.max(320, width - nameW);
    const wk = days.filter(d => dow(d) > 4).length;
    const unit = Math.max(narrow ? 46 : 34, avail / (days.length - wk + wk * WEEKEND));
    const w = days.map(d => (dow(d) > 4 ? Math.max(14, Math.floor(unit * WEEKEND)) : Math.floor(unit)));
    const x = [];
    w.reduce((acc, cw, i) => { x[i] = acc; return acc + cw; }, 0);
    return { w, x, total: w.reduce((a, b) => a + b, 0), idx: new Map(days.map((d, i) => [d, i])) };
  }, [days, width, nameW, narrow]);
  const xOf = (d) => cols.x[cols.idx.get(d)] ?? 0;
  const spanW = (a, b) => xOf(b) + cols.w[cols.idx.get(b)] - xOf(a);

  // ── Rows ──
  const all = useMemo(() => {
    if (!data) return [];
    const base = applyFilters(data.items, { ...f, division: 'all', status: null });
    const em = role !== 'video' && showEmails ? applyFilters(data.emails || [], { ...f, division: 'all', status: null, requesters: [] }) : [];
    return [...base, ...em].map(it => writes.merge(it, data.generated_at)).filter(it => !it.archived).map(it => (
      it.timeline?.from && it.timeline?.to && it.timeline.to < it.timeline.from ? { ...it, timeline: { from: it.timeline.to, to: it.timeline.from } } : it));
  }, [data, f, role, showEmails, writes]);
  const people = useMemo(() => Object.values(data?.people || {})
    .filter(p => (role === 'all' ? ['design', 'video'].includes(p.role) : p.role === role) && (!f.people.length || f.people.includes(p.id)))
    .sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name) : a.role === 'design' ? -1 : 1)), [data, role, f.people]);

  const rows = useMemo(() => people.map(p => {
    const mine = all.filter(it => it.people.includes(p.id) && it.timeline?.from && it.timeline?.to && it.timeline.to >= start && it.timeline.from <= end);
    const bars = lanes(mine.map(it => ({ it, from: it.timeline.from < start ? start : it.timeline.from, to: it.timeline.to > end ? end : it.timeline.to })));
    // Capacity (capacity.js): 20 a week for a designer, 10 for an editor; a TV production fills its days; carry-overs don't count
    const capacity = perDay(data, p.role);
    const byDay = loadByDay(mine, p.id, capacity);
    const load = Object.fromEntries(days.map(d => [d, byDay[d] || 0]));
    const tv = tvDays(mine, p.id);
    const avail = days.filter(d => dow(d) <= 4 && !outOn(p, d));
    const booked = avail.length ? avail.reduce((a, d) => a + load[d], 0) / (capacity * avail.length) : 0;
    const free = avail.filter(d => d >= today && load[d] < 0.05).slice(0, 3);
    const unscheduled = all.filter(it => it.open && it.people.includes(p.id) && !(it.timeline?.from && it.timeline?.to));
    return { p, bars, laneCount: Math.max(1, ...bars.map(b => b.lane + 1)), load, capacity, booked, free, unscheduled, open: mine.filter(i => i.open).length, tv };
  }), [people, all, start, end, days, today, data]);
  const unassigned = useMemo(() => all.filter(it => it.open && !it.people.length && (role === 'all' || roleOf(it) === role)), [all, role]);
  const toSchedule = rows.reduce((a, r) => a + r.unscheduled.length, 0) + unassigned.length;

  // ── Picked tasks: where they'd land (Fri/Sat skipped, lengths kept in workdays), one Monday write + one Undo ──
  const picked = useMemo(() => all.filter(it => sel.has(keyOf(it)) && it.timeline?.from && it.timeline?.to), [all, sel]);
  useEffect(() => { if (!picked.length) setShift(0); }, [picked.length]);
  const toggle = (it) => setSel(s => { const n = new Set(s); if (n.has(keyOf(it))) n.delete(keyOf(it)); else n.add(keyOf(it)); return n; });
  const pickAfter = (it, ownerId) => setSel(s => {   // this one and everything after it on that person's timeline
    const n = new Set(s);
    n.add(keyOf(it));
    for (const x of all) if (x.open && x.people.includes(ownerId) && x.timeline?.from && x.timeline?.to && x.timeline.from >= it.timeline.from) n.add(keyOf(x));
    return n;
  });
  const clearSel = () => { setSel(new Set()); setShift(0); };
  const planFor = (n) => (n ? picked.map(it => {
    const from = shiftWork(it.timeline.from, n);
    const to = shiftWork(it.timeline.to, n);
    return { it, from, to, blocked: checkSchedule(data, it.people, from, to).error || null, late: !!(it.open && it.deadline && to > it.deadline && it.timeline.to <= it.deadline) };
  }) : []);
  const moveSelected = (n) => {
    const plan = planFor(n);
    if (!plan.length) return;
    const ok = plan.filter(x => !x.blocked);
    if (!ok.length) { writes.setToast({ error: true, text: plan[0].blocked }); return; }
    const by = new Map(ok.map(x => [x.it.id, x]));
    const skipped = plan.length - ok.length;
    writes.saveMany(ok.map(x => x.it), it => (by.has(it.id) ? { timeline: { from: by.get(it.id).from, to: by.get(it.id).to } } : null),
      `moved ${howFar(n)}${skipped ? ` · ${skipped} stayed (a day off)` : ''}`);
    setShift(0);
  };
  const moveRef = useRef(moveSelected);
  moveRef.current = moveSelected;
  kbd.current = { count: picked.length, shift, move: moveSelected, clear: clearSel, picking, stopPicking: () => setPicking(false) };

  // ── Drag & drop ──
  const rowAt = (y) => {
    for (const [uid, el] of rowRefs.current) {
      const r = el?.getBoundingClientRect();
      if (el && r && y >= r.top && y <= r.bottom) return uid;
    }
    return null;
  };
  const dayIdxAt = (clientX, clamp = false) => {
    const g = gridRef.current;
    if (!g) return null;
    const lx = clientX - g.getBoundingClientRect().left + g.scrollLeft - nameW;
    if (lx < 0) return clamp ? 0 : null;
    for (let i = 0; i < days.length; i++) if (lx < cols.x[i] + cols.w[i]) return i;
    return clamp ? days.length - 1 : null;
  };
  const dragRef = useRef(null);
  const onPointerDown = (e, it, mode, ownerId) => {
    if (e.button !== 0) return;
    if (readOnly) { e.stopPropagation(); openTask?.(it, data); return; }   // view only: a click opens the task, nothing drags
    e.preventDefault();
    e.stopPropagation();
    clearTimeout(hoverTimer.current);
    setHover(null);
    if (mode !== 'tray' && (e.metaKey || e.ctrlKey || e.shiftKey || picking)) { if (e.shiftKey) pickAfter(it, ownerId); else toggle(it); return; }
    // dragging one of several picked bars moves them all (dates only — reassigning stays a one-bar drag)
    const group = mode === 'move' && picked.length > 1 && sel.has(keyOf(it));
    const d = { it, mode, ownerId, group, x0: e.clientX, y0: e.clientY, i0: dayIdxAt(e.clientX, true), x: e.clientX, y: e.clientY, moved: false };
    dragRef.current = d;
    setDrag(d);
  };
  const target = (d) => {
    const { it } = d;
    const shift = (dayIdxAt(d.x, true) ?? 0) - (d.i0 ?? 0);
    let from = it.timeline?.from;
    let to = it.timeline?.to;
    let owner = d.ownerId;
    if (d.mode === 'move') { from = addDays(from, shift); to = addDays(to, shift); owner = rowAt(d.y) || d.ownerId; }
    else if (d.mode === 'left') { from = addDays(from, shift); if (from > to) from = to; }
    else if (d.mode === 'right') { to = addDays(to, shift); if (to < from) to = from; }
    else if (d.mode === 'tray') {
      const i = dayIdxAt(d.x);
      owner = rowAt(d.y);
      if (i == null || !owner) return null;
      from = days[i]; to = days[i];
    }
    return { owner, from, to };
  };
  // a group drag in workdays: where the grabbed bar's start lands (a Fri/Sat drop goes on to the next workday)
  const groupShift = (d) => {
    const cal = (dayIdxAt(d.x, true) ?? 0) - (d.i0 ?? 0);
    return cal ? workBetween(d.it.timeline.from, addDays(d.it.timeline.from, cal)) : 0;
  };
  const dragging = !!drag;
  useEffect(() => {
    if (!dragging) return undefined;
    document.body.style.cursor = 'grabbing';
    const move = (e) => {
      const d = dragRef.current;
      if (!d) return;
      const next = { ...d, x: e.clientX, y: e.clientY, moved: d.moved || Math.abs(e.clientX - d.x0) + Math.abs(e.clientY - d.y0) > 4 };
      dragRef.current = next;
      setDrag(next);
    };
    const up = (e) => {
      const d = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      if (!d) return;
      if (!d.moved) { openTask(d.it, data); return; }
      if (d.group) { moveRef.current(groupShift({ ...d, x: e.clientX })); return; }
      const t = target({ ...d, x: e.clientX, y: e.clientY });
      if (!t || !data.people[t.owner]) return;
      const { it } = d;
      const reassigned = !it.people.includes(t.owner);
      if (t.from === it.timeline?.from && t.to === it.timeline?.to && !reassigned) return;
      const next = { timeline: { from: t.from, to: t.to } };
      if (reassigned) next.people = [...it.people.filter(p => p !== d.ownerId), t.owner];
      writes.save(it, next, data);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => { document.body.style.cursor = ''; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  }, [dragging, data, writes, cols]); // eslint-disable-line react-hooks/exhaustive-deps

  const ghost = (() => {
    if (!drag?.moved || drag.group) return null;
    const t = target(drag);
    if (!t) return { floating: true };
    const blocked = !!checkSchedule(data, [t.owner], t.from, t.to).error;
    return { ...t, blocked };
  })();

  const liveShift = drag?.group && drag.moved ? groupShift(drag) : shift;
  const plan = planFor(liveShift);
  const planBy = new Map(plan.map(x => [keyOf(x.it), x]));

  const hoverOn = (e, it) => {
    if (drag) return;
    clearTimeout(hoverTimer.current);
    const { clientX: x, clientY: y } = e;
    hoverTimer.current = setTimeout(() => setHover({ it, x, y }), 380);
  };
  const hoverOff = () => { clearTimeout(hoverTimer.current); setHover(null); };

  if (error && !data) return <div className="my-4 px-4 py-3 rounded-2xl bg-red-50 text-red-700 text-sm flex items-center gap-2"><AlertTriangle size={16} /> {error}</div>;

  const byBrand = f.colorBy === 'brand';
  const legend = byBrand && data ? brandsOf(rows.flatMap(r => r.bars.map(b => b.it))) : [];
  let lastRole = null;
  return (
    <div className={`flex flex-col gap-3 select-none ${picked.length && !readOnly ? 'pb-28' : ''}`}>
      {data && <WorkStats items={data.items || []} />}
      <div className="flex flex-wrap items-center gap-2">
        <Seg value={role} onChange={setRole} options={[['all', 'Everyone'], ['design', 'Designers'], ['video', 'Video editors']]} size="md" />
        <div className="flex items-center gap-0.5 ml-1 bg-white rounded-xl border border-gray-200 p-0.5">
          <button type="button" onClick={() => setStart(s => addDays(s, -7))} title="Previous week (←)" className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-600"><ChevronLeft size={16} /></button>
          <button type="button" onClick={() => setStart(sundayOf(today))} title="This week (T)" className={`text-xs font-semibold px-2.5 py-1.5 rounded-lg ${start === sundayOf(today) ? 'text-[#0808f8]' : 'text-gray-700 hover:bg-gray-100'}`}>Today</button>
          <button type="button" onClick={() => setStart(s => addDays(s, 7))} title="Next week (→)" className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-600"><ChevronRight size={16} /></button>
        </div>
        <span className="text-sm font-semibold text-[#030b2e] ml-1 tabular-nums">{fmt(start)} – {fmt(end)}</span>
        {loading ? <Loader2 size={14} className="animate-spin text-gray-400" /> : (
          <button type="button" onClick={() => load(true)} title="Reload from Monday" className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-white"><RefreshCw size={13} /></button>
        )}
        <Seg value={weeks} onChange={setWeeks} options={[[1, '1 week'], [2, '2 weeks'], [4, '4 weeks']]} />
        {role !== 'video' && (
          <label className="flex items-center gap-1.5 text-xs font-semibold text-gray-600 ml-1 cursor-pointer">
            <input type="checkbox" checked={showEmails} onChange={e => setShowEmails(e.target.checked)} /> <Mail size={13} className="text-[#00a9a5]" /> Email tasks
          </label>
        )}
        {readOnly ? <span className="ml-auto text-[11px] font-semibold text-gray-400">View only — the studio schedules the work</span> : <div className="ml-auto"><AutoPlan onChanged={() => load(true)} /></div>}
        {!readOnly && <button type="button" onClick={() => setPicking(!picking)} aria-pressed={picking}
          title="Pick several tasks and move them together · or ⌘-click (Ctrl-click) bars any time · Shift-click picks a task and everything after it for that person"
          className={`flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border ${picking ? 'bg-[#0808f8] text-white border-[#0808f8]' : 'bg-white text-gray-700 border-gray-200 hover:border-[#0808f8]/50'}`}>
          <ListChecks size={14} /> {picking ? 'Picking' : 'Select'}
        </button>}
        {!readOnly && <button type="button" onClick={() => setPanel(!panel)}
          className={`flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border ${panel ? 'bg-[#030b2e] text-white border-[#030b2e]' : 'bg-white text-gray-700 border-gray-200 hover:border-[#0808f8]/50'}`}>
          {panel ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />} To schedule
          {toSchedule > 0 && <span className={`tabular-nums rounded-full px-1.5 text-[10px] ${panel ? 'bg-white/20' : 'bg-[#0808f8] text-white'}`}>{toSchedule}</span>}
        </button>}
      </div>
      <div className="text-[11px] text-gray-400 -mt-1">
        {readOnly ? 'Who’s on what, day by day · click a bar for the task · ← → weeks, T today'
          : picking ? 'Click bars to pick them (click again to drop one) · Shift-click picks a task and everything after it for that person · Esc when you’re done'
          : 'Drag a bar to move it · drag its edges to change dates · drop it on someone else to reassign · click for details · ⌘-click (Ctrl-click) several to move them together · ← → weeks, T today · every change goes straight to Monday, with Undo'}
      </div>
      {legend.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 -mt-1 text-[11px] text-gray-600" aria-label="Brand colours">
          <span className="font-semibold text-gray-400">Coloured by brand</span>
          {legend.map(b => <span key={b.label} className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: b.color || '#c4c4c4' }} />{b.label} <span className="text-gray-400 tabular-nums">{b.count}</span></span>)}
          <span className="text-gray-400">· the thin edge shows the status</span>
        </div>
      )}

      {!data ? (
        <div className="py-24 text-center text-gray-400"><Loader2 className="animate-spin inline" /></div>
      ) : (
        <div className="flex items-start gap-3">
          <div className={`flex-1 min-w-0 bg-white rounded-2xl border border-gray-200 overflow-hidden transition-opacity ${loading ? 'opacity-60' : ''}`}>
            <div ref={gridRef} className="relative overflow-x-auto">
              {/* Header */}
              <div className="flex sticky top-0 z-10 bg-white border-b border-gray-200" style={{ width: nameW + cols.total }}>
                <div className={`flex-none ${narrow ? 'px-2' : 'px-4'} py-2 text-[11px] font-bold uppercase tracking-wider text-gray-400 sticky left-0 z-[11] bg-white`} style={{ width: nameW }}>{people.length} {role === 'video' ? 'video editors' : role === 'design' ? 'designers' : 'people'}</div>
                {days.map((d, i) => {
                  const hol = (data.holidays || []).find(h => h.start <= d && h.end >= d);
                  const we = dow(d) > 4;
                  return (
                    <div key={d} title={hol ? hol.name || 'Holiday' : fmt(d)}
                      className={`flex-none text-center py-2 text-[11px] border-l ${dow(d) === 0 ? 'border-gray-300' : 'border-gray-100'} ${hol ? 'bg-gray-100' : ''} ${d === today ? 'text-[#0808f8] font-bold' : we ? 'text-gray-300' : 'text-gray-500 font-semibold'}`}
                      style={{ width: cols.w[i] }}>
                      {we ? DOW[dow(d)][0] : <>{cols.w[i] >= 56 ? DOW[dow(d)] : DOW[dow(d)][0]} <span className="font-normal">{Number(d.slice(8))}</span></>}
                      {hol && !we && <div className="text-[9px] font-semibold text-gray-500 truncate px-1 leading-tight">{cols.w[i] >= 56 ? (hol.name || 'Holiday') : '★'}</div>}
                    </div>
                  );
                })}
              </div>

              {rows.map(({ p, bars, laneCount, load, capacity, booked, free, unscheduled, open, tv }) => {
                const isTarget = ghost && !ghost.floating && ghost.owner === p.id;
                const h = TOP + (laneCount + (isTarget ? 1 : 0)) * LANE_H + 8;
                const header = role === 'all' && p.role !== lastRole;
                lastRole = p.role;
                const outNow = outOn(p, today);
                return (
                  <Fragment key={p.id}>
                    {header && (
                      <div className="flex items-center px-4 py-1.5 bg-gray-50 border-b border-gray-100 text-[10px] font-bold uppercase tracking-wider text-gray-500" style={{ width: nameW + cols.total }}>
                        {p.role === 'video' ? 'Video editors' : 'Designers'}
                      </div>
                    )}
                    <div ref={el => rowRefs.current.set(p.id, el)} className={`flex border-b border-gray-100 transition-colors ${isTarget ? (ghost.blocked ? 'bg-red-50/60' : 'bg-[#0808f8]/[0.04]') : ''}`} style={{ width: nameW + cols.total, minHeight: h }}>
                      <div className={`flex-none ${narrow ? 'px-2' : 'px-4'} py-2.5 flex flex-col gap-1.5 border-r border-gray-100 sticky left-0 z-[5] bg-white`} style={{ width: nameW }}>
                        <div className={`flex items-center ${narrow ? 'gap-1.5' : 'gap-2.5'}`}>
                          <Avatar person={p} size={narrow ? 24 : 30} />
                          <div className="min-w-0 flex-1">
                            <div className={`${narrow ? 'text-[12.5px]' : 'text-sm'} font-semibold text-gray-900 truncate flex items-center gap-1.5`}>
                              {narrow ? first(p.name) : p.name}{outNow && <span title={outNow.name || 'Out today'}><Plane size={11} className="text-gray-400" /></span>}
                            </div>
                            <div className="text-[11px] text-gray-400 truncate">{open} open{unscheduled.length ? ' · ' : ''}
                              {unscheduled.length > 0 && <button type="button" onClick={() => { setPanel(true); setPanelWho(p.id); }} className="text-[#0808f8] hover:underline">{unscheduled.length} to schedule</button>}
                            </div>
                          </div>
                        </div>
                        <div className={narrow ? 'hidden' : ''} title={`${Math.round(booked * 100)}% of ${first(p.name)}’s capacity in these weeks (${perWeek(data, p.role)} tasks a week · a TV production is a full day · carry-overs from an earlier week don’t count)`}>
                          <div className="h-1.5 rounded-full bg-gray-100 overflow-hidden">
                            <div className="h-full rounded-full" style={{ width: `${Math.min(100, booked * 100)}%`, background: booked > 1 ? '#e2445c' : booked > 0.85 ? '#fdab3d' : '#0808f8' }} />
                          </div>
                          <div className="flex justify-between text-[10px] text-gray-400 mt-0.5">
                            <span>{Math.round(booked * 100)}% booked</span>
                            {free.length > 0 && <span className="text-emerald-600 truncate ml-1">free {free.map(fmtDow).join(', ')}</span>}
                          </div>
                        </div>
                      </div>
                      <div className="relative flex-none" style={{ width: cols.total }}>
                        {/* Day cells: weekends, vacations, today, load */}
                        {days.map((d, i) => {
                          const o = outOn(p, d);
                          const ld = load[d];
                          const over = ld > capacity + 1e-9;
                          const tvDay = tv.has(d);
                          const we = dow(d) > 4;
                          return (
                            <div key={d} className={`absolute top-0 bottom-0 border-l ${dow(d) === 0 ? 'border-gray-200' : 'border-gray-100'}`} style={{
                              left: cols.x[i], width: cols.w[i],
                              background: o ? 'repeating-linear-gradient(135deg,#eceef2 0 6px,#e2e4ea 6px 12px)' : we ? 'repeating-linear-gradient(135deg,#fafafa 0 5px,#f3f4f6 5px 10px)' : d === today ? 'rgba(8,8,248,.04)' : undefined,
                            }}>
                              {o && !we ? (
                                <div className="text-[10px] text-gray-400 font-semibold flex items-center justify-center gap-1 pt-1.5" title={o.name || 'Out'}><Plane size={10} /> {cols.w[i] >= 56 ? (o.type === 'holiday' ? 'Holiday' : 'Off') : ''}</div>
                              ) : tvDay && !we && !over ? (
                                <div className="flex justify-center pt-1.5">
                                  <span title={`A TV production — the only thing ${first(p.name)} does this day`} className="text-[10px] font-bold rounded-full px-1.5 bg-[#030b2e] text-white">TV</span>
                                </div>
                              ) : ld > 0 && !we ? (
                                <div className="flex justify-center pt-1.5">
                                  <span title={tvDay ? `A TV production day — anything else on top of it is too much` : `${Math.round(ld * 10) / 10} tasks’ worth of work · capacity ${Math.round(capacity * 10) / 10} a day (${perWeek(data, p.role)} a week)`}
                                    className={`text-[10px] font-bold rounded-full px-1.5 min-w-[22px] text-center ${over ? 'bg-red-500 text-white' : 'bg-[#0808f8]/10 text-[#0808f8]'}`}>
                                    {Math.round(ld * 10) / 10}
                                  </span>
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                        {/* Bars */}
                        {bars.map(({ it, from, to, lane }) => {
                          const moving = drag?.moved && drag.it.id === it.id && drag.mode !== 'tray';
                          const late = it.open && it.deadline && it.deadline < today;
                          const dl = it.deadline && it.deadline >= from && it.deadline <= to && it.deadline !== to ? it.deadline : null;
                          const w = spanW(from, to) - 4;
                          const bg = byBrand ? it.brand?.color || '#888' : it.status.color || '#888';
                          const isPicked = sel.has(keyOf(it));
                          const leaving = isPicked && planBy.has(keyOf(it));   // a move is being previewed: the dashed outline shows where it lands
                          return (
                            <div key={`${it.board}:${it.id}`} onPointerDown={(e) => onPointerDown(e, it, 'move', p.id)} onPointerEnter={(e) => hoverOn(e, it)} onPointerLeave={hoverOff}
                              onContextMenu={(e) => { if (e.ctrlKey) e.preventDefault(); }}
                              className={`absolute rounded-lg text-[11px] font-semibold flex items-center ${picking ? 'cursor-pointer' : 'cursor-grab'} group overflow-hidden ${moving || leaving ? 'opacity-30' : 'hover:brightness-110 hover:shadow-md'} ${!it.open ? 'opacity-55' : 'shadow-sm'} ${it.board === 'retention' ? 'ring-2 ring-[#00a9a5]/60' : ''}`}
                              style={{ left: xOf(from) + 2, width: w, top: TOP + lane * LANE_H, height: LANE_H - 6, background: bg, color: byBrand ? textOn(bg) : '#fff', ...(isPicked ? { boxShadow: '0 0 0 2px #fff, 0 0 0 4px #0808f8', zIndex: 2 } : {}) }}>
                              <span className="absolute left-0 top-0 bottom-0 w-1" style={{ background: (byBrand ? it.status.color : it.product?.color) || 'transparent' }} title={byBrand ? it.status.label : undefined} />
                              <span onPointerDown={(e) => onPointerDown(e, it, 'left', p.id)} className="absolute left-0 top-0 bottom-0 w-2.5 cursor-ew-resize opacity-0 group-hover:opacity-100 bg-black/25 z-[1]" />
                              <span className="pl-2.5 pr-2 truncate flex items-center gap-1">
                                {isPicked && <span className="flex-none w-3.5 h-3.5 rounded-full bg-white grid place-items-center" title="Picked — move it with the others"><Check size={9} strokeWidth={4} className="text-[#0808f8]" /></span>}
                                {!it.open && <Check size={11} className="flex-none" />}
                                {it.board === 'retention' && <Mail size={10} className="flex-none" />}
                                {it.division === 'tv' && <span className="flex-none opacity-80">TV ·</span>}
                                <span className="truncate">{it.title || it.name}</span>
                                {w > 220 && it.product?.label && it.product.label !== '-' && <span className="font-normal opacity-75 truncate">· {it.product.label}</span>}
                                {byBrand && w > 300 && it.brand?.label && <span className="font-normal opacity-75 truncate">· {it.brand.label}</span>}
                              </span>
                              {dl && <span className="absolute top-0 bottom-0 w-0.5 bg-white/90" style={{ left: xOf(dl) - xOf(from) + cols.w[cols.idx.get(dl)] - 2 }} title={`Deadline ${fmt(dl)}`} />}
                              {late ? (
                                <span className={`ml-auto mr-1.5 flex-none rounded bg-red-600 text-white font-bold ${w > 110 ? 'text-[9px] px-1 py-px' : 'w-2 h-2 rounded-full'}`} title={`Overdue — deadline was ${fmt(it.deadline)}`}>{w > 110 ? 'LATE' : ''}</span>
                              ) : it.deadline && it.deadline < it.timeline.to && it.open ? <Flag size={11} className="ml-auto mr-2 flex-none" title={`Ends after its deadline (${fmt(it.deadline)})`} /> : null}
                              <span onPointerDown={(e) => onPointerDown(e, it, 'right', p.id)} className="absolute right-0 top-0 bottom-0 w-2.5 cursor-ew-resize opacity-0 group-hover:opacity-100 bg-black/25 z-[1]" />
                            </div>
                          );
                        })}
                        {/* Where the picked tasks land */}
                        {plan.filter(x => x.it.people.includes(p.id) && x.to >= start && x.from <= end).map(x => {
                          const a = x.from < start ? start : x.from;
                          const b = x.to > end ? end : x.to;
                          const lane = bars.find(bb => keyOf(bb.it) === keyOf(x.it))?.lane ?? 0;
                          return (
                            <div key={`land:${keyOf(x.it)}`} className={`absolute rounded-lg border-2 border-dashed pointer-events-none flex items-center px-2 text-[11px] font-bold ${x.blocked ? 'border-red-500 bg-red-50 text-red-600' : 'cp-land border-[#0808f8] text-[#0808f8]'}`}
                              style={{ left: xOf(a) + 2, width: Math.max(28, spanW(a, b) - 4), top: TOP + lane * LANE_H, height: LANE_H - 6, zIndex: 6 }}>
                              <span className="truncate">{x.blocked ? `${first(p.name)} is off — stays` : `${fmt(x.from)}${x.to !== x.from ? ` – ${fmt(x.to)}` : ''} · ${x.it.title || x.it.name}`}</span>
                              {x.late && !x.blocked && <Flag size={11} className="ml-auto flex-none text-red-500" title={`Ends after its deadline (${fmt(x.it.deadline)})`} />}
                            </div>
                          );
                        })}
                        {/* Ghost */}
                        {isTarget && ghost.from && (
                          <div className={`absolute rounded-lg border-2 border-dashed pointer-events-none flex items-center px-2 text-[11px] font-bold ${ghost.blocked ? 'border-red-500 bg-red-50 text-red-600' : 'border-[#0808f8] bg-[#0808f8]/10 text-[#0808f8]'}`}
                            style={{ left: xOf(ghost.from) + 2, width: Math.max(28, spanW(ghost.from, ghost.to) - 4), top: TOP + laneCount * LANE_H, height: LANE_H - 6, zIndex: 5 }}>
                            <span className="truncate">{ghost.blocked ? `${first(p.name)} is off` : `${fmt(ghost.from)}${ghost.to !== ghost.from ? ` – ${fmt(ghost.to)}` : ''}${drag.it.people.includes(p.id) ? '' : ` → ${first(p.name)}`}`}</span>
                          </div>
                        )}
                        {/* Today line */}
                        {today >= start && today <= end && <div className="absolute top-0 bottom-0 w-0.5 bg-[#0808f8]/50 pointer-events-none" style={{ left: xOf(today) + cols.w[cols.idx.get(today)] / 2 }} />}
                      </div>
                    </div>
                  </Fragment>
                );
              })}
              {!rows.length && <div className="py-16 text-center text-sm text-gray-400">No {role === 'video' ? 'video editors' : role === 'design' ? 'designers' : 'people'} match these filters.</div>}
            </div>
          </div>

          {panel && !readOnly && (
            <SchedulePanel rows={rows} unassigned={unassigned} data={data} q={panelQ} setQ={setPanelQ} who={panelWho} setWho={setPanelWho}
              onClose={() => setPanel(false)} onGrab={onPointerDown} today={today} byBrand={byBrand} all={all}
              onSchedule={(it, idea) => {
                const next = { timeline: { from: idea.from, to: idea.to } };
                if (!it.people.includes(idea.person)) next.people = [idea.person];
                writes.save(it, next, data);
              }} />
          )}
        </div>
      )}

      {drag?.moved && drag.mode === 'tray' && createPortal(
        <div className="fixed z-[90] pointer-events-none text-[11px] font-semibold px-2.5 py-1.5 rounded-lg text-white shadow-lg max-w-[260px] truncate" style={{ left: drag.x + 10, top: drag.y + 10, background: ghost?.blocked ? '#e2445c' : '#0808f8' }}>
          {ghost?.floating ? `Drop on a person and a day · ${drag.it.title || drag.it.name}` : ghost?.blocked ? 'Day off — pick another day' : `${fmt(ghost.from)} → ${first(data.people[ghost.owner]?.name)}`}
        </div>, document.body)}

      {picked.length > 0 && !readOnly && createPortal(
        <MoveBar picked={picked} n={liveShift} setN={setShift} plan={plan} onMove={() => moveSelected(shift)} onClear={clearSel}
          people={data?.people || {}} start={start} end={end} dragging={!!drag?.group} />, document.body)}

      {hover && !drag && createPortal(<HoverCard it={hover.it} x={hover.x} y={hover.y} data={data} today={today} />, document.body)}

    </div>
  );
}

/**
 * Comes up once tasks are picked (Tomer, 24 Dec 2026): how far to move them — earlier or later, in workdays (Fri/Sat
 * skipped, each keeps its length) — or "start on" a date for the earliest one. The grid shows where each lands first;
 * nothing changes on Monday until Move (one write per task, one Undo for all of them).
 */
function MoveBar({ picked, n, setN, plan, onMove, onClear, people, start, end, dragging }) {
  const [dir, setDir] = useState(1);
  const ref = useRef(null);
  // the Studio's "Updated on Monday · Undo" message sits above this bar while it's open (index.css: body[data-movebar])
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const b = document.body;
    b.dataset.movebar = '1';
    const ro = new ResizeObserver(() => b.style.setProperty('--movebar-h', `${el.offsetHeight}px`));
    ro.observe(el);
    return () => { ro.disconnect(); delete b.dataset.movebar; b.style.removeProperty('--movebar-h'); };
  }, []);
  const sign = n < 0 ? -1 : n > 0 ? 1 : dir;
  const count = Math.abs(n);
  const setCount = (c) => setN(sign * Math.max(0, Math.min(60, Math.round(Number(c) || 0))));
  const flip = (d) => { setDir(d); setN(d * count); };
  const earliest = picked.reduce((a, it) => (!a || it.timeline.from < a.timeline.from ? it : a), null);
  const names = [...new Set(picked.flatMap(it => it.people))].map(id => first(people[id]?.name)).filter(Boolean);
  const outside = picked.filter(it => it.timeline.to < start || it.timeline.from > end).length;
  const blocked = plan.filter(x => x.blocked);
  const late = plan.filter(x => x.late && !x.blocked);
  const ok = plan.length - blocked.length;
  const newStart = n ? shiftWork(earliest.timeline.from, n) : earliest.timeline.from;
  const offNames = [...new Set(blocked.flatMap(x => x.it.people.filter(id => people[id]?.out?.length)))].map(id => first(people[id]?.name));
  const btn = 'h-7 min-w-[26px] px-1 rounded-lg grid place-items-center text-white/80 hover:text-white hover:bg-white/10 disabled:opacity-30';
  return (
    <div ref={ref} onPointerDown={e => e.stopPropagation()} role="dialog" aria-label="Move the picked tasks"
      className="fixed left-1/2 -translate-x-1/2 bottom-4 z-[94] w-[min(1120px,96vw)] rounded-2xl bg-[#030b2e] text-white shadow-2xl px-3.5 py-2.5 flex flex-col gap-1.5 select-none">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <span className="flex items-center gap-1.5 text-sm font-semibold flex-none" title={names.join(', ')}>
          <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#0808f8] grid place-items-center text-[12px] tabular-nums">{picked.length}</span>
          picked
        </span>
        <span className="text-[11px] text-white/50 truncate max-w-[150px]">{names.join(', ')}{outside ? ` · ${outside} outside these weeks` : ''}</span>
        <span className="w-px h-5 bg-white/15 mx-1" />
        <MoveHorizontal size={15} className="text-white/60" />
        <div className="flex items-center rounded-xl bg-white/10 p-0.5">
          <button type="button" className={btn} onClick={() => setCount(count - 1)} disabled={!count} aria-label="One workday less"><Minus size={13} /></button>
          <input type="number" min={0} max={60} value={count} aria-label="Workdays"
            onChange={e => setCount(e.target.value)} onFocus={e => e.target.select()}
            onKeyDown={e => { if (e.key === 'Enter' && n && ok) onMove(); if (e.key === 'Escape') onClear(); }}
            className="w-9 bg-transparent text-center text-sm font-bold tabular-nums outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" />
          <button type="button" className={btn} onClick={() => setCount(count + 1)} aria-label="One workday more"><Plus size={13} /></button>
        </div>
        <span className="text-sm">workday{count === 1 ? '' : 's'}</span>
        <div className="flex items-center rounded-xl bg-white/10 p-0.5 text-xs font-semibold">
          {[[-1, '← Earlier'], [1, 'Later →']].map(([d, label]) => (
            <button key={d} type="button" onClick={() => flip(d)} className={`px-2.5 h-7 rounded-lg ${sign === d ? 'bg-white text-[#030b2e]' : 'text-white/70 hover:text-white'}`}>{label}</button>
          ))}
        </div>
        <div className="flex items-center gap-1 text-[11px]">
          {[[1, '1 day'], [5, '1 week'], [10, '2 weeks']].map(([c, label]) => (
            <button key={c} type="button" onClick={() => setCount(c)} className={`px-2 h-6 rounded-full border ${count === c ? 'border-white text-white' : 'border-white/20 text-white/60 hover:text-white hover:border-white/50'}`}>{label}</button>
          ))}
        </div>
        <label className="flex items-center gap-1.5 text-[11px] text-white/60">or start on
          <input type="date" value={newStart} title="The earliest picked task starts this day; the others keep their distance from it"
            onChange={e => e.target.value && setN(workBetween(earliest.timeline.from, e.target.value))}
            className="bg-white/10 rounded-lg px-1.5 h-7 text-white text-xs [color-scheme:dark]" />
        </label>
        <div className="ml-auto flex items-center gap-1 flex-none">
          <button type="button" onClick={onMove} disabled={!n || !ok || dragging}
            className="h-8 px-3.5 rounded-xl bg-[#0808f8] text-sm font-bold hover:bg-[#2b2bff] disabled:opacity-40 disabled:hover:bg-[#0808f8]">
            {n && ok ? `Move ${ok}` : 'Move'}
          </button>
          <button type="button" onClick={onClear} title="Let go of them (Esc)" aria-label="Clear the picked tasks" className="h-8 w-8 grid place-items-center rounded-xl text-white/60 hover:text-white hover:bg-white/10"><X size={15} /></button>
        </div>
      </div>
      <div className="text-[11px] text-white/55 flex flex-wrap gap-x-3 gap-y-0.5">
        {dragging ? <span className="text-white">Drop to move all {picked.length} {n ? howFar(n) : '— back where they were'}</span>
          : n ? <span><b className="text-white">{howFar(n)}</b> · first one {fmt(earliest.timeline.from)} → <b className="text-white">{fmt(newStart)}</b> · Fri &amp; Sat skipped, each keeps its length</span>
            : <span>Pick how far — dashed outlines show where each lands before anything changes</span>}
        {blocked.length > 0 && <span className="text-amber-300 inline-flex items-center gap-1"><AlertTriangle size={11} /> {blocked.length} would start or end on a day off{offNames.length ? ` (${offNames.join(', ')})` : ''} — {blocked.length === 1 ? 'it stays' : 'they stay'} put</span>}
        {late.length > 0 && <span className="text-red-300 inline-flex items-center gap-1"><Flag size={11} /> {late.length} would end after {late.length === 1 ? 'its' : 'their'} deadline</span>}
        {!dragging && <span className="ml-auto text-white/35 hidden lg:inline">← → a workday · Shift ← → a week · Enter moves · Esc lets go · or drag a picked bar</span>}
      </div>
    </div>
  );
}

/** Everything not on the timeline yet — drag a card onto a person and a day.
 *  Smart order by default (overdue → due soon → priority → TV → waiting longest); or group by due date, priority, brand, requester or person. */
function SchedulePanel({ rows, unassigned, data, q, setQ, who, setWho, onClose, onGrab, today, byBrand, all, onSchedule }) {
  const [sort, setSortState] = useState(() => { const v = pref(SORT_KEY, 'smart'); return SORTS.some(([k]) => k === v) ? v : 'smart'; });
  const setSort = (v) => { setSortState(v); setPref(SORT_KEY, v); };
  const [quick, setQuick] = useState(null);
  const reqs = data.requesters || {};
  const pool = useMemo(() => poolFor({ unassigned, rows, who }).filter(it => matches(it, q, reqs)), [unassigned, rows, who, q, reqs]);
  const urg = useMemo(() => new Map(pool.map(it => [keyOf(it), urgencyOf(it, today)])), [pool, today]);
  const uOf = (it) => urg.get(keyOf(it)) || urgencyOf(it, today);
  const chips = QUICK.map(x => ({ ...x, n: pool.filter(it => x.test(uOf(it))).length })).filter(x => x.n || quick === x.key);
  const qf = QUICK.find(x => x.key === quick);
  const groups = useMemo(() => groupFor(sort, { unassigned, rows, today, requesters: reqs, who, keep: (it) => matches(it, q, reqs) && (!qf || qf.test(uOf(it))) }),
    [sort, unassigned, rows, today, reqs, who, q, quick, urg]); // eslint-disable-line react-hooks/exhaustive-deps
  const showBrand = sort !== 'brand' && (byBrand || new Set(pool.map(it => it.brand?.label).filter(Boolean)).size > 1);

  // ✨ Ideas: who fits (the brain, from 6 months of finished tickets) and when they have room (from the timeline)
  const [showIdeas, setShowIdeasState] = useState(() => pref(IDEAS_KEY, '1') !== '0');
  const setShowIdeas = (v) => { setShowIdeasState(v); setPref(IDEAS_KEY, v ? '1' : '0'); };
  const [fits, setFits] = useState({});
  const [learned, setLearned] = useState(null);
  const [fitErr, setFitErr] = useState(null);
  const asked = useRef(new Set());
  useEffect(() => {
    if (!showIdeas) return;
    const want = pool.filter(it => ['video', 'design'].includes(it.board) && !asked.current.has(keyOf(it))).slice(0, 150);
    if (!want.length) return;
    want.forEach(it => asked.current.add(keyOf(it)));
    studioApi.fit(want.map(it => ({ key: keyOf(it), board: it.board, type: it.type?.label || '', product: it.product?.label || '', brand: it.brand?.label || '',
      platform: it.platform || '', department: it.department?.label || '', requested_by: it.requested_by || [] })))
      .then(r => { setFits(f => ({ ...f, ...r.fits })); setLearned(r.learned); setFitErr(null); })
      .catch(e => { want.forEach(it => asked.current.delete(keyOf(it))); setFitErr(e.message); });
  }, [pool, showIdeas]); // eslint-disable-line react-hooks/exhaustive-deps
  const loads = useMemo(() => Object.fromEntries(Object.entries(data.people || {}).map(([id, p]) => [id, loadByDay(all, id, perDay(data, p.role))])), [all, data]);
  const ideasOf = (it) => (showIdeas && ['video', 'design'].includes(it.board) && (fits[keyOf(it)] || it.people.length)
    ? ideasFor(it, { fits: fits[keyOf(it)], data, loads, today }) : null);
  return (
    <aside className="hidden md:flex w-[300px] flex-none bg-white rounded-2xl border border-gray-200 flex-col sticky top-2 max-h-[calc(100vh-140px)]">
      <div className="px-3 pt-3 pb-2 border-b border-gray-100">
        <div className="flex items-center gap-2 mb-2">
          <span className="text-sm font-bold text-[#030b2e]">To schedule</span>
          <span className="text-[11px] text-gray-400">drag onto a person + day</span>
          <button type="button" onClick={onClose} className="ml-auto p-1 rounded-md hover:bg-gray-100 text-gray-400"><X size={14} /></button>
        </div>
        <div className="relative">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search name, brand, requester…" className="w-full text-xs pl-8 pr-2 py-1.5 rounded-lg border border-gray-200 focus:outline-none focus:border-[#0808f8]/50" />
        </div>
        <label className="mt-2 flex items-center gap-2 text-[11px] text-gray-500">
          <ArrowUpDown size={12} className="text-gray-400 flex-none" />
          <span className="flex-none">Sort by</span>
          <select value={sort} onChange={e => setSort(e.target.value)}
            className="flex-1 min-w-0 text-xs font-semibold text-[#030b2e] bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 focus:outline-none focus:border-[#0808f8]/50 cursor-pointer">
            {SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        {chips.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {chips.map(x => (
              <button key={x.key} type="button" onClick={() => setQuick(quick === x.key ? null : x.key)}
                className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border transition-colors ${quick === x.key ? 'bg-[#030b2e] border-[#030b2e] text-white' : x.key === 'overdue' ? 'border-red-200 bg-red-50 text-red-600 hover:border-red-300' : x.key === 'soon' ? 'border-orange-200 bg-orange-50 text-orange-600 hover:border-orange-300' : 'border-gray-200 bg-gray-50 text-gray-600 hover:border-gray-300'}`}>
                {x.label} <span className="tabular-nums opacity-70">{x.n}</span>{quick === x.key && <X size={9} className="inline ml-0.5 -mt-px" />}
              </button>
            ))}
          </div>
        )}
        <div className="mt-2 flex items-center gap-1.5 text-[10.5px] text-gray-500">
          <Sparkles size={12} className="text-[#0808f8] flex-none" />
          <span className="truncate">{!showIdeas ? 'Ideas are hidden' : fitErr ? 'Ideas unavailable right now' : learned ? `Ideas from ${(learned.video + learned.design).toLocaleString('en-US')} finished tickets` : 'Learning from the last 6 months…'}</span>
          <button type="button" onClick={() => setShowIdeas(!showIdeas)} className="ml-auto flex-none font-semibold text-[#0808f8] hover:underline">{showIdeas ? 'Hide' : 'Show'}</button>
        </div>
        {who && (
          <button type="button" onClick={() => setWho(null)} className="mt-2 text-[11px] font-semibold text-[#0808f8] flex items-center gap-1">
            Only {first(data.people[who]?.name)} · show everyone <X size={11} />
          </button>
        )}
      </div>
      <div className="overflow-y-auto p-2 flex flex-col gap-3">
        {groups.map(g => (
          <div key={g.key}>
            <div className="flex items-center gap-1.5 px-1 mb-1.5 text-[10px] font-bold uppercase tracking-wider text-gray-500">
              {g.person ? <Avatar person={g.person} size={16} />
                : g.requester ? <Avatar person={g.requester} size={16} />
                  : g.tone === 'inbox' ? <Inbox size={12} />
                    : <span className={`w-2 h-2 flex-none ${g.square ? 'rounded-sm' : 'rounded-full'}`} style={{ background: g.dot || TONE[g.tone] || '#c4c4c4' }} />}
              <span className="truncate">{g.title}</span><span className="text-gray-400 tabular-nums">{g.items.length}</span>
            </div>
            {g.note && <div className="px-1 -mt-1 mb-1.5 text-[10px] text-gray-400">{g.note}</div>}
            <div className="flex flex-col gap-1.5">
              {g.items.slice(0, 40).map(it => (
                <ScheduleCard key={keyOf(it)} it={it} u={uOf(it)} data={data} sort={sort} showBrand={showBrand} byBrand={byBrand} today={today}
                  ideas={ideasOf(it)} onSchedule={onSchedule}
                  onGrab={(e) => onGrab(e, it, 'tray', g.person?.id || (it.people.length === 1 ? it.people[0] : null))} />
              ))}
              {g.items.length > 40 && <div className="text-[10px] text-gray-400 text-center py-1">+{g.items.length - 40} more — search or filter to narrow</div>}
            </div>
          </div>
        ))}
        {!groups.length && <div className="text-xs text-gray-400 text-center py-8">{q || quick ? 'Nothing matches.' : 'Everything is on the timeline.'}</div>}
      </div>
    </aside>
  );
}

const TONE = { red: '#e2445c', orange: '#fdab3d', gray: '#c4c4c4' };
const REASON = { red: 'bg-red-50 text-red-600', orange: 'bg-orange-50 text-orange-600', blue: 'bg-[#0808f8]/10 text-[#0808f8]', gray: 'bg-gray-100 text-gray-500' };

function ScheduleCard({ it, u, data, sort, showBrand, byBrand, today, onGrab, ideas, onSchedule }) {
  const late = it.deadline && it.deadline < today;
  const owners = sort !== 'person' ? it.people.map(p => data.people[p]).filter(Boolean) : [];
  const forWho = sort !== 'requester' ? forLine(it, data.requesters) : '';
  // the reasons it's here — minus what the grouping already says
  const why = u.why.filter(w => !(sort === 'priority' && w.tone === 'priority') && !(sort === 'due' && /due|overdue/i.test(w.text)));
  return (
    <div onPointerDown={onGrab}
      className="rounded-lg bg-white border border-gray-200 px-2.5 py-2 cursor-grab hover:border-[#0808f8]/50 hover:shadow-sm active:cursor-grabbing"
      style={byBrand && it.brand?.color ? { boxShadow: `inset 3px 0 0 ${it.brand.color}` } : undefined}>
      <div className="flex items-center gap-1.5 text-[10px] text-gray-500">
        <span className="w-2 h-2 rounded-full flex-none" style={{ background: it.status.color || '#c4c4c4' }} />
        <span className="truncate">{it.status.label}</span>
        {it.board === 'retention' && <Mail size={10} className="text-[#00a9a5]" />}
        {it.deadline && <span className={`ml-auto flex-none ${late ? 'text-red-600 font-semibold' : ''}`}>due {fmt(it.deadline)}</span>}
      </div>
      <div className="text-xs font-semibold text-gray-900 leading-snug mt-0.5" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{it.title || it.name}</div>
      <div className="flex items-center gap-2 mt-1 min-w-0">
        {showBrand && <BrandTag brand={it.brand} />}
        <ProductTag product={it.product} />
        {forWho && <span className="text-[10px] text-gray-400 truncate">for {forWho}</span>}
        {owners.length > 0 && (
          <span className="ml-auto flex -space-x-1.5 flex-none" title={owners.map(p => p.name).join(', ')}>
            {owners.slice(0, 3).map(p => <Avatar key={p.id} person={p} size={16} ring="#fff" />)}
          </span>
        )}
      </div>
      {why.length > 0 && (
        <div className="flex flex-wrap gap-1 mt-1.5">
          {why.map(w => (
            <span key={w.text} className={`text-[10px] font-semibold px-1.5 py-px rounded ${REASON[w.tone] || ''}`}
              style={w.tone === 'priority' ? { background: `${w.color}1f`, color: w.color === '#333333' ? '#030b2e' : w.color } : undefined}>
              {w.text}
            </span>
          ))}
        </div>
      )}
      {ideas?.length > 0 && <Ideas it={it} ideas={ideas} data={data} today={today} onSchedule={onSchedule} />}
    </div>
  );
}

/** ✨ Who should take it and when — the best idea, with a one-click Schedule (Undo like any change); more on request. */
function Ideas({ it, ideas, data, today, onSchedule }) {
  const [more, setMore] = useState(false);
  const [best, ...rest] = ideas;
  return (
    <div className="mt-2 pt-2 border-t border-dashed border-gray-200 flex flex-col gap-1.5" onPointerDown={(e) => e.stopPropagation()}>
      <IdeaRow it={it} idea={best} data={data} today={today} onSchedule={onSchedule} best />
      {more && rest.map(x => <IdeaRow key={x.person} it={it} idea={x} data={data} today={today} onSchedule={onSchedule} />)}
      {rest.length > 0 && (
        <button type="button" onClick={() => setMore(!more)} className="self-start text-[10px] font-semibold text-gray-500 hover:text-[#0808f8] flex items-center gap-0.5">
          {more ? 'Fewer ideas' : `${rest.length} more idea${rest.length === 1 ? '' : 's'}`} <ChevronDown size={11} className={more ? 'rotate-180' : ''} />
        </button>
      )}
    </div>
  );
}

function IdeaRow({ it, idea, data, today, onSchedule, best }) {
  const reasons = (idea.reasons || []).map(r => reasonText(r, data)).filter(Boolean);
  const lead = idea.assigned ? 'has room' : best ? 'fits best' : null;
  return (
    <div className={`flex items-start gap-2 rounded-lg ${best ? 'bg-[#0808f8]/[0.04] -mx-1 px-1 py-1' : ''}`}>
      {best ? <Sparkles size={12} className="text-[#0808f8] mt-1 flex-none" /> : <span className="w-3 flex-none" />}
      <Avatar person={idea.p} size={20} />
      <div className="min-w-0 flex-1">
        <div className="text-[11px] text-gray-800 leading-snug">
          <b>{first(idea.p.name)}</b>{lead ? <span className="text-gray-500"> {lead}</span> : null} · <span className="font-semibold text-[#0808f8]">{whenText(idea, today)}</span>
        </div>
        <div className="text-[10px] text-gray-500 leading-snug" title={reasons.join(' · ')}>
          {reasons.length ? reasons.slice(0, 2).join(' · ') : idea.assigned ? 'first days with room' : 'free soonest'}
          {idea.days > 1 && <span className="text-gray-400"> · {idea.days} days{idea.days_from === 'theirs' ? ', their usual' : ''}</span>}
        </div>
        {idea.tight && <div className="text-[10px] font-semibold text-red-600">ends after the deadline ({fmt(it.deadline)})</div>}
      </div>
      <button type="button" onClick={() => onSchedule(it, idea)} title={`Put it on ${first(idea.p.name)}’s timeline, ${whenText(idea, today)} — Undo is right there`}
        className={`flex-none text-[10px] font-semibold px-2 py-1 rounded-md ${best ? 'bg-[#0808f8] text-white hover:bg-[#0606d0]' : 'border border-gray-200 text-gray-700 hover:border-[#0808f8]/50'}`}>
        Schedule
      </button>
    </div>
  );
}

function HoverCard({ it, x, y, data, today }) {
  const w = 300;
  const left = Math.min(x + 14, window.innerWidth - w - 12);
  const top = Math.min(y + 16, window.innerHeight - 190);
  const late = it.open && it.deadline && it.deadline < today;
  return (
    <div className="fixed z-[85] pointer-events-none bg-white rounded-xl shadow-2xl border border-gray-200 p-3 flex flex-col gap-1.5" style={{ left, top, width: w }}>
      <div className="text-[10px] font-bold uppercase tracking-wider text-[#0808f8]">{it.board === 'retention' ? 'Email task' : it.board === 'video' ? 'Video' : 'Design'}{it.division === 'tv' ? ' · TV' : ''}</div>
      <div className="text-sm font-semibold text-[#030b2e] leading-snug">{it.name}</div>
      <div className="flex flex-wrap items-center gap-2"><StatusPill status={it.status} small /><BrandTag brand={it.brand} /><ProductTag product={it.product} /></div>
      <div className="text-xs text-gray-600">
        {it.timeline?.from ? `${fmt(it.timeline.from)}${it.timeline.to !== it.timeline.from ? ` – ${fmt(it.timeline.to)}` : ''}` : 'Not scheduled'}
        {it.deadline && <span className={late ? 'text-red-600 font-semibold' : ''}> · due {fmt(it.deadline)}</span>}
      </div>
      <div className="flex items-center gap-1.5 text-xs text-gray-500">
        {it.people.map(p => data.people[p] && <Avatar key={p} person={data.people[p]} size={18} />)}
        {it.requested_by?.length > 0 && <span className="truncate">for {it.requested_by.map(r => first(data.requesters[r]?.name)).filter(Boolean).join(', ')}</span>}
      </div>
    </div>
  );
}
