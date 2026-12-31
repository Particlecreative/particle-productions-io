// Team HR → Approve timesheets (Tomer, 31 Dec 2026): once a month, everyone who reports to him — full-time hours finished
// or not, the weird days (much more, much less, missing, no clock-out) next to the time off and the tickets of that day,
// "It's fine" / ask the person, and the approval itself, recorded in BambooHR as his.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ChevronDown, Loader2, AlertTriangle, Check, CheckCircle2, Clock, ExternalLink, Send, X, Ticket, TreePalm, Thermometer, RefreshCw, Undo2, Info } from 'lucide-react';
import { hrApi, hoursOn, FULL_DAY_TEXT, fmtHours, fmtTime, fmtDay, initials, colorFor, firstName, ilToday } from '../../lib/hrService';

const TITLE = 'text-[#030b2e] dark:text-gray-100';
const META = 'text-gray-600 dark:text-gray-300';
const MUTED = 'text-gray-500 dark:text-gray-400';
const CARD = 'rounded-3xl bg-white dark:bg-white/[0.03] border border-gray-200 dark:border-white/10';
const BTN = 'inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-[13px] font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed';
const PRIMARY = `${BTN} bg-[#0808f8] hover:bg-[#0606d0] text-white`;
const GHOST = `${BTN} border border-gray-200 dark:border-white/10 bg-white dark:bg-white/5 ${META} hover:bg-gray-50 dark:hover:bg-white/10`;
const shift = (m, n) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 7);
const monthName = (m, year = true) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' });
const CHIP = {
  fix: 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-200', look: 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200',
  note: 'bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-gray-300',
};
const SHORT = { missing: ['missing day', 'missing days'], no_out: ['no clock-out', 'no clock-outs'], long: ['long day', 'long days'], short: ['short day', 'short days'], weekend: ['weekend day', 'weekend days'], off_worked: ['worked on a day off', 'worked on days off'] };

function Avatar({ name, photo, size = 38 }) {
  return photo ? <img src={photo} alt="" className="rounded-full object-cover flex-none" style={{ width: size, height: size }} />
    : <span className="rounded-full flex items-center justify-center text-white font-bold flex-none" style={{ width: size, height: size, background: colorFor(name), fontSize: size * 0.36 }}>{initials(name)}</span>;
}

/** Hours against the full-time month: worked + time off, the rest is what's missing. */
function HoursBar({ sum }) {
  const max = Math.max(sum.target, sum.counted, 1);
  return (
    <div>
      <div className="flex h-2.5 gap-[2px] rounded-full overflow-hidden bg-gray-100 dark:bg-white/10" role="img" aria-label={`${fmtHours(sum.worked)} worked, ${fmtHours(sum.off)} time off, of ${fmtHours(sum.target)}`}>
        <span className="bg-[#0808f8] dark:bg-[#8b8bff]" style={{ width: `${(sum.worked / max) * 100}%` }} title={`Worked ${fmtHours(sum.worked)}`} />
        {sum.off > 0 && <span className="bg-teal-500" style={{ width: `${(sum.off / max) * 100}%` }} title={`Time off ${fmtHours(sum.off)}`} />}
      </div>
      <div className={`mt-1 text-[12px] ${MUTED}`}><b className={TITLE}>{fmtHours(sum.worked)}</b> worked{sum.off > 0 && <> + <b className={TITLE}>{fmtHours(sum.off)}</b> time off</>} of {fmtHours(sum.target)}</div>
    </div>
  );
}

function Gap({ p, ended }) {
  const g = p.sum.gap_so_far;
  if (p.unread) return <span className="inline-flex items-center gap-1 text-[12.5px] font-bold text-rose-700 dark:text-rose-300"><AlertTriangle size={14} />Days didn’t load</span>;
  if (p.sum.full_time === 'ok') return <span className="inline-flex items-center gap-1 text-[12.5px] font-bold text-emerald-700 dark:text-emerald-300"><CheckCircle2 size={14} />{ended ? 'Full-time hours done' : 'On track'}{g >= 2 ? ` · +${fmtHours(g)}` : ''}</span>;
  return <span className="inline-flex items-center gap-1 text-[12.5px] font-bold text-amber-700 dark:text-amber-300"><Clock size={14} />{fmtHours(-g)} short{ended ? '' : ' so far'}</span>;
}

/** The sum behind "short": worked + time off against what the finished days asked for — and why BambooHR's total can differ. */
function Count({ p, ended }) {
  const s = p.sum;
  if (p.unread || s.target_so_far == null) return null;
  const off = p.days.reduce((a, d) => a + (d.off_share || 0), 0);
  const perDay = off && p.sheet ? Math.round(((p.sheet.total_hours - s.worked_so_far) / off) * 10) / 10 : null;   // what BambooHR gave each day off
  const differs = perDay >= 4 && perDay <= 10 && p.days.some(d => d.off_share > 0 && Math.abs(hoursOn(d.date, p.day_hours) - perDay) > 0.05);
  const rows = [['Worked', s.worked_so_far], ...(s.off_so_far > 0 ? [['Time off', s.off_so_far]] : []), ['Expected', s.target_so_far]];
  const g = s.gap_so_far;
  return (
    <div className="mt-5">
      <h3 className={`text-[13.5px] font-bold ${TITLE}`}>How it’s counted{ended ? '' : ' (up to yesterday)'}</h3>
      <dl className={`mt-2 flex flex-col gap-1.5 ${META}`}>
        {rows.map(([k, h]) => <div key={k} className="flex items-center justify-between gap-3"><dt>{k}</dt><dd className="tabular-nums">{fmtHours(h)}</dd></div>)}
        <div className={`flex items-center justify-between gap-3 pt-1.5 border-t border-gray-100 dark:border-white/10 font-bold ${TITLE}`}><dt>{g < 0 ? 'Short' : 'Over'}</dt><dd className="tabular-nums">{fmtHours(Math.abs(g))}</dd></div>
        {p.sheet && <div className="flex items-center justify-between gap-3 mt-1.5"><dt>BambooHR’s total</dt><dd className="tabular-nums">{fmtHours(p.sheet.total_hours)}</dd></div>}
      </dl>
      {differs && <p className={`mt-1.5 text-[12px] leading-relaxed ${MUTED}`}>BambooHR counts each day off as {fmtHours(perDay)}. CP counts the hours of that day.</p>}
    </div>
  );
}

function Status({ p, ended }) {
  const s = p.sheet;
  if (!s) return <span className={`text-[12px] ${MUTED}`}>No timesheet in BambooHR</span>;
  if (s.status === 'APPROVED') {
    return (
      <span className="text-right">
        <span className="inline-flex items-center gap-1 text-[12.5px] font-bold text-emerald-700 dark:text-emerald-300"><CheckCircle2 size={14} />Approved</span>
        <span className={`block text-[11.5px] ${MUTED}`}>{new Date(s.approved_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}{s.changed_after ? ' · hours changed after' : ''}</span>
      </span>
    );
  }
  return <span className={`text-[12px] ${MUTED}`}>{s.status === 'PENDING_APPROVAL' ? 'Waiting for you' : ended ? 'Not open yet' : 'Month not over'}</span>;
}

function DayRow({ d, ticketsState, onCheck, busy }) {
  const [noting, setNoting] = useState(false);
  const [note, setNote] = useState('');
  const Off = d.off_kind === 'sick' ? Thermometer : TreePalm;
  const weird = d.flags.some(f => f.level !== 'note');
  const save = (n) => { setNoting(false); onCheck(d, true, n); };
  return (
    <li className={`py-3 flex flex-col sm:flex-row gap-x-4 gap-y-1.5 ${d.checked ? 'opacity-70' : ''}`}>
      <div className="sm:w-[132px] flex-none flex sm:block items-baseline gap-2">
        <div className={`text-[13.5px] font-bold ${TITLE}`}>{fmtDay(d.date)}</div>
        <div className={`text-[12px] tabular-nums ${MUTED}`}>{d.in ? `${fmtTime(d.in)}–${d.out && !d.no_out ? fmtTime(d.out) : '?'}` : ''}</div>
      </div>
      <div className={`sm:w-[70px] flex-none text-[14px] font-black tabular-nums ${TITLE}`}>{d.hours ? fmtHours(d.hours) : '—'}</div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap gap-1.5">
          {d.off && <span className="inline-flex items-center gap-1 text-[12px] font-semibold px-2 py-0.5 rounded-md bg-teal-50 text-teal-800 dark:bg-teal-500/15 dark:text-teal-200"><Off size={12} />{d.off}{d.off_share > 0 && d.off_share < 1 ? ` (${Math.round(d.off_share * 100)}%)` : ''}</span>}
          {d.holiday && <span className="text-[12px] font-semibold px-2 py-0.5 rounded-md bg-violet-50 text-violet-800 dark:bg-violet-500/15 dark:text-violet-200">{d.holiday}</span>}
          {d.flags.map(f => <span key={f.kind} className={`text-[12px] font-semibold px-2 py-0.5 rounded-md ${CHIP[f.level]}`}>{f.text}</span>)}
        </div>
        {d.tasks.length > 0 && (
          <div className={`mt-1 text-[12.5px] leading-relaxed ${META}`}>
            {d.tasks.slice(0, 4).map((t, i) => <span key={t.id}>{i > 0 && ' · '}{t.url ? <a href={t.url} target="_blank" rel="noopener noreferrer" className="hover:underline">{t.name}</a> : t.name} <span className={MUTED}>{fmtHours(t.hours)}</span></span>)}
            {d.tasks.length > 4 && <span className={MUTED}> · +{d.tasks.length - 4} more</span>}
          </div>
        )}
        {!d.tasks.length && d.moves.length > 0 && <div className={`mt-1 text-[12.5px] ${META}`}>Moved {d.moves.slice(0, 3).map(m => `${m.name} → ${m.to}`).join(' · ')}</div>}
        {ticketsState === 'later' && d.hours > 0 && <div className={`mt-1 text-[12px] ${MUTED}`}>Reading the tickets…</div>}
        {d.checked && <div className="mt-1 text-[12.5px] text-emerald-700 dark:text-emerald-300 flex items-center gap-1"><Check size={13} />Fine{d.checked.note ? ` — ${d.checked.note}` : ''}</div>}
        {noting && (
          <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); save(note); }}>
            <input autoFocus value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Why it’s fine (optional) — shoot day, travel…" className="min-w-0 flex-1 rounded-xl border border-gray-200 dark:border-white/10 bg-white dark:bg-white/5 px-3 py-1.5 text-[13px] dark:text-gray-100" />
            <button type="submit" className={PRIMARY}>Save</button>
          </form>
        )}
      </div>
      {weird && (
        <div className="flex-none flex items-start gap-1.5">
          {d.checked ? <button type="button" disabled={busy} onClick={() => onCheck(d, false)} className={`${GHOST} !py-1.5`}><Undo2 size={13} />Undo</button>
            : !noting && <><button type="button" disabled={busy} onClick={() => save('')} className={`${GHOST} !py-1.5`}><Check size={13} />It’s fine</button><button type="button" onClick={() => setNoting(true)} className={`text-[12px] font-semibold underline-offset-2 hover:underline px-1 py-2 ${MUTED}`}>+ note</button></>}
        </div>
      )}
    </li>
  );
}

function Person({ p, data, open, onToggle, onApprove, onCheck, onAsk, onDayHours, busy }) {
  const [all, setAll] = useState(false);
  const [asking, setAsking] = useState(false);
  const [err, setErr] = useState(null);
  const past = p.days.filter(d => d.date <= data.today);
  const weird = past.filter(d => d.flags.some(f => f.level !== 'note'));
  const list = all ? past.filter(d => d.workday || d.hours) : weird;
  const todo = weird.filter(d => d.needs_look);
  const counts = {};
  for (const d of todo) for (const f of d.flags) if (SHORT[f.kind]) counts[f.kind] = { n: (counts[f.kind]?.n || 0) + 1, level: f.level };
  const offs = {};
  for (const d of p.days) if (d.off_share > 0) offs[d.off] = (offs[d.off] || 0) + d.off_share;
  const can = p.sheet?.status === 'PENDING_APPROVAL';
  const run = async (fn) => { setErr(null); try { await fn(); return true; } catch (e) { setErr(e.message || 'That didn’t work'); return false; } };
  return (
    <section className={CARD}>
      <div className="p-4 sm:p-5 flex flex-col xl:flex-row xl:items-center gap-x-5 gap-y-3">
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex items-center gap-3 xl:w-[230px] flex-none text-left min-w-0">
          <Avatar name={p.name} photo={p.photo_url} />
          <span className="min-w-0"><span className={`block text-[14.5px] font-bold truncate ${TITLE}`}>{p.name}</span><span className={`block text-[12px] truncate ${MUTED}`}>{p.job_title || ''}</span></span>
        </button>
        <div className="xl:w-[250px] flex-none"><HoursBar sum={p.sum} /></div>
        <div className="flex-1 min-w-0 flex flex-wrap items-center gap-1.5">
          <Gap p={p} ended={data.ended} />
          {Object.entries(counts).map(([k, c]) => <span key={k} className={`text-[12px] font-semibold px-2 py-0.5 rounded-md ${CHIP[c.level]}`}>{c.n} {SHORT[k][c.n === 1 ? 0 : 1]}</span>)}
          {Object.entries(offs).map(([k, n]) => <span key={k} className="text-[12px] font-semibold px-2 py-0.5 rounded-md bg-teal-50 text-teal-800 dark:bg-teal-500/15 dark:text-teal-200">{k}: {Math.round(n * 10) / 10}d</span>)}
        </div>
        <div className="flex items-center gap-3 flex-none">
          {can ? <button type="button" disabled={busy} onClick={() => onApprove([p])} className={p.clear ? PRIMARY : GHOST}><Check size={14} />Approve</button> : <Status p={p} ended={data.ended} />}
          <button type="button" onClick={onToggle} aria-label={open ? `Close ${p.name}` : `Show ${p.name}’s days`} className={`p-2 rounded-xl ${MUTED} hover:bg-gray-100 dark:hover:bg-white/5`}><ChevronDown size={18} className={`transition-transform ${open ? 'rotate-180' : ''}`} /></button>
        </div>
      </div>
      {open && (
        <div className="border-t border-gray-100 dark:border-white/10 px-4 sm:px-5 py-4 grid grid-cols-1 xl:grid-cols-[1fr_300px] gap-x-8 gap-y-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className={`text-[13.5px] font-bold ${TITLE}`}>{all ? 'Every day' : weird.length ? 'Days to look at' : 'No weird days'}</h3>
              <button type="button" onClick={() => setAll(v => !v)} className="text-[12.5px] font-semibold text-[#0808f8] dark:text-[#8b8bff] hover:underline">{all ? 'Only the weird ones' : 'Show every day'}</button>
              {p.unread && <span className="text-[12.5px] text-rose-700 dark:text-rose-300">BambooHR has {fmtHours(p.sheet.total_hours)} for {firstName(p.name)} but didn’t send the days — open them in BambooHR.</span>}
            </div>
            {list.length > 0 && <ul className="mt-1 divide-y divide-gray-100 dark:divide-white/10">{list.map(d => <DayRow key={d.date} d={d} ticketsState={data.tickets} busy={busy} onCheck={(day, ok, note) => run(() => onCheck(p, day, ok, note))} />)}</ul>}
            {todo.length > 0 && (
              <div className="mt-3">
                {!asking ? (
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button type="button" disabled={!p.cp_user} onClick={() => setAsking(true)} className={GHOST}><Send size={13} />Ask {firstName(p.name)} to check {todo.length === 1 ? 'it' : `these ${todo.length}`}</button>
                    <span className={`text-[12px] ${MUTED}`}>{p.asked ? `Asked ${new Date(p.asked.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : !p.cp_user ? 'Not in CP yet — ask in Slack' : ''}</span>
                  </div>
                ) : (
                  <div className="rounded-2xl bg-gray-50 dark:bg-white/5 p-3.5">
                    <div className={`text-[13px] ${META}`}>{firstName(p.name)} gets a notification in CP: “Please check your hours in BambooHR before they’re approved: {todo.slice(0, 6).map(d => fmtDay(d.date)).join(', ')}{todo.length > 6 ? ` and ${todo.length - 6} more` : ''}.”</div>
                    <div className="mt-2.5 flex gap-2">
                      <button type="button" disabled={busy} onClick={async () => { if (await run(() => onAsk(p, todo))) setAsking(false); }} className={PRIMARY}><Send size={13} />Send</button>
                      <button type="button" onClick={() => setAsking(false)} className={GHOST}>Cancel</button>
                    </div>
                  </div>
                )}
              </div>
            )}
            {err && <div className="mt-3 text-[13px] text-rose-700 dark:text-rose-300 flex items-center gap-1.5"><AlertTriangle size={14} />{err}</div>}
          </div>
          <aside className="min-w-0 text-[13px]">
            <h3 className={`text-[13.5px] font-bold ${TITLE}`}>What the month went to</h3>
            {data.tickets === 'later' ? <div className={`mt-2 flex items-center gap-1.5 ${MUTED}`}><Loader2 size={13} className="animate-spin" />Reading the tickets…</div>
              : data.tickets === 'error' ? <div className="mt-2 text-amber-800 dark:text-amber-200">Monday didn’t answer — hours only.</div>
                : p.tickets.length ? (
                  <ul className="mt-2 flex flex-col gap-1.5">
                    {p.tickets.slice(0, 8).map(t => (
                      <li key={t.id} className="flex items-center gap-2"><Ticket size={13} className={`flex-none ${MUTED}`} />
                        <a href={t.url || undefined} target="_blank" rel="noopener noreferrer" className={`truncate flex-1 min-w-0 hover:underline ${TITLE}`}>{t.name}</a>
                        <span className={`tabular-nums flex-none ${MUTED}`}>{fmtHours(t.hours)} · {t.days}d</span></li>
                    ))}
                  </ul>
                ) : <div className={`mt-2 ${MUTED}`}>No tickets in Working on Monday this month.</div>}
            <Count p={p} ended={data.ended} />
            <dl className={`mt-4 flex flex-col gap-2 ${META}`}>
              <div className="flex items-center justify-between gap-3"><dt>Normal day</dt><dd>
                <select value={p.day_hours ? String(p.day_hours) : ''} disabled={busy} onChange={(e) => run(() => onDayHours(p, Number(e.target.value) || null))} aria-label={`${p.name}’s normal day`}
                  className="rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-[#1c2230] px-2 py-1 text-[13px]">
                  <option value="">{FULL_DAY_TEXT}</option>
                  {[...new Set([4, 4.5, 5, 6, 7, 7.5, 8, 8.5, 9, 9.5, 10, p.day_hours])].filter(Boolean).sort((a, b) => a - b).map(h => <option key={h} value={String(h)}>{fmtHours(h)} every day</option>)}
                </select></dd></div>
            </dl>
            <a href={p.bamboo_url} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-1.5 font-semibold text-[#0808f8] dark:text-[#8b8bff] hover:underline">Open in BambooHR<ExternalLink size={13} /></a>
          </aside>
        </div>
      )}
    </section>
  );
}

function Confirm({ people, month, busy, results, onYes, onClose }) {
  const notClear = people.filter(p => !p.clear);
  useEffect(() => { const k = (e) => { if (e.key === 'Escape' && !busy) onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [busy, onClose]);
  const failed = results?.results?.filter(r => !r.ok) || [];
  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-[#030b2e]/50" onClick={() => !busy && onClose()}>
      <div role="dialog" aria-modal="true" className="w-full max-w-[460px] max-h-[85vh] overflow-y-auto rounded-3xl bg-white dark:bg-[#161b22] p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        {results ? (
          <>
            <h2 className={`text-[18px] font-black ${TITLE}`}>{results.approved} approved in BambooHR{failed.length ? `, ${failed.length} not` : ''}</h2>
            {failed.length > 0 && <ul className={`mt-3 flex flex-col gap-1.5 text-[13.5px] ${META}`}>{failed.map(r => <li key={r.id}><b>{people.find(p => p.sheet.id === r.id)?.name || 'Someone'}</b>: {r.error}</li>)}</ul>}
            <button type="button" onClick={onClose} className={`${PRIMARY} mt-5 w-full`}>Done</button>
          </>
        ) : (
          <>
            <h2 className={`text-[18px] font-black ${TITLE}`}>Approve {people.length === 1 ? `${people[0].name}’s ${monthName(month, false)}` : `${people.length} timesheets for ${monthName(month, false)}`}?</h2>
            <p className={`mt-1.5 text-[13.5px] ${META}`}>It’s saved in BambooHR as your approval. CP can’t take it back — that’s done in BambooHR.</p>
            <ul className="mt-4 flex flex-col gap-1.5">{people.map(p => <li key={p.id} className={`flex justify-between gap-3 text-[13.5px] ${TITLE}`}><span>{p.name}</span><span className={`tabular-nums ${MUTED}`}>{fmtHours(p.sum.worked)}{p.sum.off ? ` + ${fmtHours(p.sum.off)} off` : ''}</span></li>)}</ul>
            {notClear.length > 0 && <div className="mt-4 rounded-2xl bg-amber-50 dark:bg-amber-500/10 text-amber-900 dark:text-amber-100 px-3.5 py-3 text-[13px]">{notClear.map(p => `${p.name}: ${[p.days_to_look ? `${p.days_to_look} day${p.days_to_look === 1 ? '' : 's'} to look at` : '', p.sum.full_time === 'under' ? `${fmtHours(-p.sum.gap_so_far)} short` : '', p.unread ? 'days didn’t load' : ''].filter(Boolean).join(', ')}`).join(' · ')}</div>}
            <div className="mt-5 flex gap-2">
              <button type="button" disabled={busy} onClick={onYes} className={`${PRIMARY} flex-1`}>{busy ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}Approve{people.length > 1 ? ` ${people.length}` : ''}</button>
              <button type="button" disabled={busy} onClick={onClose} className={GHOST}>Cancel</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function Timesheets({ month: first = null }) {
  const [month, setMonth] = useState(first);
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [open, setOpen] = useState({});
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(null);           // people to approve
  const [results, setResults] = useState(null);
  const turn = useRef(0);
  const order = useRef(null);

  // hours first (fast), then again with the tickets
  const load = useCallback(async (m, { fresh = false, keep = false } = {}) => {
    const n = ++turn.current;
    if (!keep) { order.current = null; setData(null); }
    setErr(null);
    try {
      if (!keep) { const d = await hrApi.sheets(m, { tickets: false, fresh }); if (n !== turn.current) return; setData(d); m = d.month; }
      const d = await hrApi.sheets(m, { fresh: fresh && keep }); if (n === turn.current) setData(d);
    } catch (e) { if (n === turn.current) setErr(e.message || 'Couldn’t load the timesheets'); }
  }, []);
  useEffect(() => { load(month); }, [month, load]);

  // the order stays put while you go through people — it's only sorted again for another month or on Refresh
  const people = useMemo(() => {
    const l = data?.people || [];
    if (order.current?.month !== data?.month) order.current = data ? { month: data.month, ids: l.map(p => p.id) } : null;
    const at = (p) => { const i = order.current?.ids.indexOf(p.id) ?? -1; return i < 0 ? 999 : i; };
    return [...l].sort((a, b) => at(a) - at(b));
  }, [data]);
  const waiting = people.filter(p => p.sheet?.status === 'PENDING_APPROVAL');
  const clear = waiting.filter(p => p.clear);
  const look = people.filter(p => !p.clear && p.sheet?.status !== 'APPROVED');
  const done = people.filter(p => p.sheet?.status === 'APPROVED');
  const cur = data?.month || month || ilToday().slice(0, 7);
  const others = Object.entries(data?.waiting || {}).filter(([m]) => m !== cur);
  const act = async (fn) => { setBusy(true); try { return await fn(); } finally { setBusy(false); } };

  const approve = () => act(async () => {
    try { setResults(await hrApi.approveSheets(ask.map(p => ({ id: p.sheet.id, last_changed_at: p.sheet.last_changed_at })))); } catch (e) { setResults({ approved: 0, results: ask.map(p => ({ id: p.sheet.id, ok: false, error: e.message })) }); }
    load(cur, { fresh: true, keep: true });
  });
  const check = (p, d, ok, note) => act(async () => { await hrApi.checkDay({ employee_id: p.id, date: d.date, ok, note, hours: d.hours }); await load(cur, { keep: true }); });
  const askThem = (p, days) => act(async () => { await hrApi.askAboutDays({ employee_id: p.id, month: cur, days: days.map(d => ({ date: d.date, why: d.flags.find(f => f.level !== 'note')?.text })) }); await load(cur, { keep: true }); });
  const dayHours = (p, h) => act(async () => { await hrApi.setDayHours({ employee_id: p.id, day_hours: h }); await load(cur, { keep: true }); });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex items-center rounded-xl border border-gray-200 dark:border-white/10 bg-white dark:bg-white/5">
          <button type="button" aria-label="Month before" onClick={() => setMonth(shift(cur, -1))} className={`p-2 ${MUTED}`}><ChevronLeft size={16} /></button>
          <span className={`px-1 text-[13.5px] font-bold min-w-[128px] text-center ${TITLE}`}>{monthName(cur)}</span>
          <button type="button" aria-label="Month after" disabled={cur >= ilToday().slice(0, 7)} onClick={() => setMonth(shift(cur, 1))} className={`p-2 disabled:opacity-30 ${MUTED}`}><ChevronRight size={16} /></button>
        </div>
        {others.map(([m, n]) => <button key={m} type="button" onClick={() => setMonth(m)} className={GHOST}>{monthName(m, false)}: {n} waiting</button>)}
        <button type="button" aria-label="Refresh" disabled={busy} onClick={() => load(cur, { fresh: true })} className={`${GHOST} !px-2.5`}><RefreshCw size={15} /></button>
        {clear.length > 0 && <button type="button" disabled={busy} onClick={() => { setResults(null); setAsk(clear); }} className={`${PRIMARY} sm:ml-auto w-full sm:w-auto`}><Check size={15} />Approve the {clear.length === 1 ? 'clear one' : `${clear.length} clear ones`}</button>}
      </div>

      {err && <div className={`${CARD} p-6 text-center`}><AlertTriangle className="mx-auto text-amber-500" size={22} /><div className={`mt-2 text-[14px] font-semibold ${TITLE}`}>{err}</div><button type="button" onClick={() => load(cur, { fresh: true })} className={`${PRIMARY} mt-4`}><RefreshCw size={14} />Try again</button></div>}
      {!data && !err && <div className="flex flex-col gap-3">{[1, 2, 3, 4].map(i => <div key={i} className="h-[86px] rounded-3xl bg-gray-100 dark:bg-white/5 animate-pulse" />)}</div>}
      {data && !err && (
        <>
          <div className={`text-[13.5px] flex flex-wrap items-center gap-x-2 gap-y-1 ${META}`}>
            <b className={TITLE}>{people.length} {people.length === 1 ? 'person' : 'people'}</b>
            {done.length > 0 && <span>· {done.length} approved</span>}
            {look.length > 0 && <span>· {look.length} to look at</span>}
            {people.length - done.length - look.length > 0 && <span>· {people.length - done.length - look.length} clear</span>}
            {data.tickets === 'later' && <span className={`inline-flex items-center gap-1 ${MUTED}`}>· <Loader2 size={12} className="animate-spin" />matching the tickets</span>}
          </div>
          {!waiting.length && done.length < people.length && people.length > 0 && (
            <div className="rounded-2xl bg-[#0808f8]/[0.05] dark:bg-[#8b8bff]/10 px-4 py-3 text-[13.5px] flex gap-2.5 text-[#030b2e] dark:text-gray-100"><Info size={16} className="flex-none mt-0.5 text-[#0808f8] dark:text-[#8b8bff]" />
              <span>BambooHR opens {monthName(cur, false)} for approval {data.ended ? 'soon — it still shows as open' : 'once the month is over'}. You can already go over the days and ask people to fix theirs.</span></div>
          )}
          {people.map(p => <Person key={p.id} p={p} data={data} busy={busy} open={!!open[p.id]} onToggle={() => setOpen(o => ({ ...o, [p.id]: !o[p.id] }))} onApprove={(l) => { setResults(null); setAsk(l); }} onCheck={check} onAsk={askThem} onDayHours={dayHours} />)}
          {!people.length && <div className={`${CARD} py-12 text-center text-[13.5px] ${MUTED}`}>No timesheets for {monthName(cur)}.</div>}
          <p className={`text-[12px] ${MUTED}`}>A full month is its own workdays: {FULL_DAY_TEXT}, 42h a week, without company holidays. That’s 182h in an average month, more or less when a month has more or fewer workdays. Vacation and sick days count as worked. A weird day is {data.rules.long_over}h more or less than normal.</p>
        </>
      )}
      {ask && <Confirm people={ask} month={cur} busy={busy} results={results} onYes={approve} onClose={() => { setAsk(null); setResults(null); }} />}
    </div>
  );
}
