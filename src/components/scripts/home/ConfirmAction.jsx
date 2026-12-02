import { useState } from 'react';
import { Loader2, Check } from 'lucide-react';
import clsx from 'clsx';

/**
 * A button with a confirm step — every write outside the script (production, Monday) goes through one.
 * First click shows `confirm` (what will happen, where) with Cancel / `confirmLabel`; the action runs only then.
 * Props: label, icon, confirm (text or node), confirmLabel, onConfirm (async; throw to show the error),
 *        disabled, disabledReason, tone ('primary' | 'neutral'), doneLabel (shown after success), className.
 */
export default function ConfirmAction({ label, icon: Icon, confirm, confirmLabel = 'Confirm', onConfirm, disabled = false, disabledReason = '', tone = 'primary', doneLabel = '', className = '' }) {
  const [state, setState] = useState('idle');   // idle | asking | busy | done
  const [error, setError] = useState('');

  async function run() {
    setState('busy'); setError('');
    try {
      await onConfirm?.();
      setState(doneLabel ? 'done' : 'idle');
    } catch (e) {
      setError(e?.message || 'That didn’t work');
      setState('asking');
    }
  }

  const base = 'inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50';
  const primary = 'bg-indigo-600 text-white shadow-sm hover:bg-indigo-700';
  const neutral = 'border border-gray-200 bg-white text-gray-700 hover:bg-gray-50';

  if (state === 'done') {
    return <span className={clsx('inline-flex items-center gap-1.5 text-sm font-medium text-emerald-600', className)}><Check size={15} /> {doneLabel}</span>;
  }
  if (state === 'asking' || state === 'busy') {
    return (
      <div className={clsx('rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm', className)}>
        <div className="text-gray-800">{confirm}</div>
        {error && <div className="mt-2 text-xs font-medium text-red-600">{error}</div>}
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          <button onClick={() => { setState('idle'); setError(''); }} disabled={state === 'busy'} className={clsx(base, neutral, 'py-1.5')}>Cancel</button>
          <button onClick={run} disabled={state === 'busy'} className={clsx(base, primary, 'py-1.5')}>
            {state === 'busy' ? <Loader2 size={14} className="animate-spin" /> : Icon ? <Icon size={14} /> : null}
            {confirmLabel}
          </button>
        </div>
      </div>
    );
  }
  return (
    <button onClick={() => setState('asking')} disabled={disabled} title={disabled ? disabledReason : undefined}
      className={clsx(base, tone === 'primary' ? primary : neutral, className)}>
      {Icon && <Icon size={15} />} {label}
    </button>
  );
}
