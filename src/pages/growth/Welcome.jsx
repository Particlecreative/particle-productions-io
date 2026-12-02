// First stop (Tomer, 17 Nov 2026): "let's start by connecting your Monday to your user". Once connected, the briefs and
// tickets they send from CP are created on Monday AS them — their name, their notifications.
// 29 Nov 2026 — people who joined from an invite (and the creative team) get two steps here, and can't skip them:
// 1 · connect Monday, 2 · connect BambooHR (or say they aren't on BambooHR). The inviter is notified as each is done.
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Check, Loader2, ArrowRight, KeyRound, ChevronDown, ChevronUp, AlertTriangle, Unplug, PartyPopper, CalendarCheck, Clock } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { meApi, markDevStep } from '../../lib/meService';
import { hrApi } from '../../lib/hrService';
import { ConnectScreen } from '../hr/MyHR';
import { rememberOnboarding } from '../../components/OnboardingGate';

export const SKIP_KEY = 'cp_monday_skip_v1';
const first = (n) => String(n || '').trim().split(/\s+/)[0];
const display = { fontFamily: '"Sofia Sans Extra Condensed", sans-serif' };
const HERO_BG = 'radial-gradient(120% 140% at 100% 0%, #0808f8 0%, #0b1a6b 45%, #030b2e 100%)';

/** Connect Monday: one click (OAuth) or paste a personal token. */
function MondayConnect({ st, setSt, allowSkip, onSkip, onConnected, setErr }) {
  const [busy, setBusy] = useState(null);
  const [showToken, setShowToken] = useState(!st?.oauth);
  const [token, setToken] = useState('');
  const oneClick = async () => {
    setBusy('oauth'); setErr(null);
    try { const { url } = await meApi.connectUrl(); window.location.href = url; } catch (e) { setErr(e.message); setBusy(null); }
  };
  const paste = async () => {
    setBusy('token'); setErr(null);
    try { const r = await meApi.connectToken(token.trim()); setSt(r); setToken(''); onConnected?.(r); } catch (e) { setErr(e.message); } finally { setBusy(null); }
  };
  return (
    <div className="flex flex-col gap-4">
      {st.oauth && (
        <button type="button" onClick={oneClick} disabled={!!busy} className="flex items-center justify-center gap-2.5 rounded-2xl px-5 py-4 text-white font-semibold text-[16px] disabled:opacity-60" style={{ background: '#0808f8' }}>
          {busy === 'oauth' ? <Loader2 size={18} className="animate-spin" /> : <MondayMark />} Connect Monday
        </button>
      )}
      <div className="rounded-2xl border border-gray-200">
        <button type="button" onClick={() => setShowToken(v => !v)} className="w-full flex items-center gap-2 px-4 py-3 text-left text-sm font-semibold text-gray-700" aria-expanded={showToken}>
          <KeyRound size={15} className="text-gray-400" /> {st.oauth ? 'Or paste your personal Monday token' : 'Paste your personal Monday token'}
          <span className="ml-auto text-gray-400">{showToken ? <ChevronUp size={16} /> : <ChevronDown size={16} />}</span>
        </button>
        {showToken && (
          <div className="px-4 pb-4 flex flex-col gap-3">
            <ol className="text-[13px] text-gray-600 leading-relaxed list-decimal pl-5">
              <li>Open <a className="font-semibold text-[#0808f8] underline" href={`https://${st.account_slug || 'particle-for-men'}.monday.com/apps/manage/tokens`} target="_blank" rel="noopener noreferrer">your Monday tokens page</a> (or Monday → your picture → <b>Developers</b> → <b>My access tokens</b>).</li>
              <li>Click <b>Show</b>, then <b>Copy</b> next to “Personal API token”.</li>
              <li>Paste it here. It’s locked away on the server — nobody, including you, can see it again.</li>
            </ol>
            <div className="flex gap-2">
              <input type="password" value={token} onChange={e => setToken(e.target.value)} placeholder="Paste your Monday token" autoComplete="off" aria-label="Your Monday token"
                className="flex-1 min-w-0 text-sm px-3 py-2.5 rounded-xl border border-gray-200 focus:border-[#0808f8] outline-none" onKeyDown={e => { if (e.key === 'Enter' && token.trim()) paste(); }} />
              <button type="button" onClick={paste} disabled={!token.trim() || !!busy} className="px-4 py-2.5 rounded-xl text-white text-sm font-semibold disabled:opacity-40" style={{ background: '#030b2e' }}>
                {busy === 'token' ? <Loader2 size={15} className="animate-spin" /> : 'Connect'}
              </button>
            </div>
          </div>
        )}
      </div>
      {allowSkip && <button type="button" onClick={onSkip} className="self-center text-xs font-semibold text-gray-400 hover:text-gray-700">Skip for now — CP’s account will create what you send, with your name in it</button>}
    </div>
  );
}

/** The two-step start for people who joined from an invite: Monday → BambooHR → in. */
function Onboarding({ onb, setOnb, user, isCreative, mondaySt, setMondaySt }) {
  const nav = useNavigate();
  const [err, setErr] = useState(null);
  const [hr, setHr] = useState(null);
  const [skipping, setSkipping] = useState(false);
  // BambooHR is automatic with the company key (30 Nov 2026): found by work e-mail, or not in BambooHR — only without a
  // company key does anyone see the paste-a-key step
  const step = !onb.monday ? 'monday' : !(onb.bamboo || onb.bamboo_skipped || onb.bamboo_unmatched) ? 'bamboo' : 'done';
  const refresh = useCallback(async () => {
    try { const r = await meApi.onboarding(); rememberOnboarding(user?.id, r); setOnb(r); } catch (e) { setErr(e.message); }
  }, [user?.id, setOnb]);
  useEffect(() => { if (step === 'bamboo' && !hr) hrApi.me().then(setHr).catch(() => setHr({})); }, [step, hr]);
  const steps = onb.hr_off ? [['monday', 'Connect Monday'], ['done', 'You’re in']] : [['monday', 'Connect Monday'], ['bamboo', 'BambooHR'], ['done', 'You’re in']];   // no BambooHR for them (2 Dec 2026)
  const at = steps.findIndex(s => s[0] === step);
  const home = isCreative ? '/home' : '/';
  return (
    <div className={`w-full ${step === 'bamboo' ? 'max-w-[1040px]' : 'max-w-[680px]'} rounded-[28px] overflow-hidden shadow-xl border border-gray-200 bg-white transition-[max-width] duration-300`}>
      <div className="px-7 sm:px-8 pt-7 pb-6 text-white" style={{ background: HERO_BG }}>
        <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-white/60">Welcome{user?.name ? `, ${first(user.name)}` : ''} · first step</div>
        <h1 className="mt-3 font-black uppercase leading-[0.92] text-[40px] sm:text-[50px]" style={display}>
          {step === 'monday' ? 'Connect your Monday' : step === 'bamboo' ? 'Now your BambooHR' : 'You’re all set'}
        </h1>
        <p className="mt-2.5 text-[14.5px] text-white/75 leading-relaxed max-w-[620px]">
          {step === 'monday' ? <>So what you do in CP — moving a task, a comment, a delivery link — lands on Monday <b className="text-white">as you</b>.</>
            : step === 'bamboo' ? 'So you can clock in and out, see your hours and ask for time off right here — and get a nudge at 10:00 / 19:00 if you forgot.'
              : onb.bamboo ? 'Monday is connected and BambooHR found you. Your tasks, the brand kit and your hours are waiting.' : 'Monday is connected. Your tasks and the brand kit are waiting.'}
        </p>
        <ol className="mt-5 flex flex-wrap items-center gap-2" aria-label="Steps">
          {steps.map(([k, label], i) => (
            <li key={k} className={`flex items-center gap-2 text-[12.5px] font-semibold px-3 py-1.5 rounded-full ${i < at ? 'bg-emerald-400/20 text-emerald-200' : i === at ? 'bg-white text-[#030b2e]' : 'bg-white/10 text-white/60'}`} aria-current={i === at ? 'step' : undefined}>
              <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-black ${i < at ? 'bg-emerald-400 text-[#030b2e]' : i === at ? 'bg-[#0808f8] text-white' : 'bg-white/15'}`}>{i < at ? <Check size={12} strokeWidth={3} /> : i + 1}</span>{label}
            </li>
          ))}
        </ol>
      </div>
      <div className="px-7 sm:px-8 py-7">
        {step === 'monday' && (
          mondaySt ? <MondayConnect st={mondaySt} setSt={setMondaySt} allowSkip={false} setErr={setErr} onConnected={() => { markDevStep('monday'); refresh(); }} />
            : <div className="py-6 text-center text-gray-400"><Loader2 className="inline animate-spin" /></div>
        )}
        {step === 'bamboo' && (
          <div className="flex flex-col gap-5">
            {hr ? <ConnectScreen companySubdomain={hr.company_subdomain || hr.subdomain || null} onConnected={() => { markDevStep('bamboo'); refresh(); }} />
              : <div className="py-6 text-center text-gray-400"><Loader2 className="inline animate-spin" /></div>}
            <button type="button" disabled={skipping} onClick={async () => { setSkipping(true); try { const r = await meApi.skipBamboo(); rememberOnboarding(user?.id, r); setOnb(r); } catch (e) { setErr(e.message); } finally { setSkipping(false); } }}
              className="self-center text-[12.5px] font-semibold text-gray-400 hover:text-gray-700">{skipping ? 'One moment…' : 'I’m not on BambooHR — skip this step (Tomer will know)'}</button>
          </div>
        )}
        {step === 'done' && (
          <div className="flex flex-col gap-5">
            <div className="flex items-center gap-3 rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3.5">
              <span className="w-10 h-10 rounded-full bg-emerald-500 text-white flex items-center justify-center flex-none"><PartyPopper size={19} /></span>
              <div className="min-w-0 text-emerald-900">
                <div className="font-semibold">Monday is connected{onb.bamboo ? ` · BambooHR found you${onb.bamboo_name ? ` (${onb.bamboo_name})` : ''}` : ''}</div>
                <div className="text-xs text-emerald-800/70">{onb.bamboo ? 'Your hours show live in CP. Clocking in / out and time off open BambooHR — the button is in the top bar.'
                  : onb.bamboo_unmatched ? 'You’re not in BambooHR under your work e-mail — nothing to do; Tomer knows.'
                    : onb.hr_off ? 'Everything you do in CP now lands on Monday as you.'
                      : 'You skipped BambooHR — connect it later from My HR if you get an account.'}</div>
              </div>
            </div>
            {onb.hr_off ? (   // a growth manager without BambooHR (2 Dec 2026)
              <div className="grid sm:grid-cols-2 gap-2.5 text-[13px]">
                <div className="flex items-start gap-2.5 rounded-2xl border border-gray-200 px-3.5 py-3"><CalendarCheck size={16} className="text-[#0808f8] mt-0.5 flex-none" /><span><b className="text-[#030b2e]">New ticket</b> — ask the studio for video or design work in plain words.</span></div>
                <div className="flex items-start gap-2.5 rounded-2xl border border-gray-200 px-3.5 py-3"><Clock size={16} className="text-[#0808f8] mt-0.5 flex-none" /><span><b className="text-[#030b2e]">My requests</b> — where each ticket you asked for is, its updates, links and comments.</span></div>
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 gap-2.5 text-[13px]">
                <div className="flex items-start gap-2.5 rounded-2xl border border-gray-200 px-3.5 py-3"><CalendarCheck size={16} className="text-[#0808f8] mt-0.5 flex-none" /><span><b className="text-[#030b2e]">My Studio</b> — your tasks with their pictures; move them, comment, paste your Frame.io / Figma links.</span></div>
                <div className="flex items-start gap-2.5 rounded-2xl border border-gray-200 px-3.5 py-3"><Clock size={16} className="text-[#0808f8] mt-0.5 flex-none" /><span><b className="text-[#030b2e]">My HR</b> — your hours live, your time off; clocking and requests open BambooHR.</span></div>
              </div>
            )}
            <button type="button" onClick={() => nav(home, { replace: true })} className="flex items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-white font-semibold" style={{ background: '#0808f8' }}>
              Go to my Home <ArrowRight size={17} />
            </button>
          </div>
        )}
        {err && <div className="mt-4 flex items-start gap-2 text-sm text-red-700 bg-red-50 rounded-xl px-3 py-2.5"><AlertTriangle size={15} className="mt-0.5 flex-none" /> {err}</div>}
      </div>
    </div>
  );
}

export default function Welcome() {
  const { user, isGrowth, isCreative } = useAuth();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [st, setSt] = useState(null);
  const [onb, setOnb] = useState(null);
  const [inFlow, setInFlow] = useState(false);   // came here with steps to do → stay on the steps through "You're all set"
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(params.get('monday_error') || null);

  useEffect(() => {
    meApi.monday().then(setSt).catch(e => setErr(e.message));
    meApi.onboarding().then((r) => { rememberOnboarding(user?.id, r); setOnb(r); if (r.required && !r.done) setInFlow(true); }).catch(() => setOnb({ required: false, done: true }));
    if (params.get('monday') || params.get('monday_error')) setParams({}, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const disconnect = async () => {
    if (!window.confirm('Disconnect your Monday? Briefs, tickets, scheduling and comments you send will be done by CP’s account instead.')) return;
    setBusy('off');
    try { await meApi.disconnect(); setSt(s => ({ ...s, connected: false, name: null })); } catch (e) { setErr(e.message); } finally { setBusy(null); }
  };
  const go = () => nav(isCreative ? '/home' : isGrowth ? '/creative-studio' : '/studio');
  const skip = () => { try { localStorage.setItem(SKIP_KEY, '1'); } catch { /* ignore */ } go(); };

  if (!onb) return <div className="min-h-[calc(100vh-120px)] flex items-center justify-center text-gray-400"><Loader2 className="animate-spin" /></div>;
  if (onb.required && (!onb.done || inFlow)) {
    return (
      <div className="min-h-[calc(100vh-120px)] flex items-center justify-center p-4">
        {err && !st && <div className="text-sm text-red-700">{err}</div>}
        <Onboarding onb={onb} setOnb={setOnb} user={user} isCreative={isCreative} mondaySt={st} setMondaySt={setSt} />
      </div>
    );
  }

  return (
    <div className="min-h-[calc(100vh-120px)] flex items-center justify-center p-4">
      <div className="w-full max-w-[640px] rounded-[28px] overflow-hidden shadow-xl border border-gray-200 bg-white">
        <div className="px-8 pt-8 pb-7 text-white" style={{ background: HERO_BG }}>
          <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-white/60">Welcome{user?.name ? `, ${first(user.name)}` : ''}</div>
          <h1 className="mt-3 font-black uppercase leading-[0.92] text-[44px] sm:text-[54px]" style={display}>
            Let’s start by connecting your Monday
          </h1>
          <p className="mt-3 text-[15px] text-white/75 leading-relaxed">Then what you do from here — briefs, tickets{isGrowth ? '' : ', scheduling, assigning and comments in the Studio'} — lands on Monday <b className="text-white">as you</b>: your name on it, your notifications, your activity.</p>
        </div>

        <div className="px-8 py-7">
          {!st ? (
            <div className="py-6 text-center text-gray-400"><Loader2 className="inline animate-spin" /></div>
          ) : st.connected ? (
            <div className="flex flex-col gap-5">
              <div className="flex items-center gap-3 rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3.5">
                <span className="w-9 h-9 rounded-full bg-emerald-500 text-white flex items-center justify-center flex-none"><Check size={18} /></span>
                <div className="min-w-0">
                  <div className="font-semibold text-emerald-900">Connected as {st.name || 'you'}</div>
                  <div className="text-xs text-emerald-800/70">{st.email ? `${st.email} · ` : ''}{st.account ? `${st.account}.monday.com` : ''}</div>
                </div>
                <button type="button" onClick={disconnect} disabled={busy === 'off'} className="ml-auto text-xs font-semibold text-emerald-800/70 hover:text-red-600 flex items-center gap-1"><Unplug size={13} /> Disconnect</button>
              </div>
              <button type="button" onClick={go} className="flex items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-white font-semibold" style={{ background: '#0808f8' }}>
                {isCreative ? 'Go to my Home' : isGrowth ? 'Go to the Creative Studio' : 'Back to the Studio'} <ArrowRight size={17} />
              </button>
            </div>
          ) : (
            <MondayConnect st={st} setSt={setSt} allowSkip={!onb.required} onSkip={skip} setErr={setErr} />
          )}
          {err && <div className="mt-4 flex items-start gap-2 text-sm text-red-700 bg-red-50 rounded-xl px-3 py-2.5"><AlertTriangle size={15} className="mt-0.5 flex-none" /> {err}</div>}
        </div>
      </div>
    </div>
  );
}

function MondayMark() {
  return (
    <svg width="22" height="14" viewBox="0 0 44 28" aria-hidden="true">
      <circle cx="38" cy="22" r="5" fill="#00ca72" />
      <rect x="21" y="2" width="9" height="26" rx="4.5" transform="rotate(30 25.5 15)" fill="#ffcc00" />
      <rect x="5" y="2" width="9" height="26" rx="4.5" transform="rotate(30 9.5 15)" fill="#fb275d" />
    </svg>
  );
}
