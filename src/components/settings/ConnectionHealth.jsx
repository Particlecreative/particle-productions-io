/**
 * Settings → Connection health (31 Dec 2026): does every service and job CP needs still work, since when not, and what to do.
 * CP looks by itself every few minutes; "Check now" looks at everything at once. What needs a person comes first.
 * Local preview: made-up answers. Add ?demo=down to the address to see problems.
 */
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, AlertTriangle, XCircle, Clock3, MinusCircle, RefreshCw, ArrowRight } from 'lucide-react';
import { apiGet, apiPost } from '../../lib/apiClient';
import { demoHealth } from './connectionHealthDemo';

const LIVE = !import.meta.env.DEV || import.meta.env.VITE_ME_LIVE === '1';
const api = LIVE ? { read: () => apiGet('/connections'), check: () => apiPost('/connections/check', {}) }
  : { read: async () => demoHealth(), check: async () => { await new Promise(r => setTimeout(r, 900)); return demoHealth(); } };

const LOOK = {
  ok: { Icon: CheckCircle2, cls: 'text-green-600', word: 'Works' },
  warn: { Icon: AlertTriangle, cls: 'text-amber-600', word: 'Needs attention' },
  down: { Icon: XCircle, cls: 'text-red-600', word: 'Not working' },
  trying: { Icon: Clock3, cls: 'text-gray-500', word: 'Checking again' },
  waiting: { Icon: Clock3, cls: 'text-gray-500', word: 'Not checked yet' },
  off: { Icon: MinusCircle, cls: 'text-gray-400', word: 'Not set up' },
};
const REASON = { refused: 'Sign-in or key refused', credit: 'Out of credit', unreachable: 'No answer' };
const TZ = 'Asia/Jerusalem';

function ago(iso) {
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: TZ });
}
function sinceWhen(iso) {
  const d = new Date(iso);
  const day = (x) => x.toLocaleDateString('en-CA', { timeZone: TZ });
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TZ });
  return day(d) === day(new Date()) ? `${time} today` : `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: TZ })}, ${time}`;
}
function lasted(a, b) {
  const m = Math.max(1, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000));
  return m < 90 ? `${m} min` : m < 2880 ? `${Math.round(m / 60)} hours` : `${Math.round(m / 1440)} days`;
}

function Fix({ fix, superAdmin }) {
  const cls = 'inline-flex items-center gap-1.5 text-sm font-semibold px-3 py-2 rounded-lg border border-gray-200 hover:border-gray-400 bg-white text-gray-800 whitespace-nowrap';
  if (!fix) return null;
  if (fix.to?.includes('tab=integrations') && !superAdmin) return <span className="text-xs text-gray-500">Only the super admin can fix this one.</span>;
  return fix.to ? <Link to={fix.to} className={cls}>{fix.label} <ArrowRight size={14} /></Link>
    : <a href={fix.href} target="_blank" rel="noreferrer" className={cls}>{fix.label} <ArrowRight size={14} /></a>;
}

function Problem({ c, superAdmin }) {
  const down = c.state === 'down';
  const { Icon, cls } = LOOK[c.state];
  return (
    <li className={`flex flex-wrap items-start gap-x-4 gap-y-3 rounded-xl border px-4 py-3 ${down ? 'bg-red-50 border-red-200' : 'bg-amber-50 border-amber-200'}`}>
      <Icon size={20} className={`${cls} mt-0.5 shrink-0`} aria-hidden="true" />
      <div className="flex-1 min-w-[220px]">
        <p className="text-sm font-bold text-gray-900">{c.name} {down ? `hasn’t worked since ${sinceWhen(c.since)}` : 'needs attention'}</p>
        <p className="text-sm text-gray-700 mt-0.5">{c.says}</p>
        {down && <p className="text-xs text-gray-500 mt-1">Affects: {c.what}</p>}
        {down && c.detail && <details className="text-xs text-gray-500 mt-1"><summary className="cursor-pointer">What the service said</summary><span className="break-words">{c.detail}</span></details>}
      </div>
      <Fix fix={c.fix} superAdmin={superAdmin} />
    </li>
  );
}

function Row({ c }) {
  const look = LOOK[c.trying ? 'trying' : c.state] || LOOK.waiting;
  const says = c.trying ? 'Didn’t answer, checking again' : ['warn', 'down'].includes(c.state) ? look.word : c.says || look.word;
  return (
    <li className="flex items-start gap-3 py-2.5" title={c.checked_at ? `Checked ${ago(c.checked_at)}` : undefined}>
      <look.Icon size={17} className={`${look.cls} mt-0.5 shrink-0`} aria-label={look.word} />
      <div className="min-w-0 flex-1 sm:flex sm:items-baseline sm:justify-between sm:gap-4">
        <div className="min-w-0"><p className="text-sm font-semibold text-gray-800">{c.name}</p><p className="text-xs text-gray-500">{c.what}</p></div>
        <p className={`text-xs text-gray-600 sm:text-right sm:max-w-[45%] shrink-0 mt-0.5 sm:mt-0 ${says === LOOK.ok.word ? 'hidden sm:block' : ''}`}>{says}</p>
      </div>
    </li>
  );
}

export default function ConnectionHealth({ superAdmin }) {
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const load = useCallback(() => api.read().then((x) => { setD(x); setErr(''); }).catch((e) => setErr(e.message || 'Couldn’t read the connections. Try again')), []);
  useEffect(() => { load(); const t = setInterval(() => { if (!document.hidden) load(); }, 60000); return () => clearInterval(t); }, [load]);
  const check = async () => { setBusy(true); setErr(''); try { setD(await api.check()); } catch (e) { setErr(e.message || 'The check didn’t finish. Try again'); } setBusy(false); };

  if (!d) return <p className="text-sm text-gray-500 py-6" role="status">{err || 'Loading…'}</p>;
  const problems = [...d.checks.filter(c => c.state === 'down'), ...d.checks.filter(c => c.state === 'warn')];
  const downs = problems.filter(c => c.state === 'down').length;
  const used = d.checks.filter(c => c.state !== 'off');
  const good = used.filter(c => c.state === 'ok').length;
  const newest = d.checks.map(c => c.checked_at).filter(Boolean).sort().pop();
  const title = !newest ? 'The first check starts in a minute' : downs ? `${downs} ${downs === 1 ? 'connection isn’t' : 'connections aren’t'} working` : problems.length ? `Everything works, ${problems.length} ${problems.length === 1 ? 'thing needs' : 'things need'} attention` : 'Everything works';

  return (
    <div className="space-y-4 max-w-[1080px]">
      <section className="brand-card">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-gray-900">{title}</h2>
            <p className="text-sm text-gray-500 mt-0.5">{newest ? `${good} of ${used.length} fine. Last look ${ago(newest)}.` : 'CP looks at every service by itself.'} If one stops, admins get a message.</p>
          </div>
          <button type="button" onClick={check} disabled={busy} className="inline-flex items-center gap-2 text-sm font-semibold px-4 py-2.5 rounded-lg text-white bg-[#0808f8] hover:opacity-90 disabled:opacity-60">
            <RefreshCw size={15} className={busy ? 'animate-spin' : ''} /> {busy ? 'Checking…' : 'Check now'}
          </button>
        </div>
        {err && <p role="alert" className="text-sm text-red-600 mt-3">{err}</p>}
        {problems.length > 0 && <ul className="mt-4 space-y-2">{problems.map(c => <Problem key={c.id} c={c} superAdmin={superAdmin} />)}</ul>}
      </section>

      <div className="lg:columns-2 gap-4 [&>section]:break-inside-avoid [&>section]:mb-4">
        {d.groups.map(g => (
          <section key={g.id} className="brand-card">
            <h3 className="text-sm font-bold text-gray-900 mb-1">{g.label}</h3>
            <ul className="divide-y divide-gray-100">{d.checks.filter(c => c.group === g.id).map(c => <Row key={c.id} c={c} />)}</ul>
          </section>
        ))}
        <section className="brand-card">
          <h3 className="text-sm font-bold text-gray-900 mb-1">Problems in the last 30 days</h3>
          {d.past.length === 0 ? <p className="text-sm text-gray-500 py-2">None so far.</p> : (
            <ul className="divide-y divide-gray-100">
              {d.past.map((p, i) => (
                <li key={i} className="py-2.5 sm:flex sm:items-baseline sm:justify-between sm:gap-4">
                  <p className="text-sm font-semibold text-gray-800">{p.name} <span className="font-normal text-gray-500">{REASON[p.kind] || ''}</span></p>
                  <p className="text-xs text-gray-600">{sinceWhen(p.started_at)}{p.ended_at ? `, for ${lasted(p.started_at, p.ended_at)}` : ', still down'}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
