// "New version of a winning script": pick one of your scripts, say what to change, Claude writes the new version.
import { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { Search, Sparkles, Check, FileText } from 'lucide-react';
import { DIRECTIONS } from './logic';
import { listScripts } from './api';

const when = (d) => { try { return new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); } catch { return ''; } };

export default function VersionPicker({ picked, setPicked, direction, setDirection, onWrite, error }) {
  const [scripts, setScripts] = useState(null);
  const [q, setQ] = useState('');
  useEffect(() => {
    let live = true;
    listScripts().then((r) => { if (live) setScripts(Array.isArray(r) ? r : []); }).catch(() => { if (live) setScripts([]); });
    return () => { live = false; };
  }, []);
  const shown = useMemo(() => {
    const s = (scripts || []).filter((x) => Number(x.scene_count) > 0);
    const t = q.trim().toLowerCase();
    return (t ? s.filter((x) => `${x.title} ${x.project_name || ''}`.toLowerCase().includes(t)) : s).slice(0, 40);
  }, [scripts, q]);

  return (
    <div className="space-y-5">
      <div>
        <p className="mb-2 text-xs font-semibold text-gray-500">1 · The script to start from</p>
        <div className="relative">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your scripts…"
            className="w-full rounded-xl focus-visible:rounded-xl focus-visible:outline-none border border-gray-200 bg-white py-2.5 pl-9 pr-3 text-sm text-gray-900 outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100" />
        </div>
        <div className="mt-2 max-h-64 overflow-y-auto rounded-2xl border border-gray-200 bg-white divide-y divide-gray-100">
          {scripts === null && Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 px-3.5 py-3 animate-pulse"><div className="h-3 w-1/2 rounded-full bg-gray-100" /><div className="ml-auto h-3 w-10 rounded-full bg-gray-100" /></div>
          ))}
          {scripts !== null && !shown.length && <p className="px-3.5 py-6 text-center text-sm text-gray-500">{q ? 'No script by that name' : 'No scripts with scenes yet'}</p>}
          {shown.map((s) => (
            <button key={s.id} type="button" onClick={() => setPicked(s)}
              className={clsx('w-full flex items-center gap-3 px-3.5 py-2.5 text-left transition-colors', picked?.id === s.id ? 'bg-indigo-50' : 'hover:bg-gray-50')}>
              <FileText size={15} className={picked?.id === s.id ? 'text-indigo-600' : 'text-gray-400'} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-gray-900">{s.title || 'Untitled'}</span>
                <span className="block truncate text-xs text-gray-500">{[s.project_name, `${s.scene_count} scenes`, when(s.updated_at)].filter(Boolean).join(' · ')}</span>
              </span>
              {picked?.id === s.id && <Check size={15} className="text-indigo-600 shrink-0" />}
            </button>
          ))}
        </div>
      </div>

      <div>
        <p className="mb-2 text-xs font-semibold text-gray-500">2 · What should the new version do?</p>
        <div className="mb-2 flex flex-wrap gap-1.5">
          {DIRECTIONS.map((d) => (
            <button key={d} type="button" onClick={() => setDirection(d)}
              className={clsx('rounded-full border px-2.5 py-1 text-xs font-medium transition-colors', direction === d ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white border-gray-200 text-gray-600 hover:border-indigo-300 hover:text-indigo-600')}>
              {d}
            </button>
          ))}
        </div>
        <textarea value={direction} onChange={(e) => setDirection(e.target.value)} rows={2} placeholder="e.g. Same story for Gravité, 15 seconds, open on the compliment"
          className="w-full rounded-2xl focus-visible:rounded-2xl focus-visible:outline-none border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900 shadow-sm outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100" />
      </div>

      {error && <p className="rounded-xl bg-red-50 px-3.5 py-2.5 text-sm text-red-600">{error}</p>}

      <button type="button" onClick={onWrite} disabled={!picked || !direction.trim()}
        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-40">
        <Sparkles size={15} /> Write the new version
      </button>
    </div>
  );
}
