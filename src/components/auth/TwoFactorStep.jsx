/**
 * The second step of signing in (Tomer, 30 Dec 2026: "2fa to log into the cp, connected to google authenticator").
 * step = what the server answered after the password: { twofa: 'code' | 'setup', ticket, email, secret?, otpauth? }.
 *   code   → type the 6 digits (or use a recovery code)
 *   setup  → scan the QR once, type the first code, keep the recovery codes
 * onDone({ token, user }) is called only when the person is really in (after they saw their recovery codes).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, KeyRound, Loader2, ShieldCheck, Smartphone } from 'lucide-react';
import { qrPath } from '../../lib/qr';
import { twofaApi } from '../../lib/twofaService';

const BTN = 'w-full flex items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-bold text-white bg-[#0808f8] hover:bg-[#0606d0] disabled:opacity-40 transition-colors';
const LINK = 'text-[13px] font-semibold text-[#0808f8] hover:underline';
const isPhone = () => typeof navigator !== 'undefined' && /iPhone|iPad|Android/i.test(navigator.userAgent);

function ErrorLine({ children }) {
  return children ? <div role="alert" className="text-[13px] text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2.5">{children}</div> : null;
}

function CodeInput({ value, onChange, onFull, disabled }) {
  const ref = useRef(null);
  useEffect(() => { if (!disabled) ref.current?.focus(); }, [disabled]);
  return (
    <input ref={ref} value={value} disabled={disabled} inputMode="numeric" autoComplete="one-time-code" aria-label="6-digit code" placeholder="000 000"
      onChange={(e) => {
        const v = e.target.value.replace(/\D/g, '').slice(0, 6);
        onChange(v);
        if (v.length === 6 && v !== value) onFull(v);
      }}
      className="w-full text-center text-[28px] tracking-[0.35em] pl-[0.35em] font-bold tabular-nums px-4 py-3 rounded-xl border border-gray-300 bg-white text-[#030b2e] placeholder:text-gray-300 outline-none focus:border-[#0808f8] focus:ring-4 focus:ring-[#0808f8]/10" />
  );
}

function CopyButton({ text, label = 'Copy' }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="inline-flex items-center gap-1.5 text-[13px] font-semibold px-3 py-2 rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50"
      onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1800); } catch { /* they can select it */ } }}>
      {done ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}{done ? 'Copied' : label}
    </button>
  );
}

export default function TwoFactorStep({ step: firstStep, onDone, onRestart }) {
  const [step, setStep] = useState(firstStep);
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  const [newPhone, setNewPhone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [finished, setFinished] = useState(null);   // { token, user, recovery_codes }
  const qr = useMemo(() => { try { return step.otpauth ? qrPath(step.otpauth) : null; } catch { return null; } }, [step.otpauth]);

  async function send(value = code) {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const r = step.twofa === 'setup'
        ? await twofaApi.setup({ ticket: step.ticket, code: value })
        : await twofaApi.verify({ ticket: step.ticket, code: value, ...(recovery ? { recovery: true, new_phone: newPhone } : {}) });
      if (r.twofa) { setStep(r); setRecovery(false); setCode(''); setBusy(false); return; }
      if (r.recovery_codes) { setFinished(r); setBusy(false); return; }
      onDone(r);
    } catch (e) {
      if (e.code === 'ticket') { onRestart(e.message); return; }
      setError(e.message); setCode(''); setBusy(false);
    }
  }

  // ── the recovery codes, once ──
  if (finished) {
    const text = finished.recovery_codes.join('\n');
    const save = () => {
      const url = URL.createObjectURL(new Blob([`CP recovery codes for ${finished.user.email}\nEach one works once, if you don't have your phone.\n\n${text}\n`], { type: 'text/plain' }));
      const a = document.createElement('a');
      a.href = url; a.download = 'cp-recovery-codes.txt'; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    };
    return (
      <div className="flex flex-col gap-4">
        <div>
          <h2 className="text-xl font-bold text-gray-800">Save your recovery codes</h2>
          <p className="text-sm text-gray-500 mt-1">If you lose your phone, one of these signs you in. Each works once, and you won’t see them again.</p>
        </div>
        <ul className="grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-xl bg-[#f4f5f8] px-4 py-3 font-mono text-[14px] text-[#030b2e] select-all">
          {finished.recovery_codes.map(c => <li key={c}>{c}</li>)}
        </ul>
        <div className="flex gap-2">
          <CopyButton text={text} label="Copy all" />
          <button type="button" onClick={save} className="inline-flex items-center gap-1.5 text-[13px] font-semibold px-3 py-2 rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50"><Download size={14} /> Download</button>
        </div>
        <button type="button" className={BTN} onClick={() => onDone(finished)}>I saved them, open CP</button>
      </div>
    );
  }

  // ── first time: connect Google Authenticator ──
  if (step.twofa === 'setup') {
    const phone = isPhone();
    const key = (step.secret || '').replace(/(.{4})/g, '$1 ').trim();
    return (
      <form onSubmit={(e) => { e.preventDefault(); if (code.length === 6) send(); }} className="flex flex-col gap-4">
        <div>
          <h2 className="text-xl font-bold text-gray-800">Connect Google Authenticator</h2>
          <p className="text-sm text-gray-500 mt-1">CP now asks for a code from your phone when you sign in. You set it up once.</p>
        </div>
        <ol className="flex flex-col gap-4 text-sm text-gray-700">
          <li className="flex gap-3"><b className="text-[#0808f8]">1</b><span>Install <b>Google Authenticator</b> on your phone, from the App Store or Google Play.</span></li>
          <li className="flex gap-3">
            <b className="text-[#0808f8]">2</b>
            <div className="flex-1 min-w-0">
              {phone
                ? <><span>Tap the button to add CP to the app.</span>
                    <a href={step.otpauth} className="mt-2 flex items-center justify-center gap-2 rounded-xl border border-[#0808f8] text-[#0808f8] font-bold px-4 py-2.5"><Smartphone size={16} /> Open Authenticator</a></>
                : <span>In the app, tap <b>+</b>, then <b>Scan a QR code</b>.</span>}
              {!phone && qr && (
                <svg viewBox={`0 0 ${qr.size} ${qr.size}`} role="img" aria-label="QR code for Google Authenticator" shapeRendering="crispEdges" className="mt-2 w-44 h-44 mx-auto rounded-lg border border-gray-200" style={{ background: '#fff' }}>
                  <path d={qr.d} fill="#000" />
                </svg>
              )}
              <button type="button" className={`${LINK} mt-2`} onClick={() => setShowKey(v => !v)}>{phone ? 'Nothing opened? Copy the key instead' : 'Can’t scan it? Type a key instead'}</button>
              {showKey && (
                <div className="mt-2 rounded-xl bg-[#f4f5f8] px-3 py-2.5">
                  <div className="text-[12.5px] text-gray-500">In the app: + → Enter a setup key. Account: {step.email}</div>
                  <div className="font-mono text-[14px] text-[#030b2e] break-words my-1.5 select-all">{key}</div>
                  <CopyButton text={step.secret} label="Copy the key" />
                </div>
              )}
            </div>
          </li>
          <li className="flex gap-3">
            <b className="text-[#0808f8]">3</b>
            <div className="flex-1 min-w-0"><span className="block mb-2">Type the 6 digits the app shows for CP.</span>
              <CodeInput value={code} onChange={setCode} onFull={send} disabled={busy} /></div>
          </li>
        </ol>
        <ErrorLine>{error}</ErrorLine>
        <button type="submit" disabled={busy || code.length !== 6} className={BTN}>{busy ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />} Turn it on</button>
        <button type="button" className={`${LINK} self-center`} onClick={() => onRestart('')}>Back to sign in</button>
      </form>
    );
  }

  // ── every sign-in: the code ──
  return (
    <form onSubmit={(e) => { e.preventDefault(); send(); }} className="flex flex-col gap-4">
      <div>
        <h2 className="text-xl font-bold text-gray-800">{recovery ? 'Use a recovery code' : 'Type your code'}</h2>
        <p className="text-sm text-gray-500 mt-1">{recovery ? 'One of the ten codes you saved when you set this up.' : 'Open Google Authenticator on your phone and type the 6 digits for CP.'}</p>
      </div>
      {recovery ? (
        <>
          <input autoFocus value={code} onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 14))} aria-label="Recovery code" placeholder="ABCD-EFGH-JK" autoComplete="off" spellCheck={false}
            className="w-full text-center text-[20px] font-mono font-bold px-4 py-3 rounded-xl border border-gray-300 bg-white text-[#030b2e] placeholder:text-gray-300 outline-none focus:border-[#0808f8] focus:ring-4 focus:ring-[#0808f8]/10" />
          <label className="flex items-start gap-2 text-[13px] text-gray-600 cursor-pointer"><input type="checkbox" className="mt-0.5" checked={newPhone} onChange={(e) => setNewPhone(e.target.checked)} /> I have a new phone. Set up Google Authenticator again.</label>
        </>
      ) : <CodeInput value={code} onChange={setCode} onFull={send} disabled={busy} />}
      <ErrorLine>{error}</ErrorLine>
      <button type="submit" disabled={busy || (recovery ? code.replace(/[^A-Z2-7]/g, '').length < 10 : code.length !== 6)} className={BTN}>{busy && <Loader2 size={16} className="animate-spin" />} Sign in</button>
      <div className="flex items-center justify-between">
        <button type="button" className={LINK} onClick={() => { setRecovery(r => !r); setCode(''); setError(''); }}>{recovery ? 'Use the app instead' : <span className="inline-flex items-center gap-1.5"><KeyRound size={13} /> I don’t have my phone</span>}</button>
        <button type="button" className={LINK} onClick={() => onRestart('')}>Back</button>
      </div>
      {recovery && <p className="text-[12.5px] text-gray-500">No codes either? Ask Tomer to reset your two-step login in CP.</p>}
    </form>
  );
}
