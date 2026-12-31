/**
 * Settings → Integrations → Data Backup (31 Dec 2026): are CP's saved connections and backups locked, and the recovery key that
 * opens a backup if the server is ever gone. Only a super admin sees the key, after a fresh code from their authenticator app.
 * Local preview: 123456 is the right code, and the key is a made-up one.
 */
import { useEffect, useState } from 'react';
import { KeyRound, Copy, Check, ShieldCheck, ShieldAlert } from 'lucide-react';
import { apiGet, apiPost } from '../../lib/apiClient';

const LIVE = !import.meta.env.DEV || import.meta.env.VITE_ME_LIVE === '1';
const DEMO = 'demo0123demo4567demo89abdemocdefdemo0123demo4567demo89abdemocdef';
let demoSaved = null;
const api = LIVE ? {
  status: () => apiGet('/vault/status'),
  key: (code) => apiPost('/vault/recovery-key', { code }),
  saved: (last) => apiPost('/vault/saved', { last }),
} : {
  status: async () => ({ on: true, problem: null, readable: 0, old: 0, locked: 27, unreadable: 0, saved: demoSaved, backup: { at: new Date().toISOString(), bytes: 349000000, locked: !!demoSaved } }),
  key: async (code) => { if (code !== '123456') throw new Error('That code doesn’t match. Type the newest one from the app'); return { key: DEMO }; },
  saved: async (last) => { if (last.trim() !== DEMO.slice(-6)) throw new Error('That isn’t the end of the key. Copy it again and check the last 6 characters'); demoSaved = { at: new Date().toISOString(), by: 'Demo User' }; return { saved: demoSaved }; },
};
const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jerusalem' });
const field = 'border border-gray-200 rounded-lg px-3 py-2 text-base sm:text-sm focus:outline-none focus:border-gray-400';
const button = 'inline-flex items-center gap-1.5 text-sm font-semibold px-3 py-2 rounded-lg border border-gray-200 hover:border-gray-400 bg-white disabled:opacity-50';

export default function RecoveryKey({ superAdmin }) {
  const [s, setS] = useState(null);
  const [step, setStep] = useState('');      // '' → 'code' → 'key'
  const [code, setCode] = useState('');
  const [key, setKey] = useState('');
  const [last, setLast] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState('');

  const load = () => api.status().then(setS).catch(() => setS({ failed: true }));
  useEffect(() => { load(); }, []);
  const run = async (fn) => { setBusy(true); setErr(''); try { await fn(); } catch (e) { setErr(e.message || 'Something went wrong. Try again'); } setBusy(false); };
  const close = () => { setStep(''); setCode(''); setKey(''); setLast(''); setErr(''); };
  const show = (e) => { e.preventDefault(); run(async () => { const r = await api.key(code.replace(/\s/g, '')); setKey(r.key); setCode(''); setStep('key'); }); };
  const confirm = (e) => { e.preventDefault(); run(async () => { await api.saved(last.replace(/\s/g, '')); close(); await load(); }); };
  const copy = () => navigator.clipboard?.writeText(key).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });

  if (!s) return null;
  const good = s.on && !s.problem && !!s.saved;
  const says = s.failed ? 'Couldn’t check the lock. Refresh the page to try again.'
    : s.problem ? `${s.problem}. Put the recovery key back on the server and restart CP.`
    : !s.on ? 'The lock isn’t turned on yet.'
    : s.saved ? `Connections and database backups are locked. Key saved ${day(s.saved.at)}${s.saved.by ? ` by ${s.saved.by}` : ''}.`
    : 'Save the recovery key. Until you do, database backups aren’t locked.';

  return (
    <div className="mt-5 pt-4 border-t border-gray-100">
      <h3 className="flex items-center gap-1.5 text-sm font-bold text-gray-800"><KeyRound size={14} /> Recovery key</h3>
      <p className="text-xs text-gray-500 mt-1 mb-3">If the server is ever lost, this key is the only way to open a database backup.</p>

      <div className={`flex items-start gap-2 rounded-lg px-3 py-2 text-xs font-medium border ${good ? 'bg-green-50 border-green-200 text-green-800' : 'bg-amber-50 border-amber-200 text-amber-800'}`}>
        {good ? <ShieldCheck size={14} className="mt-px shrink-0" /> : <ShieldAlert size={14} className="mt-px shrink-0" />}<span>{says}</span>
      </div>

      {s.on && !s.problem && !superAdmin && <p className="text-xs text-gray-500 mt-2">Only the super admin can see the key.</p>}
      {s.on && !s.problem && superAdmin && step === '' && (
        <button type="button" className={`${button} mt-3`} onClick={() => setStep('code')}>{s.saved ? 'Show the key again' : 'Show the key'}</button>
      )}
      {step === 'code' && (
        <form onSubmit={show} className="mt-3 flex flex-wrap items-end gap-2">
          <label className="text-xs font-semibold text-gray-600">Code from Google Authenticator
            <input autoFocus value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={7} className={`${field} block mt-1 w-40 tracking-widest`} />
          </label>
          <button type="submit" className={button} disabled={busy || code.replace(/\s/g, '').length !== 6}>Show</button>
          <button type="button" className="text-sm text-gray-500 hover:text-gray-700 px-2 py-2" onClick={close}>Cancel</button>
        </form>
      )}
      {step === 'key' && (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <code className="text-[13px] leading-6 px-3 py-2 rounded-lg bg-gray-50 border border-gray-200 font-mono break-words max-w-full">{key.match(/.{1,4}/g).join(' ')}</code>
            <button type="button" className={button} onClick={copy}>{copied ? <Check size={14} className="text-green-600" /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy'}</button>
          </div>
          <p className="text-xs text-gray-600">Save it in your password manager, not in Drive, Dropbox or a chat.</p>
          <form onSubmit={confirm} className="flex flex-wrap items-end gap-2">
            <label className="text-xs font-semibold text-gray-600">Last 6 characters of the key you saved
              <input value={last} onChange={(e) => setLast(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={8} className={`${field} block mt-1 w-40 font-mono`} />
            </label>
            <button type="submit" className={button} disabled={busy || last.replace(/\s/g, '').length !== 6}>I saved it</button>
            <button type="button" className="text-sm text-gray-500 hover:text-gray-700 px-2 py-2" onClick={close}>Close</button>
          </form>
        </div>
      )}
      {err && <p role="alert" className="text-xs text-red-600 mt-2">{err}</p>}
    </div>
  );
}
