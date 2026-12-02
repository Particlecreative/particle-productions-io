// Pieces of the share page (2 Dec 2026): status pill, the password / expired / turned-off screens, the approval bar,
// the Approve / Request changes sheet, and the Suggest-a-change sheet.
import { useState, useEffect, useRef } from 'react';
import clsx from 'clsx';
import {
  Lock, Clock, Link2Off, FileQuestion, Loader2, CheckCircle2, MessageSquareWarning, X, Check, Clapperboard,
  AlertTriangle, PenLine, ArrowRight,
} from 'lucide-react';
import { statusMeta, fmtDate } from './shareMeta';
import { sceneText } from '../../../lib/sceneText';

export function StatusPill({ status, className }) {
  const m = statusMeta(status);
  return (
    <span className={clsx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset', m.pill, className)}>
      <span className={clsx('h-1.5 w-1.5 rounded-full', m.dot)} />{m.label}
    </span>
  );
}

const GATES = {
  password: { icon: Lock, title: 'This script is protected', text: 'Enter the password you were given to open it.' },
  expired: { icon: Clock, title: 'This link has expired', text: 'Ask the person who shared it with you for a new link.' },
  revoked: { icon: Link2Off, title: 'This link was turned off', text: 'Ask the person who shared it with you for a new link.' },
  not_found: { icon: FileQuestion, title: 'Script not found', text: 'This link is invalid or has expired.' },
  error: { icon: AlertTriangle, title: 'Couldn’t load the script', text: 'Check your connection and try again.' },
};

/** The full-page screen before the script: password prompt, expired, turned off, not found. */
export function GateScreen({ kind = 'not_found', onUnlock, message }) {
  const g = GATES[kind] || GATES.not_found;
  const Icon = g.icon;
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    if (!pw || busy) return;
    setBusy(true); setErr('');
    try { await onUnlock(pw); } catch (x) { setErr(x.message || 'That password isn’t right'); setBusy(false); }
  };
  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-sm rounded-2xl border border-gray-200/70 bg-white p-7 text-center shadow-sm animate-fade-in">
        <div className={clsx('mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl',
          kind === 'password' ? 'bg-indigo-50 text-indigo-600' : 'bg-gray-100 text-gray-500')}>
          <Icon size={22} />
        </div>
        <h1 className="text-lg font-semibold text-gray-900">{g.title}</h1>
        <p className="mt-1 text-sm text-gray-500">{kind === 'password' ? g.text : (message && kind === 'error' ? message : g.text)}</p>
        {kind === 'password' && (
          <form onSubmit={submit} className="mt-5 space-y-3 text-left">
            <input type="password" autoFocus autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Password"
              className="w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-sm outline-none transition focus:border-indigo-300 focus:ring-4 focus:ring-indigo-100" />
            {err && <p className="text-xs text-red-600">{err}</p>}
            <button type="submit" disabled={!pw || busy}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50">
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Lock size={14} />} Open script
            </button>
          </form>
        )}
        <p className="mt-6 text-[11px] text-gray-400">Shared from CP Panel</p>
      </div>
    </div>
  );
}

/**
 * The approval bar under the header. canDecide: this link may approve / request changes.
 * approval: { name, at, version_number, changed_since } (the latest approval while approved / in production).
 */
export function ApprovalBar({ status, approval, canDecide, onApprove, onRequestChanges, version }) {
  if (status === 'production') {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-indigo-200/70 bg-indigo-50/60 px-4 py-3 shadow-sm">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white"><Clapperboard size={17} /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-indigo-900">In production</p>
          <p className="text-xs text-indigo-800/70">
            {approval ? <>Approved by {approval.name} on {fmtDate(approval.at)}{approval.version_number ? ` · v${approval.version_number}` : ''}. </> : null}
            {canDecide ? 'Comments are still welcome.' : ''}
          </p>
        </div>
      </div>
    );
  }
  if (status === 'approved') {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-emerald-200/70 bg-emerald-50/60 px-4 py-3 shadow-sm">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white"><CheckCircle2 size={18} /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-emerald-900">
            {approval ? <>Approved by {approval.name} on {fmtDate(approval.at)}</> : 'Approved'}
            {approval?.version_number ? <span className="ml-1.5 rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-200">v{approval.version_number}</span> : null}
          </p>
          {approval?.changed_since
            ? <p className="mt-0.5 flex items-center gap-1 text-xs text-amber-700"><AlertTriangle size={12} /> The script was edited after this approval.</p>
            : approval?.note ? <p className="mt-0.5 truncate text-xs text-emerald-800/70">“{approval.note}”</p> : null}
        </div>
        {canDecide && (
          <div className="flex w-full gap-2 sm:w-auto">
            {approval?.changed_since && (
              <button type="button" onClick={onApprove} className="flex-1 rounded-xl bg-emerald-600 px-3.5 py-2 text-[13px] font-semibold text-white transition hover:bg-emerald-700 sm:flex-none">Approve again</button>
            )}
            <button type="button" onClick={onRequestChanges}
              className="flex-1 rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-[13px] font-medium text-gray-700 transition hover:bg-gray-50 sm:flex-none">Request changes</button>
          </div>
        )}
      </div>
    );
  }
  if (!canDecide) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-gray-200/70 bg-white px-4 py-3 shadow-sm">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600"><Check size={18} /></span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-gray-900">Ready to sign off?</p>
        <p className="text-xs text-gray-500">Approve {version?.number ? `v${version.number}` : 'this version'}, or tell the team what should change.</p>
      </div>
      <div className="flex w-full gap-2 sm:w-auto">
        <button type="button" onClick={onRequestChanges}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-[13px] font-medium text-gray-700 transition hover:bg-gray-50 sm:flex-none">
          <MessageSquareWarning size={14} /> Request changes
        </button>
        <button type="button" onClick={onApprove}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-[13px] font-semibold text-white shadow-sm transition hover:bg-indigo-700 sm:flex-none">
          <CheckCircle2 size={14} /> Approve
        </button>
      </div>
    </div>
  );
}

function Sheet({ children, onClose, labelledBy }) {
  useEffect(() => {
    const h = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-gray-900/40 backdrop-blur-[2px] animate-fade-in sm:items-center sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby={labelledBy}
        className="max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-white shadow-2xl sm:max-w-md sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

const inputCls = 'w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm outline-none transition focus:border-indigo-300 focus:ring-4 focus:ring-indigo-100';

/** Approve / Request changes. mode 'approve' | 'changes'; onSubmit({ name, note }) → Promise. */
export function DecisionModal({ mode, title, version, initialName = '', onClose, onSubmit }) {
  const approve = mode === 'approve';
  const [name, setName] = useState(initialName);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const noteRef = useRef(null);
  useEffect(() => { if (!approve || initialName) setTimeout(() => noteRef.current?.focus(), 60); }, [approve, initialName]);
  const ok = name.trim() && (approve || note.trim());
  const submit = async (e) => {
    e.preventDefault();
    if (!ok || busy) return;
    setBusy(true); setErr('');
    try { await onSubmit({ name: name.trim(), note: note.trim() }); } catch (x) { setErr(x.message || 'Something went wrong'); setBusy(false); }
  };
  return (
    <Sheet onClose={onClose} labelledBy="decision-title">
      <form onSubmit={submit}>
        <div className="flex items-start gap-3 px-5 pb-2 pt-5">
          <span className={clsx('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', approve ? 'bg-emerald-50 text-emerald-600' : 'bg-amber-50 text-amber-600')}>
            {approve ? <CheckCircle2 size={20} /> : <MessageSquareWarning size={20} />}
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="decision-title" className="text-base font-semibold text-gray-900">{approve ? 'Approve this script' : 'Request changes'}</h2>
            <p className="text-[13px] text-gray-500">
              {approve
                ? <>You’re signing off “{title}”{version?.number ? ` (v${version.number})` : ''}. The team is notified right away.</>
                : <>Tell the team what should change. It goes to them as a comment and the script moves back to review.</>}
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600" aria-label="Close"><X size={18} /></button>
        </div>
        <div className="space-y-3 px-5 py-3">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-gray-600">Your name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Dana Levi" autoFocus={!initialName} className={inputCls} maxLength={80} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-gray-600">{approve ? 'Note (optional)' : 'What should change?'}</span>
            <textarea ref={noteRef} value={note} onChange={(e) => setNote(e.target.value)} rows={approve ? 2 : 4} maxLength={2000}
              placeholder={approve ? 'Anything the team should know' : 'e.g. Shorten the VO in scene 3 and end on the product'} className={clsx(inputCls, 'resize-none')} />
          </label>
          {err && <p className="text-xs text-red-600">{err}</p>}
        </div>
        <div className="flex gap-2 border-t border-gray-100 px-5 py-4">
          <button type="button" onClick={onClose} className="flex-1 rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50">Cancel</button>
          <button type="submit" disabled={!ok || busy}
            className={clsx('flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white transition disabled:opacity-50',
              approve ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-gray-900 hover:bg-black')}>
            {busy ? <Loader2 size={15} className="animate-spin" /> : approve ? <Check size={15} /> : <ArrowRight size={15} />}
            {approve ? 'Approve' : 'Send to the team'}
          </button>
        </div>
      </form>
    </Sheet>
  );
}

const CELLS = [
  { id: 'what_we_see', label: 'What we see', field: 'see' },
  { id: 'what_we_hear', label: 'What we hear', field: 'hear' },
  { id: 'location', label: 'Location', field: 'see' },
  { id: 'duration', label: 'Time', field: 'see' },
];

/** Propose a text change for one scene (suggest links). onSubmit({ cell, text, note, name }) → Promise. */
export function SuggestModal({ scene, index, initialName = '', initialCell = 'what_we_see', onClose, onSubmit }) {
  const textOf = (cell) => {
    const c = CELLS.find((x) => x.id === cell);
    return cell === 'location' || cell === 'duration' ? String(scene?.[cell] || '') : sceneText(scene?.[cell] || '', { field: c?.field });
  };
  const [cell, setCell] = useState(initialCell);
  const [text, setText] = useState(() => textOf(initialCell));
  const [note, setNote] = useState('');
  const [name, setName] = useState(initialName);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const pick = (c) => { setCell(c); setText(textOf(c)); setErr(''); };
  const changed = text.trim() && text.trim() !== textOf(cell).trim();
  const submit = async (e) => {
    e.preventDefault();
    if (!changed || !name.trim() || busy) return;
    setBusy(true); setErr('');
    try { await onSubmit({ cell, text: text.trim(), note: note.trim(), name: name.trim() }); } catch (x) { setErr(x.message || 'Something went wrong'); setBusy(false); }
  };
  return (
    <Sheet onClose={onClose} labelledBy="suggest-title">
      <form onSubmit={submit}>
        <div className="flex items-start gap-3 px-5 pb-2 pt-5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600"><PenLine size={19} /></span>
          <div className="min-w-0 flex-1">
            <h2 id="suggest-title" className="text-base font-semibold text-gray-900">Suggest a change · scene {index + 1}</h2>
            <p className="text-[13px] text-gray-500">The team sees your version next to theirs and decides.</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600" aria-label="Close"><X size={18} /></button>
        </div>
        <div className="space-y-3 px-5 py-3">
          <div className="flex flex-wrap gap-1 rounded-xl bg-gray-100 p-1">
            {CELLS.map((c) => (
              <button key={c.id} type="button" onClick={() => pick(c.id)}
                className={clsx('flex-1 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium transition', cell === c.id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800')}>
                {c.label}
              </button>
            ))}
          </div>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} maxLength={4000} className={clsx(inputCls, 'resize-y leading-relaxed')} />
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why? (optional)" maxLength={1000} className={inputCls} />
          {!initialName && <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" maxLength={80} className={inputCls} />}
          {err && <p className="text-xs text-red-600">{err}</p>}
        </div>
        <div className="flex gap-2 border-t border-gray-100 px-5 py-4">
          <button type="button" onClick={onClose} className="flex-1 rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50">Cancel</button>
          <button type="submit" disabled={!changed || !name.trim() || busy}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50">
            {busy ? <Loader2 size={15} className="animate-spin" /> : <PenLine size={14} />} Send suggestion
          </button>
        </div>
      </form>
    </Sheet>
  );
}
