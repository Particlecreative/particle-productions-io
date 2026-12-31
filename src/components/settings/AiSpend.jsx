/**
 * Settings → AI spend (Tomer, 31 Dec 2026: "build the page first, then i'll choose the limit"): what CP pays for AI, on what, the monthly
 * limit that stops it, and what the whole team uses in Higgsfield. Local preview: made-up numbers; ?demo=limit shows a limit, ?demo=full a used-up one.
 */
import { useCallback, useEffect, useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { apiGet, apiPut } from '../../lib/apiClient';
import { demoSpend, demoTeam } from './aiSpendDemo';

const LIVE = !import.meta.env.DEV || import.meta.env.VITE_ME_LIVE === '1';
const api = LIVE ? { read: (m) => apiGet(`/ai-spend${m ? `?month=${m}` : ''}`), team: (m) => apiGet(`/ai-spend/team?month=${m}`), limit: (usd) => apiPut('/ai-spend/limit', { usd }) }
  : { read: async (m) => demoSpend(m), team: async (m) => { await new Promise(r => setTimeout(r, 500)); return demoTeam(m); }, limit: async (usd) => demoSpend(null, usd) };

const SERVICE = { claude: 'Claude', gemini: 'Gemini', elevenlabs: 'ElevenLabs voices', higgsfield: 'Higgsfield pictures' };
const usd = (n) => (n >= 10 || (n && Number.isInteger(n)) ? `$${Math.round(n).toLocaleString('en-US')}` : n >= 0.01 ? `$${n.toFixed(2)}` : n > 0 ? 'under 1¢' : '$0');
const whole = (n) => Math.round(n).toLocaleString('en-US');
const about = (n) => { const step = n >= 10000 ? 100 : n >= 1000 ? 10 : 1; return `$${(Math.round(n / step) * step).toLocaleString('en-US')}`; };
const date = (ymd, opt) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', ...opt });
const monthName = (m, now) => date(`${m}-01`, m.slice(0, 4) === now.slice(0, 4) ? { month: 'long' } : { month: 'long', year: 'numeric' });

/** One bar a day; the day's amount on hover, touch or keyboard. */
function Days({ days, format, label }) {
  const [on, setOn] = useState(null);
  const top = Math.max(...days.map(d => d.v), 0);
  const best = days.find(d => d.v === top);
  const shown = on == null ? best : days[on];
  if (!top) return null;
  return (
    <figure className="mt-4">
      <figcaption className="text-xs text-gray-500 mb-2" aria-live="polite">{on == null ? 'Most in a day: ' : ''}<span className="font-semibold text-gray-800">{format(shown.v)}</span> on {date(shown.day, { weekday: 'short', day: 'numeric', month: 'short' })}</figcaption>
      <div className="flex items-end gap-[2px] h-24 border-b border-gray-200" role="group" aria-label={label} onMouseLeave={() => setOn(null)}>
        {days.map((d, i) => (
          <button key={d.day} type="button" onMouseEnter={() => setOn(i)} onFocus={() => setOn(i)} onBlur={() => setOn(null)} onClick={() => setOn(i)}
            aria-label={`${date(d.day, { day: 'numeric', month: 'long' })}: ${format(d.v)}`} className="flex-1 h-full flex items-end min-w-0 focus:outline-none group">
            <span className={`block w-full rounded-t-[3px] bg-[#0808f8] dark:bg-[#7d7dff] ${on != null && on !== i ? 'opacity-40' : ''} group-focus-visible:ring-2 ring-offset-1 ring-[#0808f8]`} style={{ height: d.v ? `max(2px, ${(d.v / top) * 100}%)` : 0 }} />
          </button>
        ))}
      </div>
      <div className="flex justify-between text-[11px] text-gray-500 mt-1" aria-hidden="true"><span>{date(days[0].day, { day: 'numeric', month: 'short' })}</span><span>{date(days[days.length - 1].day, { day: 'numeric', month: 'short' })}</span></div>
    </figure>
  );
}

const Track = ({ part, tone = 'bg-[#0808f8] dark:bg-[#7d7dff]' }) => (
  <span className="block h-1.5 rounded-full bg-gray-100 overflow-hidden"><span className={`block h-full rounded-full ${tone}`} style={{ width: `${Math.min(100, Math.max(part * 100, part > 0 ? 1 : 0))}%` }} /></span>
);

function Limit({ d, onSaved }) {
  const { limit } = d;
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const id = useId();
  const used = d.months.find(m => m.month === d.now)?.usd || 0;
  const set = limit.usd != null;
  const full = set && used >= limit.usd;
  const save = async (value) => {
    if (value !== null && !(Number(value) >= 1 && Number(value) <= 100000)) { setErr('Write the limit in dollars, from 1 to 100,000'); return; }
    setBusy(true); setErr('');
    try { onSaved(await api.limit(value === null ? null : Number(value))); setEdit(false); setV(''); } catch (e) { setErr(e.message || 'The limit wasn’t saved. Try again'); }
    setBusy(false);
  };
  return (
    <section className="brand-card">
      <h3 className="text-sm font-bold text-gray-900">Monthly limit</h3>
      {set ? (
        <div className="mt-2">
          <p className={`text-sm mb-2 ${full ? 'text-red-600 font-semibold' : 'text-gray-700'}`}>{full ? `The limit of ${usd(limit.usd)} is used up. Paid AI in CP is stopped until the 1st.` : `${usd(used)} of ${usd(limit.usd)} used this month`}</p>
          <Track part={used / limit.usd} tone={full ? 'bg-red-600' : used >= limit.usd * 0.8 ? 'bg-amber-500' : undefined} />
        </div>
      ) : <p className="text-sm text-gray-700 mt-1">No limit yet, so nothing stops.</p>}
      {(!set || edit) && (
        <form className="flex flex-wrap items-center gap-2 mt-3" onSubmit={(e) => { e.preventDefault(); save(v); }}>
          <label htmlFor={id} className="text-sm text-gray-700">Stop at $</label>
          <input id={id} inputMode="decimal" className="brand-input !w-28 max-w-[112px]" value={v} onChange={(e) => setV(e.target.value.replace(/[^\d.]/g, ''))} placeholder={set ? String(limit.usd) : ''} aria-describedby={err ? `${id}-err` : undefined} />
          <span className="text-sm text-gray-700">a month</span>
          <button type="submit" disabled={busy || !v} className="text-sm font-semibold px-4 py-2.5 rounded-lg text-white bg-[#0808f8] hover:opacity-90 disabled:opacity-50">{busy ? 'Saving…' : 'Save limit'}</button>
          {edit && <button type="button" onClick={() => { setEdit(false); setErr(''); }} className="text-sm font-semibold px-3 py-2.5 rounded-lg text-gray-700 hover:bg-gray-100">Cancel</button>}
        </form>
      )}
      {set && !edit && (
        <div className="flex gap-2 mt-3">
          <button type="button" onClick={() => { setEdit(true); setV(String(limit.usd)); }} className="text-sm font-semibold px-3 py-2 rounded-lg border border-gray-200 hover:border-gray-400 bg-white text-gray-800">Change</button>
          <button type="button" disabled={busy} onClick={() => save(null)} className="text-sm font-semibold px-3 py-2 rounded-lg text-gray-700 hover:bg-gray-100">Remove limit</button>
        </div>
      )}
      {err && <p id={`${id}-err`} role="alert" className="text-sm text-red-600 mt-2">{err}</p>}
      <p className="text-xs text-gray-500 mt-3">At the limit CP starts no more paid AI until the 1st. A brief or check that’s already running finishes, the next ones wait and continue by themselves, and everything else says why it stopped. Admins hear at 80% and at the limit.</p>
      {set && limit.set_by && <p className="text-xs text-gray-500 mt-1">Set by {limit.set_by}, {new Date(limit.set_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Jerusalem' })}.</p>}
    </section>
  );
}

function Area({ a, top }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <li className="py-2.5">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls={id} className="w-full text-left">
        <span className="flex items-baseline justify-between gap-3 mb-1.5">
          <span className="text-sm font-semibold text-gray-800 inline-flex items-center gap-1">{a.label}<ChevronDown size={14} className={`text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" /></span>
          <span className="text-sm text-gray-900 tabular-nums"><b>{usd(a.usd)}</b></span>
        </span>
        <Track part={top ? a.usd / top : 0} />
      </button>
      {open && (
        <ul id={id} className="mt-2 ml-1 space-y-1">
          {a.features.map(f => <li key={f.id} className="flex items-baseline justify-between gap-3 text-xs text-gray-600"><span>{f.label} <span className="text-gray-500">· {f.calls.toLocaleString('en-US')} {f.calls === 1 ? 'time' : 'times'}</span></span><span className="tabular-nums">{usd(f.usd)}</span></li>)}
        </ul>
      )}
    </li>
  );
}

function Team({ month, now, credit }) {
  const [t, setT] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let on = true;
    setT(null); setErr('');
    let again;
    const get = (tries) => api.team(month).then((x) => { if (!on) return; setT(x); if (x.reading && tries) again = setTimeout(() => get(tries - 1), 15000); })
      .catch((e) => on && setErr(e.message || 'Higgsfield didn’t answer. Try again in a minute'));
    get(3);
    return () => { on = false; clearTimeout(again); };
  }, [month]);
  const extra = t?.plan ? Math.max(0, t.credits + t.left - t.plan) : 0;
  const List = ({ title, rows }) => (rows?.length ? (
    <div>
      <h4 className="text-xs font-semibold text-gray-500 mb-1">{title}</h4>
      <ul className="divide-y divide-gray-100 dark:divide-white/10">{rows.map(r => <li key={r.key} className="flex items-baseline justify-between gap-3 py-1.5 text-sm"><span className="text-gray-800 truncate">{r.name}</span><span className="text-gray-600 tabular-nums whitespace-nowrap">{whole(r.credits)} <span className="text-gray-500 text-xs">{about(r.credits * credit)}</span></span></li>)}</ul>
    </div>
  ) : null);
  return (
    <section className="brand-card">
      <h3 className="text-sm font-bold text-gray-900">The whole team in Higgsfield</h3>
      {!t ? <p className="text-sm text-gray-500 py-3" role="status">{err || 'Asking Higgsfield, this can take half a minute…'}</p> : (
        <>
          <p className="text-xl font-bold text-gray-900 mt-1">{whole(t.credits)} credits <span className="text-sm font-normal text-gray-600">worth about {about(t.credits * credit)} at ${credit} a credit</span></p>
          <p className="text-sm text-gray-600 mt-1">{t.generations.toLocaleString('en-US')} pictures and videos in {monthName(month, now)}.{t.plan ? ` The plan gives ${whole(t.plan)} credits a month${extra >= 1000 ? `; about ${(Math.round(extra / 1000) * 1000).toLocaleString('en-US')} more were bought` : ''}. ${whole(t.left)} left.` : ''}</p>
          <Days days={t.days.map(x => ({ day: x.day, v: x.credits }))} format={(v) => `${whole(v)} credits`} label="Credits per day" />
          <div className="grid sm:grid-cols-2 gap-x-8 gap-y-4 mt-4">
            <List title="Most used models" rows={t.models.map(m => ({ key: m.name, ...m }))} />
            <List title="Top five people (only you see this)" rows={t.people?.map(p => ({ key: p.email, ...p }))} />
          </div>
          <p className="text-xs text-gray-500 mt-3">People make these in Higgsfield itself, so CP’s limit doesn’t stop them. Higgsfield has its own limits, set there.{t.at ? ` Read ${new Date(t.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' })}.` : ''}</p>
        </>
      )}
    </section>
  );
}

export default function AiSpend() {
  const [month, setMonth] = useState(null);
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const load = useCallback((m) => api.read(m).then((x) => { setD(x); setErr(''); }).catch((e) => setErr(e.message || 'Couldn’t read the AI costs. Try again')), []);
  useEffect(() => { load(month); }, [load, month]);

  if (!d) return <p className="text-sm text-gray-500 py-6" role="status">{err || 'Loading…'}</p>;
  const name = monthName(d.month, d.now);
  const since = d.since && new Date(d.since).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
  const partly = !since || d.month <= since.slice(0, 7);
  return (
    <div className="space-y-4 max-w-[1080px]">
      <section className="brand-card">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-gray-900">CP spent {usd(d.usd)} on AI in {name}</h2>
            <p className="text-sm text-gray-600 mt-0.5">{d.services.filter(s => s.usd > 0).map(s => `${SERVICE[s.service] || s.service} ${usd(s.usd)}`).join(' · ') || 'Nothing so far.'}</p>
            {d.pace != null && <p className="text-sm text-gray-600 mt-0.5">At this pace, about {usd(d.pace)} by the end of the month.</p>}
          </div>
          {d.months.length > 1 && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Month">
              {d.months.slice(0, 6).map(m => (
                <button key={m.month} type="button" aria-pressed={m.month === d.month} onClick={() => setMonth(m.month)}
                  className={`text-xs px-3 py-2 rounded-lg border ${m.month === d.month ? 'border-[#0808f8] dark:border-[#7d7dff] text-gray-900 font-semibold' : 'border-gray-200 text-gray-600 hover:border-gray-400'}`}>{date(`${m.month}-01`, { month: 'short', year: 'numeric' })} · {usd(m.usd)}</button>
              ))}
            </div>
          )}
        </div>
        {err && <p role="alert" className="text-sm text-red-600 mt-3">{err}</p>}
        <Days days={d.days.map(x => ({ day: x.day, v: x.usd }))} format={usd} label="Dollars per day" />
        <p className="text-xs text-gray-500 mt-3">{partly ? `Everything is counted since ${since ? date(since, { day: 'numeric', month: 'long', year: 'numeric' }) : 'today'}. Before that CP only kept the costs of Captain Caption, Medium and Swipe, so ${name} is a little low. ` : ''}Counted from each service’s price list; a bill can differ a little.</p>
      </section>

      <div className="grid lg:grid-cols-2 gap-4 items-start">
        <section className="brand-card">
          <h3 className="text-sm font-bold text-gray-900 mb-1">What it went on</h3>
          {d.areas.length === 0 ? <p className="text-sm text-gray-500 py-2">Nothing in {name}.</p>
            : <ul className="divide-y divide-gray-100 dark:divide-white/10">{d.areas.map(a => <Area key={a.id} a={a} top={d.areas[0].usd} />)}</ul>}
        </section>
        <Limit d={d} onSaved={(x) => { setD(x); setMonth(null); }} />
      </div>
      <Team month={d.month} now={d.now} credit={d.credit_usd} />
    </div>
  );
}
