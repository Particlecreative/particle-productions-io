// While Claude reads or writes: a calm skeleton of what's coming, with the server's progress line.
import { Loader2 } from 'lucide-react';

export default function Working({ stage, title = 'Working on it', cards = 3, columns = false }) {
  return (
    <div className="space-y-4" aria-live="polite" aria-busy="true">
      <div className="flex items-center gap-2.5 rounded-xl bg-indigo-50 px-3.5 py-3">
        <Loader2 size={16} className="animate-spin text-indigo-600 shrink-0" />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-gray-900">{title}</p>
          {stage && <p className="text-xs text-gray-500 truncate">{stage}</p>}
        </div>
      </div>
      <div className={columns ? 'grid gap-3 sm:grid-cols-3' : 'space-y-3'}>
        {Array.from({ length: cards }).map((_, i) => (
          <div key={i} className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm animate-pulse" style={{ animationDelay: `${i * 120}ms` }}>
            <div className="h-3 w-24 rounded-full bg-gray-100" />
            <div className="mt-3 h-2.5 w-full rounded-full bg-gray-100" />
            <div className="mt-2 h-2.5 w-5/6 rounded-full bg-gray-100" />
            <div className="mt-2 h-2.5 w-2/3 rounded-full bg-gray-100" />
          </div>
        ))}
      </div>
    </div>
  );
}
