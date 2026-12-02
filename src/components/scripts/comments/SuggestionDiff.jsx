import { useMemo } from 'react';
import clsx from 'clsx';
import { wordDiff, FIELD_LABEL } from './commentUtils';

/** Before / after of a suggested wording change, with the changed words marked. */
export default function SuggestionDiff({ from = '', to = '', field, compact = false, className }) {
  const parts = useMemo(() => wordDiff(from, to), [from, to]);
  if (compact) {
    return (
      <p className={clsx('text-[13px] leading-relaxed text-gray-700 whitespace-pre-wrap break-words', className)}>
        {parts.map((p, i) => (
          <span
            key={i}
            className={clsx(
              p.type === 'del' && 'bg-red-50 text-red-700 line-through decoration-red-400/70 rounded px-0.5',
              p.type === 'add' && 'bg-emerald-50 text-emerald-800 rounded px-0.5',
            )}
          >{p.text}</span>
        ))}
      </p>
    );
  }
  return (
    <div className={clsx('rounded-xl border border-gray-200/70 overflow-hidden text-[13px] leading-relaxed', className)}>
      {field && (
        <div className="px-3 py-1.5 bg-gray-50 border-b border-gray-200/70 text-[10px] font-medium uppercase tracking-wide text-gray-500">
          Suggested edit · {FIELD_LABEL[field] || field}
        </div>
      )}
      <div className="px-3 py-2 flex gap-2">
        <span className="shrink-0 w-11 text-[10px] font-semibold uppercase tracking-wide text-red-600 pt-0.5">Before</span>
        <p className="flex-1 min-w-0 text-gray-600 whitespace-pre-wrap break-words">
          {from ? parts.filter(p => p.type !== 'add').map((p, i) => (
            <span key={i} className={clsx(p.type === 'del' && 'bg-red-50 text-red-700 line-through decoration-red-400/70 rounded px-0.5')}>{p.text}</span>
          )) : <span className="italic text-gray-400">(empty)</span>}
        </p>
      </div>
      <div className="px-3 py-2 flex gap-2 border-t border-gray-100">
        <span className="shrink-0 w-11 text-[10px] font-semibold uppercase tracking-wide text-emerald-600 pt-0.5">After</span>
        <p className="flex-1 min-w-0 text-gray-800 whitespace-pre-wrap break-words">
          {to ? parts.filter(p => p.type !== 'del').map((p, i) => (
            <span key={i} className={clsx(p.type === 'add' && 'bg-emerald-50 text-emerald-800 rounded px-0.5')}>{p.text}</span>
          )) : <span className="italic text-gray-400">(remove)</span>}
        </p>
      </div>
    </div>
  );
}
