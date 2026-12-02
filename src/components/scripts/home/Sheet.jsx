import { useEffect } from 'react';
import { X } from 'lucide-react';

/**
 * A side sheet (full screen on a phone): the hand-off and results panels open in it.
 * Props: open, onClose, title, subtitle, icon (lucide component), width ('md' | 'lg'), children, footer.
 */
export default function Sheet({ open, onClose, title, subtitle, icon: Icon, width = 'lg', children, footer }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={title}>
      <button className="drawer-overlay absolute inset-0 bg-gray-900/30 backdrop-blur-[2px] animate-fade-in" onClick={onClose} aria-label="Close" />
      <div className={`drawer-panel relative flex h-full w-full flex-col bg-white shadow-xl animate-slide-in-right ${width === 'md' ? 'sm:max-w-md' : 'sm:max-w-xl'}`}>
        <header className="flex items-start gap-3 border-b border-gray-100 px-5 py-4">
          {Icon && (
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-white/5">
              <Icon size={18} />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-base font-semibold text-gray-900">{title}</h2>
            {subtitle && <p className="mt-0.5 truncate text-xs text-gray-500">{subtitle}</p>}
          </div>
          <button onClick={onClose} className="-mr-1 rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700" aria-label="Close">
            <X size={18} />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto bg-gray-50/60 px-4 py-4 sm:px-5">{children}</div>
        {footer && <footer className="border-t border-gray-100 px-5 py-3">{footer}</footer>}
      </div>
    </div>
  );
}
