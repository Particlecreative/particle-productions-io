import { useState } from 'react';
import { Link } from 'react-router-dom';
import { MessageSquare, Clapperboard, Send, TrendingUp, Film, Clock, ListChecks, Scroll } from 'lucide-react';
import clsx from 'clsx';
import StatusPill from './StatusPill';
import { relTime, runtime, money, ratio } from './format';

const TINTS = [
  'from-indigo-50 to-white', 'from-slate-100 to-white', 'from-emerald-50 to-white', 'from-amber-50 to-white', 'from-sky-50 to-white', 'from-rose-50 to-white',
];
const tintOf = (id = '') => TINTS[[...String(id)].reduce((a, c) => a + c.charCodeAt(0), 0) % TINTS.length];
const initials = (name = '') => name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase()).join('') || '?';

/** The picture at the top of a card: the first storyboard frame, or a calm placeholder. */
export function CardFrame({ card, className = '' }) {
  const [broken, setBroken] = useState(false);
  const show = card.frame && !broken;
  return (
    <div className={clsx('relative aspect-video overflow-hidden bg-gray-100', className)}>
      {show ? (
        <img src={card.frame} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)}
          className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]" />
      ) : (
        <div className={clsx('flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br dark:from-white/[0.06] dark:to-white/[0.02]', tintOf(card.id))}>
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white/80 text-gray-400 shadow-sm dark:bg-white/10">
            <Scroll size={18} />
          </span>
          <span className="max-w-[80%] truncate text-[11px] font-medium uppercase tracking-wider text-gray-400">{card.product || 'No frames yet'}</span>
        </div>
      )}
    </div>
  );
}

function ResultsLine({ results }) {
  if (!results) return null;
  const label = results.kinds?.length === 1 && results.kinds[0] === 'tv' ? 'MER' : 'ROAS';
  const good = results.roas != null && results.roas >= (label === 'MER' ? 0.5 : 1.5);
  return (
    <div className="flex items-center gap-1.5 text-xs">
      <TrendingUp size={13} className={good ? 'text-emerald-600' : 'text-gray-400'} />
      {results.spend != null ? (
        <span className="text-gray-600">
          <span className="font-semibold text-gray-800">{money(results.spend)}</span> spent
          {results.roas != null && <> · {label} <span className={clsx('font-semibold', good ? 'text-emerald-600' : 'text-gray-800')}>{ratio(results.roas)}</span></>}
        </span>
      ) : <span className="text-gray-500">{results.count} linked ad{results.count === 1 ? '' : 's'} · no numbers yet</span>}
      {results.live && <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-px text-[10.5px] font-medium text-emerald-700"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />Live</span>}
    </div>
  );
}

function ShootLine({ shoot }) {
  if (!shoot) return null;
  if (!shoot.shots) {
    return <div className="flex items-center gap-1.5 text-xs text-gray-500"><Clapperboard size={13} className="text-gray-400" /> {shoot.status === 'failed' ? 'Shoot Mode failed — open to retry' : 'Shoot Mode is breaking it into shots…'}</div>;
  }
  const pct = Math.round((shoot.done / shoot.shots) * 100);
  return (
    <div>
      <div className="flex items-center gap-1.5 text-xs text-gray-600">
        <Clapperboard size={13} className="text-gray-400" />
        <span><span className="font-semibold text-gray-800">{shoot.shots}</span> shots · {shoot.drawn} drawn{shoot.done ? ` · ${shoot.done} shot` : ''}</span>
      </div>
      {shoot.done > 0 && (
        <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-gray-100">
          <div className="h-full rounded-full bg-indigo-500 transition-all" style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}

/**
 * One script on the Scripts home.
 * Props: card (GET /api/scripts-home row), onOpen(id), onAction(kind, card) — kind 'handoff' | 'results'.
 */
export default function ScriptCard({ card, onOpen, onAction }) {
  const canHandOff = card.status === 'approved' || card.status === 'production';
  const sub = [card.product, card.project_name].filter(Boolean).join(' · ');
  return (
    <article className="group relative flex flex-col overflow-hidden rounded-2xl border border-gray-200/70 bg-white shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-md focus-within:ring-2 focus-within:ring-indigo-200 dark:border-white/10">
      <button onClick={() => onOpen(card.id)} className="flex flex-1 flex-col text-left outline-none" aria-label={`Open script: ${card.title}`}>
        <div className="relative">
          <CardFrame card={card} />
          <StatusPill status={card.status} solid className="absolute left-3 top-3" />
          {card.open_comments > 0 && (
            <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-amber-400 px-2 py-0.5 text-[11px] font-semibold text-amber-950 shadow-sm" title={`${card.open_comments} open comment${card.open_comments === 1 ? '' : 's'}`}>
              <MessageSquare size={11} /> {card.open_comments}
            </span>
          )}
          {card.seconds > 0 && (
            <span className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full bg-gray-900/70 px-2 py-0.5 text-[11px] font-medium tabular-nums text-white backdrop-blur">
              <Clock size={11} /> {runtime(card.seconds)}
            </span>
          )}
        </div>
        <div className="flex flex-1 flex-col gap-2.5 p-4">
          <div>
            <h3 className="line-clamp-2 text-[15px] font-semibold leading-snug text-gray-900">{card.title}</h3>
            <p className="mt-0.5 truncate text-xs text-gray-500">{sub || 'No production yet'}</p>
          </div>
          <ShootLine shoot={card.shoot} />
          <ResultsLine results={card.results} />
          <div className="mt-auto flex items-center gap-2 pt-1 text-[11px] text-gray-500">
            {card.owner && (
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gray-100 text-[9px] font-semibold text-gray-600" title={card.owner}>{initials(card.owner)}</span>
            )}
            <span className="truncate">{card.owner ? card.owner.split(' ')[0] : 'Unknown'}</span>
            <span className="text-gray-300">·</span>
            <span className="whitespace-nowrap" title={card.updated_at ? new Date(card.updated_at).toLocaleString() : ''}>{relTime(card.updated_at)}</span>
            <span className="ml-auto inline-flex items-center gap-1 whitespace-nowrap"><Film size={11} /> {card.scene_count} scene{card.scene_count === 1 ? '' : 's'}</span>
          </div>
        </div>
      </button>
      {(card.shoot?.shots > 0 || canHandOff || card.results) && (
        <div className="flex items-center gap-1 border-t border-gray-100 px-2 py-1.5">
          {card.shoot?.shots > 0 && (
            <Link to={`/scripts/${card.id}/set`} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-gray-600 transition hover:bg-gray-100 hover:text-gray-900">
              <ListChecks size={14} /> On set
            </Link>
          )}
          {canHandOff && (
            <button onClick={() => onAction?.('handoff', card)} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-gray-600 transition hover:bg-gray-100 hover:text-gray-900">
              <Send size={14} /> {card.status === 'production' ? 'Hand-off' : 'Hand off'}
            </button>
          )}
          <button onClick={() => onAction?.('results', card)} className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-gray-600 transition hover:bg-gray-100 hover:text-gray-900">
            <TrendingUp size={14} /> Results
          </button>
        </div>
      )}
    </article>
  );
}

export function CardSkeleton() {
  return (
    <div className="overflow-hidden rounded-2xl border border-gray-200/70 bg-white shadow-sm dark:border-white/10">
      <div className="skeleton-block aspect-video w-full" />
      <div className="space-y-2.5 p-4">
        <div className="skeleton-block h-4 w-3/4 rounded" />
        <div className="skeleton-block h-3 w-1/2 rounded" />
        <div className="skeleton-block h-3 w-2/3 rounded" />
      </div>
    </div>
  );
}
