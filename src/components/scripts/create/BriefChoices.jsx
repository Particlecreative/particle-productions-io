// Writing from a brief: product, length, angle and call to action — with smart defaults — then 2–3 options.
import { useState } from 'react';
import clsx from 'clsx';
import { Sparkles, ClipboardList, ChevronDown, ExternalLink, Package, Clock3, Compass, MousePointerClick } from 'lucide-react';
import { PRODUCTS, LENGTHS, ANGLES, CTAS } from './logic';

const TOP = PRODUCTS.slice(0, 7);

function Pills({ options, value, onChange, render = (o) => o, allowNone, noneLabel = 'Claude picks' }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {allowNone && (
        <button type="button" onClick={() => onChange('')}
          className={clsx('rounded-full px-2.5 py-1 text-xs font-medium border transition-colors', !value ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white border-gray-200 text-gray-600 hover:border-indigo-300 hover:text-indigo-600')}>
          {noneLabel}
        </button>
      )}
      {options.map((o) => (
        <button key={o} type="button" onClick={() => onChange(o)}
          className={clsx('rounded-full px-2.5 py-1 text-xs font-medium border transition-colors', value === o ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white border-gray-200 text-gray-600 hover:border-indigo-300 hover:text-indigo-600')}>
          {render(o)}
        </button>
      ))}
    </div>
  );
}

function Row({ icon: Icon, label, children }) {
  return (
    <div>
      <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-gray-500"><Icon size={14} className="text-gray-400" /> {label}</p>
      {children}
    </div>
  );
}

export default function BriefChoices({ brief, setBrief, ticket, choices, setChoices, onWrite, error }) {
  const [showTicket, setShowTicket] = useState(false);
  const set = (k) => (v) => setChoices((c) => ({ ...c, [k]: v }));

  return (
    <div className="space-y-5">
      {ticket ? (
        <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 flex items-center justify-center shrink-0"><ClipboardList size={17} className="text-indigo-600" /></div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-gray-900">{ticket.name}</p>
              <p className="text-xs text-gray-500">{[ticket.board, ticket.group].filter(Boolean).join(' · ') || 'Monday ticket'}{!ticket.has_update && ' · no brief update yet — Claude uses the columns'}</p>
            </div>
            {ticket.url && <a href={ticket.url} target="_blank" rel="noreferrer" className="text-gray-400 hover:text-indigo-600" aria-label="Open in Monday"><ExternalLink size={15} /></a>}
          </div>
          <button type="button" onClick={() => setShowTicket((s) => !s)} className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-indigo-600">
            <ChevronDown size={13} className={clsx('transition-transform', showTicket && 'rotate-180')} /> {showTicket ? 'Hide the brief' : 'See the brief'}
          </button>
          {showTicket && (
            <textarea value={brief} onChange={(e) => setBrief(e.target.value)} rows={8}
              className="mt-2 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 text-xs leading-relaxed text-gray-700 outline-none focus:border-indigo-400" />
          )}
        </div>
      ) : (
        <div>
          <p className="mb-2 text-xs font-semibold text-gray-500">The brief</p>
          <textarea value={brief} onChange={(e) => setBrief(e.target.value)} rows={4}
            className="w-full rounded-2xl focus-visible:rounded-2xl focus-visible:outline-none border border-gray-200 bg-white px-4 py-3 text-sm leading-relaxed text-gray-900 shadow-sm outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100" />
        </div>
      )}

      <Row icon={Package} label="Product">
        <Pills options={TOP} value={choices.product} onChange={set('product')} allowNone noneLabel="From the brief" />
        <div className="mt-2 flex items-center gap-2">
          <input value={TOP.includes(choices.product) ? '' : choices.product}
            onChange={(e) => set('product')(e.target.value)}
            list="cp-script-products" placeholder="Another product…"
            className="w-full sm:w-64 rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs text-gray-900 outline-none focus:border-indigo-400" />
          <datalist id="cp-script-products">{PRODUCTS.map((p) => <option key={p} value={p} />)}</datalist>
        </div>
      </Row>

      <Row icon={Clock3} label="Length">
        <Pills options={LENGTHS} value={choices.length} onChange={set('length')} render={(n) => `${n}s`} />
      </Row>

      <Row icon={Compass} label="Angle">
        <Pills options={ANGLES} value={choices.angle} onChange={set('angle')} allowNone noneLabel="A different one each" />
      </Row>

      <Row icon={MousePointerClick} label="Call to action">
        <Pills options={CTAS} value={choices.cta} onChange={set('cta')} allowNone />
      </Row>

      {error && <p className="rounded-xl bg-red-50 px-3.5 py-2.5 text-sm text-red-600">{error}</p>}

      <button type="button" onClick={onWrite} disabled={!brief.trim()}
        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-40">
        <Sparkles size={15} /> Write 3 options
      </button>
      <p className="text-center text-xs text-gray-400">Takes about a minute. You pick one and can edit every scene before it’s created.</p>
    </div>
  );
}
