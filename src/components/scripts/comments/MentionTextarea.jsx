import { useState, useRef, useEffect, useMemo, forwardRef, useImperativeHandle } from 'react';
import clsx from 'clsx';
import Avatar from './Avatar';
import { extractMentionIds } from './commentUtils';

const TRIGGER = /(?:^|[\s([{])@([\p{L}\p{N}_'’-]*(?: [\p{L}\p{N}_'’-]*)?)$/u;

/**
 * A textarea that suggests CP people after "@" and sends with ⌘↵ / Ctrl↵.
 * onSubmit(text, mentionIds) · onCancel() on Esc · people = [{ id, name, email?, avatar_url? }] (empty → no suggestions).
 * The ref exposes focus().
 */
const MentionTextarea = forwardRef(function MentionTextarea({
  value, onChange, onSubmit, onCancel, people = [], placeholder = 'Write a comment…', rows = 2, autoFocus = false,
  className, disabled = false, placement = 'bottom', maxRows = 10,
}, ref) {
  const taRef = useRef(null);
  const [query, setQuery] = useState(null);   // text after "@" while choosing, else null
  const [active, setActive] = useState(0);

  useImperativeHandle(ref, () => ({ focus: () => taRef.current?.focus() }), []);
  useEffect(() => { if (autoFocus) setTimeout(() => taRef.current?.focus(), 60); }, [autoFocus]);

  // Grow with the text (up to maxRows)
  useEffect(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const line = parseFloat(getComputedStyle(el).lineHeight) || 20;
    el.style.height = `${Math.min(el.scrollHeight, line * maxRows + 16)}px`;
  }, [value, maxRows]);

  const matches = useMemo(() => {
    if (query == null || !people.length) return [];
    const q = query.toLowerCase();
    return people.filter(p => {
      const n = String(p.name || '').toLowerCase();
      return !q || n.startsWith(q) || n.split(/\s+/).some(w => w.startsWith(q)) || String(p.email || '').toLowerCase().startsWith(q);
    }).slice(0, 6);
  }, [query, people]);

  function readTrigger(text, caret) {
    const m = TRIGGER.exec(text.slice(0, caret));
    setQuery(m ? m[1] : null);
    setActive(0);
  }

  function pick(p) {
    const el = taRef.current;
    const caret = el?.selectionStart ?? value.length;
    const before = value.slice(0, caret);
    const m = TRIGGER.exec(before);
    if (!m) return;
    const start = caret - m[1].length - 1;   // the "@"
    const next = `${value.slice(0, start)}@${p.name} ${value.slice(caret)}`;
    onChange(next);
    setQuery(null);
    const pos = start + p.name.length + 2;
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(pos, pos); });
  }

  function submit() {
    const text = value.trim();
    if (!text || disabled) return;
    onSubmit?.(text, extractMentionIds(text, people));
  }

  function onKeyDown(e) {
    if (matches.length && query != null) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => (a + 1) % matches.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => (a - 1 + matches.length) % matches.length); return; }
      if ((e.key === 'Enter' && !e.metaKey && !e.ctrlKey) || e.key === 'Tab') { e.preventDefault(); pick(matches[active]); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setQuery(null); return; }
    }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit(); return; }
    if (e.key === 'Escape' && onCancel) { e.preventDefault(); e.stopPropagation(); onCancel(); }
  }

  return (
    <div className="relative">
      <textarea
        ref={taRef}
        value={value}
        disabled={disabled}
        rows={rows}
        placeholder={placeholder}
        onChange={e => { onChange(e.target.value); readTrigger(e.target.value, e.target.selectionStart); }}
        onKeyDown={onKeyDown}
        onClick={e => readTrigger(e.currentTarget.value, e.currentTarget.selectionStart)}
        onBlur={() => setTimeout(() => setQuery(null), 150)}
        className={clsx(
          'w-full text-sm leading-relaxed text-gray-800 bg-white border border-gray-200 rounded-xl px-3 py-2 outline-none resize-none transition-shadow',
          'placeholder:text-gray-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-500/10 disabled:opacity-60',
          className,
        )}
      />
      {query != null && matches.length > 0 && (
        <div
          role="listbox"
          className={clsx(
            'absolute left-0 right-0 z-30 bg-white border border-gray-200/70 rounded-xl shadow-lg py-1 overflow-hidden animate-fade-in',
            placement === 'top' ? 'bottom-full mb-1' : 'top-full mt-1',
          )}
        >
          <div className="px-3 pt-1 pb-1.5 text-[10px] font-medium uppercase tracking-wide text-gray-400">Mention someone</div>
          {matches.map((p, i) => (
            <button
              key={p.id}
              type="button"
              role="option"
              aria-selected={i === active}
              onMouseDown={e => { e.preventDefault(); pick(p); }}
              onMouseEnter={() => setActive(i)}
              className={clsx('w-full flex items-center gap-2 px-3 py-1.5 text-left transition-colors', i === active ? 'bg-indigo-50' : 'hover:bg-gray-50')}
            >
              <Avatar name={p.name} url={p.avatar_url} size="xs" className="ring-0" />
              <span className="text-sm text-gray-800 truncate">{p.name}</span>
              {p.email && <span className="ml-auto text-[11px] text-gray-400 truncate">{p.email}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
});

export default MentionTextarea;
