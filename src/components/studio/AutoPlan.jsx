// Workload → Suggestions: the planner suggests dates, a click changes Monday (Tomer, 31 Dec 2026: "it only suggests and
// you click"). One card per task somebody started: its own new dates, and the waiting tasks that would make room.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Sparkles, Loader2, Undo2, AlertTriangle, Minus, Plus, X, Check, ArrowRight, ChevronDown } from 'lucide-react';
import { studioApi } from '../../lib/studioService';
import { useAuth } from '../../context/AuthContext';

const DAY = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const dayText = (d) => (d ? DAY.format(new Date(`${d}T12:00:00Z`)).replace(',', '') : '—');
const span = (t) => (!t?.from ? 'No dates' : t.from === t.to ? dayText(t.from) : `${dayText(t.from)} – ${dayText(t.to)}`);
const when = (iso) => {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
};
const first = (n) => String(n || '').split(' ')[0];
const short = (n) => String(n || '').replace(/\s*\|\s*/g, ' · ');

function Dates({ before, after }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 text-[12.5px] tabular-nums">
      <span className="text-gray-500">{span(before)}</span><ArrowRight size={12} className="text-gray-400" aria-label="to" /><b className="text-[#030b2e]">{span(after)}</b>
    </span>
  );
}

function Row({ r, busy, onDo, onNo }) {
  return (
    <li className="py-2 flex items-start gap-2">
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-semibold text-gray-900 leading-snug line-clamp-2" title={r.item_name}>{short(r.item_name)}</div>
        <Dates before={r.before} after={r.after} />
        <div className="text-[12px] text-gray-500 leading-snug">{r.kind === 'start' ? r.why[0].toUpperCase() + r.why.slice(1) : <>Not started yet{r.deadline ? ` · due ${dayText(r.deadline)}` : ''}</>}</div>
      </div>
      <button type="button" disabled={!!busy} onClick={() => onDo([r.id])} aria-label={`Move “${r.item_name}” to ${span(r.after)}`}
        className="flex-none inline-flex items-center gap-1 text-[12px] font-semibold px-2.5 py-1.5 rounded-lg border border-gray-200 text-[#0808f8] hover:border-[#0808f8]/50 disabled:opacity-40">
        {busy === `do:${r.id}` ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} {r.before ? 'Move' : 'Set dates'}
      </button>
      <button type="button" disabled={!!busy} onClick={() => onNo([r.id])} aria-label={`Leave “${r.item_name}” where it is`} title="Leave it where it is"
        className="flex-none p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 disabled:opacity-40"><X size={14} /></button>
    </li>
  );
}

export default function AutoPlan({ onChanged }) {
  const { isAdmin } = useAuth();
  const [open, setOpen] = useState(false);
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);
  const [more, setMore] = useState(null);   // 'done' | 'how'
  const ref = useRef(null);
  const load = useCallback(() => studioApi.autoplan().then(setSt).catch(e => setErr(e.message)), []);
  useEffect(() => { load(); const t = setInterval(() => { if (!document.hidden) load(); }, 3 * 60 * 1000); return () => clearInterval(t); }, [load]);
  useEffect(() => { if (open) load(); else { setErr(null); setMore(null); } }, [open, load]);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  const s = st?.settings;
  const on = s?.mode === 'on';
  const groups = st?.suggestions || [];
  const count = groups.reduce((a, g) => a + g.rows.length, 0);
  const recent = st?.recent || [];
  const act = async (tag, fn) => {
    setBusy(tag); setErr(null);
    try { const r = await fn(); if (r?.failed?.length) setErr(r.failed.map(f => f.error).join(' · ')); await load(); return r; } catch (e) { setErr(e.message); return null; } finally { setBusy(null); }
  };
  const doIt = async (ids, tag = `do:${ids[0]}`) => { const r = await act(tag, () => studioApi.applyPlan(ids)); if (r?.done?.length) onChanged?.(); };
  const no = (ids, tag = `no:${ids[0]}`) => act(tag, () => studioApi.dismissPlan(ids));
  const save = (patch) => act('save', () => studioApi.saveAutoplan(patch));
  const undo = async (r) => { if (await act(`undo:${r.id}`, () => studioApi.undoAutoplan(r.id))) onChanged?.(); };

  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} title="Dates the planner suggests — nothing moves until you click"
        className={`flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border ${open ? 'bg-[#030b2e] text-white border-[#030b2e]' : 'bg-white text-gray-700 border-gray-200 hover:border-[#0808f8]/50'}`}>
        <Sparkles size={14} className={open ? '' : 'text-[#0808f8]'} /> Suggestions
        {s && !on ? <span className={open ? 'text-white/70' : 'text-gray-400'}>off</span>
          : count > 0 && <span className={`tabular-nums rounded-full px-1.5 text-[10px] ${open ? 'bg-white/20' : 'bg-[#0808f8] text-white'}`}>{count}</span>}
      </button>
      {open && <div className="fixed inset-0 z-[85] bg-[#020617]/40 sm:hidden" onClick={() => setOpen(false)} aria-hidden="true" />}
      {open && (
        <div role="dialog" aria-label="Suggested dates" className="fixed inset-x-3 bottom-3 z-[90] max-h-[82vh] sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:top-[calc(100%+6px)] sm:z-[70] sm:w-[480px] sm:max-h-[min(76vh,720px)] overflow-y-auto bg-white rounded-2xl border border-gray-200 shadow-2xl p-4 text-left select-text">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-bold text-[#030b2e]">Suggested dates</div>
              <div className="text-[12.5px] text-gray-500 mt-0.5">Nothing changes on Monday until you click.</div>
            </div>
            <button type="button" onClick={() => setOpen(false)} className="p-1 rounded-md hover:bg-gray-100 text-gray-400" aria-label="Close"><X size={14} /></button>
          </div>
          {err && <div role="alert" className="mt-2.5 text-[12.5px] text-red-700 bg-red-50 rounded-xl px-3 py-2 flex gap-1.5"><AlertTriangle size={14} className="flex-none mt-0.5" />{err}</div>}
          {!s ? !err && <div className="py-6 text-center text-gray-400"><Loader2 size={16} className="inline animate-spin" /></div> : (
            <>
              {!on ? <div className="py-7 text-center text-[13px] text-gray-500">Suggestions are off.{isAdmin ? ' Turn them on below.' : ''}</div>
                : !groups.length ? <div className="py-7 text-center text-[13px] text-gray-500">Nothing to suggest right now. The next one comes when someone starts a task off its dates, or takes on too much for a day.</div>
                  : groups.map(g => {
                    const start = g.rows.filter(r => r.kind === 'start'), room = g.rows.filter(r => r.kind === 'room'), ids = g.rows.map(r => r.id);
                    return (
                      <section key={g.key} className="mt-3 rounded-2xl border border-gray-200 px-3.5 py-3">
                        <div className="flex items-baseline gap-2">
                          <h3 className="text-[13px] font-bold text-[#030b2e] min-w-0 flex-1">{first(g.person_name) || 'Someone'} started “{short(g.trigger_name)}”</h3>
                          <span className="text-[11.5px] text-gray-400 flex-none tabular-nums">{when(g.at)}</span>
                        </div>
                        {start.length > 0 && <ul>{start.map(r => <Row key={r.id} r={r} busy={busy} onDo={doIt} onNo={no} />)}</ul>}
                        {room.length > 0 && <>
                          <div className="mt-1 pt-2 border-t border-gray-100 text-[12px] font-semibold text-gray-600">Too much for {[...new Set(room.map(r => dayText(r.day)))].join(', ')}. Move {room.length === 1 ? 'this' : 'these'} to a day with room:</div>
                          <ul className="divide-y divide-gray-100">{room.map(r => <Row key={r.id} r={r} busy={busy} onDo={doIt} onNo={no} />)}</ul>
                        </>}
                        {g.warn && <p className="mt-1 text-[12px] text-amber-800 bg-amber-50 rounded-lg px-2.5 py-1.5">{g.warn}</p>}
                        {ids.length > 1 && (
                          <div className="mt-2 flex items-center gap-2">
                            <button type="button" disabled={!!busy} onClick={() => doIt(ids, `all:${g.key}`)} className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold px-3 py-2 rounded-xl bg-[#0808f8] text-white hover:bg-[#0606c8] disabled:opacity-50">
                              {busy === `all:${g.key}` ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Move all {ids.length}
                            </button>
                            <button type="button" disabled={!!busy} onClick={() => no(ids, `noall:${g.key}`)} className="text-[12.5px] font-semibold px-3 py-2 rounded-xl text-gray-600 hover:bg-gray-100 disabled:opacity-50">Leave them all</button>
                          </div>
                        )}
                      </section>
                    );
                  })}

              <div className="mt-3 border-t border-gray-100">
                {[['done', `Moved in the last 7 days${recent.length ? ` (${recent.length})` : ''}`], ['how', 'How it decides, and settings']].map(([k, l]) => (
                  <div key={k} className="border-b border-gray-100 last:border-0">
                    <button type="button" aria-expanded={more === k} onClick={() => setMore(more === k ? null : k)} className="w-full flex items-center py-2.5 text-[12.5px] font-semibold text-gray-700 hover:text-[#030b2e]">
                      {l}<ChevronDown size={14} className={`ml-auto text-gray-400 transition-transform ${more === k ? 'rotate-180' : ''}`} />
                    </button>
                    {more === k && k === 'done' && (
                      <ul className="pb-2 divide-y divide-gray-100">
                        {!recent.length && <li className="text-[12.5px] text-gray-500 pb-2">Nothing yet.</li>}
                        {recent.map(r => (
                          <li key={r.id} className={`py-2 flex items-start gap-2 ${r.undone_at ? 'opacity-60' : ''}`}>
                            <div className="min-w-0 flex-1">
                              <div className="text-[12.5px] font-semibold text-gray-900 truncate" title={r.item_name}>{short(r.item_name)}</div>
                              <Dates before={r.before} after={r.after} />
                              <div className="text-[12px] text-gray-500">{r.undone_at ? `Undone${r.undone_by ? ` by ${first(r.undone_by)}` : ''}` : r.done_by ? `${first(r.done_by)} clicked` : 'Moved by itself, before suggestions'} · {when(r.at)}</div>
                            </div>
                            {!r.undone_at && <button type="button" onClick={() => undo(r)} disabled={!!busy} className="flex-none inline-flex items-center gap-1 text-[12px] font-semibold text-[#0808f8] hover:underline disabled:opacity-40 py-1">
                              {busy === `undo:${r.id}` ? <Loader2 size={12} className="animate-spin" /> : <Undo2 size={12} />} Undo
                            </button>}
                          </li>
                        ))}
                      </ul>
                    )}
                    {more === k && k === 'how' && (
                      <div className="pb-3 text-[12.5px] text-gray-700">
                        <ul className="grid gap-1.5 list-disc pl-4">
                          <li><b>Someone starts a task</b> before or after its planned dates, or without dates: move it to the days they work on it.</li>
                          <li><b>That’s too much for a day</b> (2 tasks for an editor, 4 for a designer, emails included, or anything next to a TV production): move tasks that haven’t started to the first days with room, low priority first.</li>
                          <li><b>Never past a deadline.</b> A task without one waits 10 working days at most.</li>
                          <li><b>Left alone:</b> critical work, work due within 2 days, a task whose dates someone changed in the last 5 working days, and anything you said no to in the last 10.</li>
                        </ul>
                        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                          <div className="flex items-center gap-1 bg-gray-100 rounded-lg p-0.5" role="group" aria-label="Suggestions">
                            {[['on', 'On'], ['off', 'Off']].map(([m, t]) => (
                              <button key={m} type="button" disabled={!isAdmin || !!busy} aria-pressed={s.mode === m} onClick={() => save({ mode: m })}
                                className={`text-xs font-semibold px-3 py-1 rounded-md ${s.mode === m ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'}`}>{t}</button>
                            ))}
                          </div>
                          {[['video_days', 'A video takes'], ['design_days', 'A design takes']].map(([d, l]) => (
                            <span key={d} className="flex items-center gap-1 text-xs text-gray-600">{l}
                              <button type="button" disabled={!isAdmin || !!busy || s[d] <= 1} onClick={() => save({ [d]: s[d] - 1 })} className="p-1 rounded hover:bg-gray-100 disabled:opacity-30" aria-label={`${l} one day less`}><Minus size={11} /></button>
                              <b className="tabular-nums w-3 text-center">{s[d]}</b>
                              <button type="button" disabled={!isAdmin || !!busy || s[d] >= 10} onClick={() => save({ [d]: s[d] + 1 })} className="p-1 rounded hover:bg-gray-100 disabled:opacity-30" aria-label={`${l} one day more`}><Plus size={11} /></button>
                              <span className="text-gray-500">day{s[d] === 1 ? '' : 's'}</span>
                            </span>
                          ))}
                          {!isAdmin && <span className="text-[12px] text-gray-500">Only admins change these</span>}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
