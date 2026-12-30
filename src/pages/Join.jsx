// Join from an invite (Tomer, 29 Nov 2026: "create an invite link … they choose passwords as well"). Public page: the
// personal link is the permission. They see their e-mail, type their name, choose a password → signed in → first step
// (connect Monday and BambooHR).
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Loader2, Eye, EyeOff, Check, ArrowRight, AlertTriangle, Lock, Mail } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { inviteApi } from '../lib/inviteService';
import TwoFactorStep from '../components/auth/TwoFactorStep';

const display = { fontFamily: '"Sofia Sans Extra Condensed", sans-serif' };
const first = (n) => String(n || '').trim().split(/\s+/)[0];

function Atom({ size = 260, color = 'rgba(255,255,255,.07)', className = '' }) {
  return (
    <svg viewBox="0 0 200 160" width={size} height={size * 0.8} className={className} aria-hidden="true">
      <circle cx="78" cy="88" r="52" fill="none" stroke={color} strokeWidth="16" />
      <circle cx="134" cy="50" r="34" fill={color} />
      <circle cx="40" cy="128" r="14" fill={color} />
    </svg>
  );
}

/** The password rules, live — what's still missing turns green as they type. */
function checks(pw, email) {
  const local = String(email || '').split('@')[0].toLowerCase();
  return [
    ['At least 8 characters', pw.length >= 8],
    ['Not your name or e-mail', !!pw && (!local || !pw.toLowerCase().includes(local))],
    ['Not 12345678 or “password”', !!pw && !/^(12345678|password|qwerty)/i.test(pw) && !/^(.)\1+$/.test(pw)],
  ];
}

export default function Join() {
  const { token } = useParams();
  const { adoptSession } = useAuth();
  const nav = useNavigate();
  const [inv, setInv] = useState(null);
  const [name, setName] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [step, setStep] = useState(null);   // Google Authenticator, before the first session (30 Dec 2026)

  useEffect(() => {
    document.title = 'Join Particle CP';
    inviteApi.peek(token).then((r) => { setInv(r); setName(r.name || ''); }).catch(e => setInv({ status: 'error', message: e.message }));
  }, [token]);

  const rules = useMemo(() => checks(pw, inv?.email), [pw, inv]);
  const ok = name.trim().length >= 2 && rules.every(r => r[1]) && pw === pw2;
  const finish = (r) => { adoptSession(r.token, r.user); nav('/welcome', { replace: true }); };
  const submit = async (e) => {
    e.preventDefault();
    if (!ok) { setErr(pw !== pw2 ? 'The two passwords aren’t the same' : 'Check the password rules above'); return; }
    setBusy(true); setErr(null);
    try {
      const r = await inviteApi.accept(token, { name: name.trim(), password: pw });
      if (r.twofa) { setStep(r); setBusy(false); return; }
      finish(r);
    } catch (e2) {
      setErr(e2.message);
      if (e2.code === 'used' || e2.code === 'exists') setInv(v => ({ ...v, status: 'joined' }));
      setBusy(false);
    }
  };

  const input = 'w-full text-[15px] px-4 py-3 rounded-2xl border border-gray-200 bg-white text-[#030b2e] outline-none focus:border-[#0808f8] focus:ring-4 focus:ring-[#0808f8]/10';
  return (
    <div className="min-h-screen relative overflow-hidden flex items-center justify-center p-4" style={{ background: 'radial-gradient(120% 120% at 90% 0%, #0808f8 0%, #0a1a7a 38%, #030b2e 78%)' }}>
      <Atom size={520} className="absolute -right-24 -top-16 pointer-events-none" />
      <Atom size={300} color="rgba(111,207,235,.08)" className="absolute -left-20 bottom-0 pointer-events-none" />
      <div className="relative w-full max-w-[460px]">
        <div className="text-center mb-6">
          <div className="text-white tracking-[0.42em] font-semibold text-[20px] pl-[0.42em]">PARTICLE</div>
          <div className="text-white/50 text-[12px] font-semibold uppercase tracking-[0.2em] mt-1">Creative Production Panel</div>
        </div>
        <div className="rounded-[28px] bg-white shadow-[0_30px_80px_rgba(3,11,46,.5)] overflow-hidden">
          {!inv && <div className="py-16 text-center text-gray-400"><Loader2 className="inline animate-spin" /></div>}

          {step && (
            <div className="p-7 sm:p-8">
              <TwoFactorStep step={step} onDone={finish} onRestart={() => { setStep(null); setInv(v => ({ ...v, status: 'joined' })); }} />
            </div>
          )}

          {!step && inv && (inv.status === 'opened' || inv.status === 'sent') && (
            <form onSubmit={submit} className="p-7 sm:p-8 flex flex-col gap-4">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#0808f8]">{inv.invited_by ? `${first(inv.invited_by)} invited you` : 'You’re invited'}</div>
                <h1 className="font-black uppercase leading-[0.92] text-[40px] text-[#030b2e] mt-1.5" style={display}>Welcome to CP{inv.name ? `, ${first(inv.name)}` : ''}</h1>
                <p className="text-[14px] text-gray-500 mt-2 leading-relaxed">The studio’s home — your tasks, deliveries, the brand kit and your hours, in one place. Choose a password and you’re in.</p>
              </div>
              <div className="flex items-center gap-2 rounded-2xl bg-[#f4f5f8] px-4 py-3 text-[14px] text-[#030b2e]"><Mail size={16} className="text-gray-400" /><span className="truncate">{inv.email}</span></div>
              <label className="block">
                <span className="block text-[12.5px] font-bold text-gray-600 mb-1">Your name</span>
                <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" className={input} placeholder="First and last name" />
              </label>
              <label className="block">
                <span className="block text-[12.5px] font-bold text-gray-600 mb-1">Choose a password</span>
                <span className="relative block">
                  <input type={show ? 'text' : 'password'} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" className={`${input} pr-12`} />
                  <button type="button" onClick={() => setShow(s => !s)} aria-label={show ? 'Hide the password' : 'Show the password'} className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-gray-400 hover:text-gray-700">{show ? <EyeOff size={17} /> : <Eye size={17} />}</button>
                </span>
              </label>
              <ul className="flex flex-col gap-1 -mt-1" aria-label="Password rules">
                {rules.map(([t, pass]) => (
                  <li key={t} className={`flex items-center gap-1.5 text-[12.5px] ${pass ? 'text-emerald-600' : 'text-gray-400'}`}>
                    <span className={`w-4 h-4 rounded-full flex items-center justify-center ${pass ? 'bg-emerald-500 text-white' : 'border border-gray-300'}`}>{pass && <Check size={11} strokeWidth={3} />}</span>{t}
                  </li>
                ))}
              </ul>
              <label className="block">
                <span className="block text-[12.5px] font-bold text-gray-600 mb-1">Type it again</span>
                <input type={show ? 'text' : 'password'} value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" className={input} />
                {pw2 && pw !== pw2 && <span className="block text-[12px] text-amber-600 mt-1">Not the same yet</span>}
              </label>
              {err && <div className="flex items-start gap-2 text-[13px] text-red-700 bg-red-50 rounded-xl px-3 py-2.5"><AlertTriangle size={15} className="mt-0.5 flex-none" />{err}</div>}
              <button type="submit" disabled={busy || !ok} className="flex items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-white font-bold text-[15px] bg-[#0808f8] hover:bg-[#0606d0] disabled:opacity-40 transition-colors">
                {busy ? <Loader2 size={17} className="animate-spin" /> : null} Join CP <ArrowRight size={17} />
              </button>
              <div className="flex items-start gap-2 text-[11.5px] text-gray-400 leading-relaxed"><Lock size={12} className="flex-none mt-0.5" />Your password is yours — nobody at Particle can see it. Next you’ll connect Google Authenticator on your phone, then your Monday and BambooHR (a minute each).</div>
            </form>
          )}

          {inv && inv.status === 'joined' && (
            <div className="p-8 text-center flex flex-col items-center gap-3">
              <span className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center"><Check size={24} /></span>
              <h1 className="font-black uppercase text-[32px] leading-none text-[#030b2e]" style={display}>You’re already in</h1>
              <p className="text-[14px] text-gray-500">This invite was used. Sign in with {inv.email ? <b>{inv.email}</b> : 'your e-mail'} and the password you chose.</p>
              <button type="button" onClick={() => nav('/login', { replace: true })} className="mt-2 flex items-center gap-2 rounded-2xl px-5 py-3 text-white font-bold bg-[#0808f8]">Sign in <ArrowRight size={16} /></button>
            </div>
          )}

          {inv && !['opened', 'sent', 'joined'].includes(inv.status) && (
            <div className="p-8 text-center flex flex-col items-center gap-3">
              <span className="w-12 h-12 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center"><AlertTriangle size={22} /></span>
              <h1 className="font-black uppercase text-[32px] leading-none text-[#030b2e]" style={display}>{inv.status === 'expired' ? 'This invite expired' : 'This link doesn’t work'}</h1>
              <p className="text-[14px] text-gray-500">{inv.status === 'expired' ? 'Invites last 14 days. Ask Tomer for a new link.' : inv.message || 'It may have been replaced by a newer one. Ask Tomer for a new link.'}</p>
              <button type="button" onClick={() => nav('/login', { replace: true })} className="mt-1 text-[13px] font-semibold text-[#0808f8] hover:underline">I already have an account — sign in</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
