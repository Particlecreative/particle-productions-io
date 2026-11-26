// The Studio assistant (Tomer, 26 Nov 2026): a chat that floats on the right of the Studio — open / close it any time —
// and moves, reschedules and reassigns tasks from free text: "Move all of Omri's tasks from next week to the week after
// and change the deadlines accordingly". Claude picks the tasks and the kind of change on the server; the dates are
// computed there in code; this panel writes them to Monday at once (like a drag in the Workload) with one Undo.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Sparkles, X, ArrowUp, Loader2, Undo2, Check, AlertTriangle, RotateCcw } from 'lucide-react';
import { studioApi } from '../../lib/studioService';
import { useStudio, fmtDay, firstName } from './writes';
import { addDays } from './Filters';

const OPEN_KEY = 'cp_studio_assistant_open';
const CONFIRM_OVER = 25;   // more tasks than this in one go → ask before saving
const SUGGESTIONS = [
  'Move all of Omri’s tasks from next week to the week after and change the deadlines accordingly',
  'What’s on Doron’s plate next week?',
  'Push everything in Fixes Round by one workday',
  'Give Isaac’s Gravité tasks to Omer',
];
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const span = (tl) => (tl?.from ? `${fmtDay(tl.from)}${tl.to && tl.to !== tl.from ? `–${fmtDay(tl.to)}` : ''}` : 'unscheduled');
const label = (v) => (v && typeof v === 'object' ? v.label : v) || '';

/** One line per change: "Dec 6–8 → Dec 13–15 · deadline Dec 9 → Dec 16 · → Omri". */
function describe(c, people) {
  const out = [];
  if ('timeline' in c.next) out.push(`${span(c.before.timeline)} → ${span(c.next.timeline)}`);
  if ('deadline' in c.next) out.push(c.next.deadline ? `deadline ${c.before.deadline ? `${fmtDay(c.before.deadline)} → ` : ''}${fmtDay(c.next.deadline)}` : 'deadline cleared');
  if (c.next.people) out.push(`→ ${c.next.people.map(id => firstName(people?.[id]?.name) || '?').join(', ') || 'no one'}`);
  if (c.next.status) out.push(`→ ${c.next.status}`);
  return out.join(' · ');
}

export default function StudioAssistant({ data }) {
  const { writes, openTask } = useStudio() || {};
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(OPEN_KEY) === '1'; } catch { return false; } });
  const [msgs, setMsgs] = useState([]);   // { id, role, text, question?, changes?, state?, result?, error? }
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const toggle = (v) => { setOpen(v); try { localStorage.setItem(OPEN_KEY, v ? '1' : '0'); } catch { /* ignore */ } };

  useEffect(() => { if (open) setTimeout(() => inputRef.current?.focus(), 50); }, [open]);
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' }); }, [msgs, busy]);

  // What the assistant reads: open tasks (and anything finished in the last two weeks), the team, each board's statuses
  const view = useMemo(() => {
    if (!data?.items) return null;
    const today = data.today || new Date().toISOString().slice(0, 10);
    const cutoff = addDays(today, -14);
    const all = [...(data.items || []), ...(data.emails || [])].filter(it => it.open !== false || (it.timeline?.to || it.timeline?.from || '') >= cutoff);
    const nameOf = (id) => data.requesters?.[id]?.name || data.people?.[id]?.name || '';
    return {
      byId: new Map(all.map(it => [String(it.id), it])),
      body: {
        tasks: all.map(it => ({
          id: String(it.id), board: it.board, division: it.division, title: it.title || '', name: it.name, people: (it.people || []).map(String),
          timeline: it.timeline || null, deadline: it.deadline || null, status: label(it.status), open: it.open !== false,
          product: label(it.product), requester: (it.requested_by || []).map(nameOf).filter(Boolean).join(', '), priority: label(it.priority).replace(/[^\w\s-]/g, '').trim(),
        })),
        people: Object.values(data.people || {}).map(p => ({ id: String(p.id), name: p.name, division: p.division, out: (p.out || []).map(o => ({ start: o.start, end: o.end })) })),
        statuses: Object.fromEntries(Object.entries(data.boards || {}).map(([b, v]) => [b, (v.statuses || []).map(s => s.label)])),
      },
    };
  }, [data]);

  if (!writes || writes.readOnly) return null;
  const patchMsg = (id, p) => setMsgs(m => m.map(x => (x.id === id ? { ...x, ...p } : x)));

  const apply = async (msgId, changes, summaries) => {
    patchMsg(msgId, { state: 'saving' });
    const items = changes.map(c => view?.byId.get(String(c.id))).filter(Boolean);
    const byId = new Map(changes.map(c => [String(c.id), c]));
    const r = await writes.saveMany(items, (it) => {
      const c = byId.get(String(it.id));
      if (!c) return null;
      const next = {};
      if ('timeline' in c.next) next.timeline = c.next.timeline;
      if ('deadline' in c.next) next.deadline = c.next.deadline;
      if (c.next.people) next.people = c.next.people;
      if (c.next.status) { const s = (data.boards?.[it.board]?.statuses || []).find(x => x.label === c.next.status); if (s) next.status = s; }
      return next;
    }, summaries?.join(' · ') || 'Studio assistant');
    if (!r) { patchMsg(msgId, { state: 'error', error: 'Nothing was saved — Monday refused the change' }); return; }
    patchMsg(msgId, { state: 'done', result: r });
  };

  const undo = async (m) => {
    patchMsg(m.id, { state: 'undoing' });
    const u = await m.result.undo();
    patchMsg(m.id, { state: u?.failed ? 'done' : 'undone', error: u?.failed ? `${u.failed} couldn’t be undone` : null });
  };

  const send = async (raw) => {
    const text = String(raw ?? input).trim();
    if (!text || busy || !view) return;
    setInput('');
    const userMsg = { id: `u${Date.now()}`, role: 'user', text };
    const history = msgs.filter(m => m.text || m.question).map(m => ({ role: m.role, text: m.role === 'assistant' ? [m.text, m.question, m.changes?.length ? `(${m.state === 'undone' ? 'undone' : `changed ${plural(m.changes.length, 'task')}`})` : ''].filter(Boolean).join(' ') : m.text }));
    setMsgs(m => [...m, userMsg]);
    setBusy(true);
    try {
      const r = await studioApi.assistant({ message: text, history, ...view.body });
      const changes = (r.changes || []).filter(c => view.byId.has(String(c.id)));
      const id = `a${Date.now()}`;
      const big = changes.length > CONFIRM_OVER;
      setMsgs(m => [...m, { id, role: 'assistant', text: r.reply, question: r.question, changes, summaries: r.summaries, state: changes.length ? (big ? 'confirm' : 'saving') : null }]);
      if (changes.length && !big) await apply(id, changes, r.summaries);
    } catch (e) {
      setMsgs(m => [...m, { id: `e${Date.now()}`, role: 'assistant', error: e.message || 'Something went wrong' }]);
    } finally { setBusy(false); setTimeout(() => inputRef.current?.focus(), 30); }
  };

  const launcher = (
    <button type="button" onClick={() => toggle(true)} title="Studio assistant — move and change tasks in plain words"
      className="fixed bottom-5 right-5 z-[90] flex items-center gap-2 pl-3.5 pr-4 py-2.5 rounded-full text-white text-sm font-semibold shadow-xl hover:scale-[1.03] transition-transform"
      style={{ background: 'linear-gradient(135deg, #030b2e 0%, #0808f8 100%)' }}>
      <Sparkles size={16} /> Ask the Studio
    </button>
  );

  const panel = (
    <div className="fixed bottom-5 right-5 z-[90] w-[410px] max-w-[calc(100vw-2rem)] h-[min(660px,calc(100vh-6rem))] flex flex-col rounded-3xl border border-gray-200 bg-white shadow-2xl overflow-hidden dark:bg-[#1c2028] dark:border-white/10">
      <div className="flex items-center gap-2.5 px-4 py-3 text-white" style={{ background: 'linear-gradient(135deg, #030b2e 0%, #0808f8 100%)' }}>
        <span className="w-8 h-8 rounded-xl bg-white/15 flex items-center justify-center"><Sparkles size={16} /></span>
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-bold leading-tight">Studio assistant</div>
          <div className="text-[11px] opacity-70 leading-tight">Move, reschedule and reassign tasks in plain words · saves to Monday with Undo</div>
        </div>
        {msgs.length > 0 && <button type="button" onClick={() => setMsgs([])} title="New conversation" className="p-1.5 rounded-lg opacity-70 hover:opacity-100 hover:bg-white/10"><RotateCcw size={15} /></button>}
        <button type="button" onClick={() => toggle(false)} title="Close" className="p-1.5 rounded-lg opacity-70 hover:opacity-100 hover:bg-white/10"><X size={16} /></button>
      </div>

      <div ref={listRef} className="flex-1 overflow-y-auto px-4 py-3 space-y-3 bg-[#f7f8fb] dark:bg-[#15181e]">
        {!msgs.length && (
          <div className="pt-2">
            <div className="text-[13px] text-gray-600 dark:text-gray-300">Tell me what to change — I’ll find the tasks and update Monday right away. You can undo anything.</div>
            <div className="mt-3 flex flex-col gap-2">
              {SUGGESTIONS.map(s => (
                <button key={s} type="button" disabled={!view} onClick={() => send(s)} className="text-left text-[12.5px] px-3 py-2 rounded-2xl border border-gray-200 bg-white text-gray-700 hover:border-[#0808f8] hover:text-[#0808f8] disabled:opacity-50 dark:bg-white/5 dark:border-white/10 dark:text-gray-200">{s}</button>
              ))}
            </div>
            {!view && <div className="mt-3 text-[12px] text-gray-400 flex items-center gap-1.5"><Loader2 size={12} className="animate-spin" /> Loading the boards…</div>}
          </div>
        )}
        {msgs.map(m => (m.role === 'user' ? (
          <div key={m.id} className="flex justify-end"><div dir="auto" className="max-w-[85%] px-3.5 py-2 rounded-2xl rounded-br-md text-[13px] text-white bg-[#0808f8] whitespace-pre-wrap">{m.text}</div></div>
        ) : (
          <div key={m.id} className="flex justify-start">
            <div className="max-w-[92%] w-full rounded-2xl rounded-bl-md bg-white border border-gray-200 px-3.5 py-2.5 text-[13px] text-gray-800 dark:bg-white/5 dark:border-white/10 dark:text-gray-100">
              {m.error && !m.changes && <div className="flex items-start gap-1.5 text-red-600"><AlertTriangle size={14} className="mt-0.5 flex-none" />{m.error}</div>}
              {m.text && <div dir="auto" className="whitespace-pre-wrap">{m.text}</div>}
              {m.question && <div dir="auto" className={`whitespace-pre-wrap ${m.text ? 'mt-1.5' : ''} font-semibold text-[#030b2e] dark:text-white`}>{m.question}</div>}
              {m.changes?.length > 0 && (
                <div className="mt-2.5 rounded-xl border border-gray-100 bg-gray-50 dark:bg-white/5 dark:border-white/10">
                  <div className="max-h-[220px] overflow-y-auto divide-y divide-gray-100 dark:divide-white/5">
                    {m.changes.map(c => {
                      const it = view?.byId.get(String(c.id));
                      const failed = m.result?.failed?.find(f => String(f.id) === String(c.id));
                      return (
                        <div key={c.id} className="px-2.5 py-1.5">
                          <button type="button" onClick={() => it && openTask?.(it)} className="text-left text-[12px] font-semibold text-[#030b2e] hover:text-[#0808f8] truncate block max-w-full dark:text-white">{it?.title || it?.name || c.title || c.id}</button>
                          <div className={`text-[11.5px] ${failed ? 'text-red-600' : 'text-gray-500 dark:text-gray-400'}`}>{failed ? `Not saved — ${failed.error}` : describe(c, data?.people)}</div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-2 px-2.5 py-2 border-t border-gray-100 dark:border-white/10 text-[12px]">
                    {m.state === 'confirm' && <>
                      <span className="text-gray-600 dark:text-gray-300 flex-1">That’s {plural(m.changes.length, 'task')} — go ahead?</span>
                      <button type="button" onClick={() => patchMsg(m.id, { state: 'cancelled' })} className="px-2.5 py-1 rounded-lg text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-white/10">Cancel</button>
                      <button type="button" onClick={() => apply(m.id, m.changes, m.summaries)} className="px-3 py-1 rounded-lg font-semibold text-white bg-[#0808f8] hover:bg-[#0606d0]">Apply</button>
                    </>}
                    {m.state === 'saving' && <span className="text-gray-500 flex items-center gap-1.5"><Loader2 size={12} className="animate-spin" /> Saving to Monday…</span>}
                    {m.state === 'undoing' && <span className="text-gray-500 flex items-center gap-1.5"><Loader2 size={12} className="animate-spin" /> Undoing…</span>}
                    {m.state === 'cancelled' && <span className="text-gray-400">Not applied</span>}
                    {m.state === 'undone' && <span className="text-gray-500 flex items-center gap-1.5"><Undo2 size={12} /> Undone — back as they were</span>}
                    {m.state === 'error' && <span className="text-red-600 flex items-center gap-1.5"><AlertTriangle size={12} /> {m.error}</span>}
                    {m.state === 'done' && <>
                      <span className="text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5 flex-1"><Check size={13} /> {plural(m.result?.ok?.length || 0, 'task')} updated on Monday{m.result?.failed?.length ? ` · ${m.result.failed.length} not saved` : ''}</span>
                      {m.result?.undo && <button type="button" onClick={() => undo(m)} className="flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold text-[#0808f8] hover:bg-[#0808f8]/10"><Undo2 size={12} /> Undo</button>}
                    </>}
                    {m.state === 'done' && m.error && <span className="text-red-600">{m.error}</span>}
                  </div>
                </div>
              )}
            </div>
          </div>
        )))}
        {busy && <div className="flex items-center gap-2 text-[12px] text-gray-400"><Loader2 size={13} className="animate-spin" /> Reading {plural(view?.body.tasks.length || 0, 'task')}…</div>}
      </div>

      <form onSubmit={(e) => { e.preventDefault(); send(); }} className="flex items-end gap-2 p-3 border-t border-gray-200 bg-white dark:bg-[#1c2028] dark:border-white/10">
        <textarea ref={inputRef} dir="auto" rows={1} value={input} disabled={!view}
          onChange={(e) => { setInput(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(120, e.target.scrollHeight)}px`; }}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } if (e.key === 'Escape') toggle(false); }}
          placeholder={view ? 'e.g. Move Omri’s tasks from next week to the week after…' : 'Loading the boards…'}
          className="flex-1 resize-none text-[13px] px-3 py-2 rounded-2xl border border-gray-200 bg-gray-50 focus:bg-white focus:outline-none focus:border-[#0808f8] dark:bg-white/5 dark:border-white/10 dark:text-gray-100" />
        <button type="submit" disabled={busy || !input.trim() || !view} title="Send (Enter)" className="w-9 h-9 flex-none rounded-full flex items-center justify-center text-white bg-[#0808f8] hover:bg-[#0606d0] disabled:opacity-40">
          {busy ? <Loader2 size={16} className="animate-spin" /> : <ArrowUp size={17} />}
        </button>
      </form>
    </div>
  );

  return createPortal(open ? panel : launcher, document.body);
}
