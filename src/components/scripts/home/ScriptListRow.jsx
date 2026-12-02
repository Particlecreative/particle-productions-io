import { useState } from 'react';
import { MessageSquare } from 'lucide-react';
import clsx from 'clsx';
import StatusPill from './StatusPill';
import { statusMeta } from './status';
import { relTime } from './format';

/** One script in the compact list beside the editor: a small frame, the title, status, comments, last edit. */
export default function ScriptListRow({ card, selected, onSelect }) {
  const [broken, setBroken] = useState(false);
  const Icon = statusMeta(card.status).icon;
  return (
    <button
      onClick={() => onSelect(card.id)}
      className={clsx(
        'group flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition',
        selected ? 'bg-white shadow-sm ring-1 ring-indigo-200 dark:ring-indigo-400/30' : 'hover:bg-white/80 active:bg-white',
      )}
      aria-label={`Open script: ${card.title}`}
      aria-current={selected ? 'page' : undefined}
    >
      <span className="relative h-9 w-12 shrink-0 overflow-hidden rounded-lg bg-gray-100">
        {card.frame && !broken
          ? <img src={card.frame} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} className="h-full w-full object-cover" />
          : <span className="flex h-full w-full items-center justify-center text-gray-400"><Icon size={14} /></span>}
      </span>
      <span className="min-w-0 flex-1">
        <span className={clsx('block truncate text-[13px] font-medium', selected ? 'text-gray-900' : 'text-gray-700')}>{card.title}</span>
        <span className="mt-0.5 flex items-center gap-1.5">
          <StatusPill status={card.status} size="xs" />
          {card.open_comments > 0 && (
            <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-px text-[10.5px] font-semibold text-amber-700" title={`${card.open_comments} open comment${card.open_comments === 1 ? '' : 's'}`}>
              <MessageSquare size={9} /> {card.open_comments}
            </span>
          )}
          <span className="truncate text-[10.5px] text-gray-400">{relTime(card.updated_at)}</span>
        </span>
      </span>
    </button>
  );
}

export function ListRowSkeleton() {
  return (
    <div className="flex items-center gap-2.5 px-2.5 py-2">
      <div className="skeleton-block h-9 w-12 shrink-0 rounded-lg" />
      <div className="flex-1 space-y-1.5">
        <div className="skeleton-block h-3 w-3/4 rounded" />
        <div className="skeleton-block h-2.5 w-1/2 rounded" />
      </div>
    </div>
  );
}
