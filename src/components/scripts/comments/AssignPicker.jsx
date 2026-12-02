import { useState, useMemo, useEffect, useRef } from 'react';
import { Search, X, CalendarDays, UserMinus } from 'lucide-react';
import clsx from 'clsx';
import Avatar from './Avatar';

/**
 * A small popover: pick who a comment is assigned to (+ an optional due date).
 * onSave(assigneeId | null, dueDate | null) · onClose()
 */
export default function AssignPicker({ people = [], assigneeId = null, dueDate = null, onSave, onClose, align = 'left', className }) {
  const [q, setQ] = useState('');
  const [pickedId, setPickedId] = useState(assigneeId ? String(assigneeId) : null);
  const [due, setDue] = useState(dueDate ? String(dueDate).slice(0, 10) : '');
  const boxRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => { setTimeout(() => inputRef.current?.focus(), 40); }, []);
  useEffect(() => {
    const onDoc = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) onClose?.(); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose?.(); } };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey, true); };
  }, [onClose]);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return people.filter(p => !s || p.name.toLowerCase().includes(s) || String(p.email || '').toLowerCase().includes(s)).slice(0, 40);
  }, [q, people]);
  const picked = people.find(p => String(p.id) === String(pickedId));

  return (
    <div
      ref={boxRef}
      onClick={e => e.stopPropagation()}
      className={clsx(
        'absolute z-40 mt-1 w-72 max-w-[calc(100vw-2rem)] bg-white border border-gray-200/70 rounded-2xl shadow-xl overflow-hidden animate-fade-in',
        align === 'right' ? 'right-0' : 'left-0',
        className,
      )}
    >
      <div className="flex items-center gap-2 px-3 py-2 border-b border-gray-100">
        <Search size={14} className="text-gray-400 shrink-0" />
        <input
          ref={inputRef}
          value={q}
          onChange={e => setQ(e.target.value)}
          placeholder="Assign to…"
          className="flex-1 min-w-0 text-sm bg-transparent outline-none placeholder:text-gray-400 text-gray-800"
        />
        <button type="button" onClick={onClose} className="p-1 rounded-lg text-gray-400 hover:bg-gray-100" aria-label="Close"><X size={14} /></button>
      </div>
      <div className="max-h-56 overflow-y-auto py-1">
        {list.length === 0 && <p className="px-3 py-4 text-center text-xs text-gray-400">No one by that name</p>}
        {list.map(p => (
          <button
            key={p.id}
            type="button"
            onClick={() => setPickedId(String(p.id))}
            className={clsx('w-full flex items-center gap-2 px-3 py-1.5 text-left transition-colors', String(p.id) === String(pickedId) ? 'bg-indigo-50' : 'hover:bg-gray-50')}
          >
            <Avatar name={p.name} url={p.avatar_url} size="xs" className="ring-0" />
            <span className="text-sm text-gray-800 truncate">{p.name}</span>
            {String(p.id) === String(pickedId) && <span className="ml-auto text-[10px] font-semibold text-indigo-600">Selected</span>}
          </button>
        ))}
      </div>
      <div className="px-3 py-2.5 border-t border-gray-100 bg-gray-50 space-y-2">
        <label className="flex items-center gap-2 text-xs text-gray-500">
          <CalendarDays size={13} className="shrink-0" />
          <span className="shrink-0">Due</span>
          <input
            type="date"
            value={due}
            onChange={e => setDue(e.target.value)}
            disabled={!pickedId}
            className="flex-1 min-w-0 text-xs bg-white border border-gray-200 rounded-lg px-2 py-1 outline-none focus:border-indigo-400 disabled:opacity-50"
          />
          {due && <button type="button" onClick={() => setDue('')} className="text-gray-400 hover:text-gray-600" aria-label="Clear date"><X size={12} /></button>}
        </label>
        <div className="flex items-center gap-2">
          {assigneeId && (
            <button type="button" onClick={() => onSave?.(null, null)} className="flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-red-600 px-2 py-1.5 rounded-lg hover:bg-white">
              <UserMinus size={13} /> Unassign
            </button>
          )}
          <button
            type="button"
            disabled={!pickedId}
            onClick={() => onSave?.(pickedId, due || null)}
            className="ml-auto text-xs font-semibold bg-indigo-600 text-white px-3 py-1.5 rounded-lg hover:bg-indigo-700 disabled:opacity-40 transition-colors"
          >
            {picked ? `Assign to ${picked.name.split(' ')[0]}` : 'Assign'}
          </button>
        </div>
      </div>
    </div>
  );
}
