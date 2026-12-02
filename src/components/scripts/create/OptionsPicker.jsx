// 2–3 options Claude wrote from the brief, side by side: title, hook, angle, length, scenes — pick one to edit.
import { useState } from 'react';
import clsx from 'clsx';
import { Check, RefreshCw, Quote, ChevronDown } from 'lucide-react';
import { htmlToPlain } from './logic';

export default function OptionsPicker({ options, onPick, onRewrite }) {
  const [open, setOpen] = useState(null);
  return (
    <div className="space-y-4">
      <div className={clsx('grid gap-3', options.length >= 3 ? 'md:grid-cols-3' : 'md:grid-cols-2')}>
        {options.map((o, i) => (
          <div key={o.id || i} className="flex flex-col rounded-2xl border border-gray-200 bg-white p-4 shadow-sm hover:border-indigo-300 transition-colors">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Option {i + 1}</p>
            <h3 className="mt-1 text-base font-semibold text-gray-900 leading-snug">{o.title || `Option ${i + 1}`}</h3>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {o.angle && <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-600">{o.angle}</span>}
              <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-600">{o.length_seconds}s</span>
              <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-600">{o.scenes.length} scene{o.scenes.length === 1 ? '' : 's'}</span>
            </div>
            {o.hook && (
              <p className="mt-3 flex gap-1.5 text-sm text-gray-800 leading-relaxed">
                <Quote size={14} className="mt-0.5 shrink-0 text-indigo-400" /> <span>{o.hook}</span>
              </p>
            )}
            {o.why && <p className="mt-2 text-xs text-gray-500 leading-relaxed">{o.why}</p>}
            <button type="button" onClick={() => setOpen(open === i ? null : i)} className="mt-3 inline-flex items-center gap-1 self-start text-xs font-medium text-indigo-600">
              <ChevronDown size={13} className={clsx('transition-transform', open === i && 'rotate-180')} /> {open === i ? 'Hide scenes' : 'Read the scenes'}
            </button>
            {open === i && (
              <ol className="mt-2 space-y-2 border-t border-gray-100 pt-2">
                {o.scenes.map((s, k) => (
                  <li key={s.id || k} className="text-xs leading-relaxed">
                    <p className="font-semibold text-gray-700">{k + 1}. {s.location || 'Scene'}{s.duration ? ` · ${s.duration}` : ''}</p>
                    {s.what_we_see && <p className="text-gray-600 whitespace-pre-line">{htmlToPlain(s.what_we_see)}</p>}
                    {s.what_we_hear && <p className="text-indigo-600 whitespace-pre-line">{htmlToPlain(s.what_we_hear)}</p>}
                  </li>
                ))}
              </ol>
            )}
            <div className="mt-auto pt-4">
              <button type="button" onClick={() => onPick(o)}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700">
                <Check size={15} /> Use this one
              </button>
            </div>
          </div>
        ))}
      </div>
      <button type="button" onClick={onRewrite}
        className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
        <RefreshCw size={14} /> Write new options
      </button>
    </div>
  );
}
