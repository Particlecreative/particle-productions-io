import clsx from 'clsx';
import { statusMeta, SCRIPT_STATUSES, statusStep } from './status';

/** A script's status as a pill. size: 'sm' (cards, toolbar) | 'xs' (the compact list). */
export default function StatusPill({ status, size = 'sm', className = '', solid = false }) {
  const m = statusMeta(status);
  return (
    <span className={clsx(
      'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full font-medium',
      size === 'xs' ? 'px-2 py-px text-[10.5px]' : 'px-2.5 py-0.5 text-xs',
      solid ? 'bg-white/90 text-gray-800 shadow-sm backdrop-blur' : m.pill,
      className,
    )}>
      <span className={clsx('h-1.5 w-1.5 rounded-full', m.dot)} />
      {m.label}
    </span>
  );
}

/** Draft → Review → Approved → In production, as four small steps (the current one filled). */
export function StatusSteps({ status, className = '' }) {
  const at = statusStep(status);
  return (
    <ol className={clsx('flex items-center gap-1', className)} aria-label={`Status: ${statusMeta(status).label}`}>
      {SCRIPT_STATUSES.map((s, i) => (
        <li key={s.key} className="flex items-center gap-1">
          <span className={clsx('h-1.5 rounded-full transition-all', i <= at && at >= 0 ? s.dot : 'bg-gray-200', i === at ? 'w-6' : 'w-3')} title={s.label} />
        </li>
      ))}
    </ol>
  );
}
