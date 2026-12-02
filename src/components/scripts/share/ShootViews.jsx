// Shoot Mode on the share page, read only (2 Dec 2026): the shot board (a panel per shot — frame, code, size / angle /
// move, action, VO, duration) and the shot list grouped by set-up, as the crew uses it on the day.
// shoot = { aspect, product, cast, setups: [{ id, location, description, minutes }], shots: [{ id, order, code, size,
// angle, move, lens, action, audio, super, duration, cast[], props[], wardrobe, setup, product, notes, frame: { url } }] }
import { useMemo } from 'react';
import clsx from 'clsx';
import { Clapperboard, Clock, MapPin, Package, Users, Film, Type } from 'lucide-react';
import { fmtRuntime } from '../../../lib/sceneText';
import { shotsBySetup } from './printPack';
import FramePins from '../comments/FramePins';

const SIZE_NAMES = { EWS: 'Extreme wide', WS: 'Wide', MWS: 'Medium wide', MS: 'Medium', MCU: 'Medium close-up', CU: 'Close-up', ECU: 'Extreme close-up', INSERT: 'Insert' };
const secs = (d) => (typeof d === 'number' ? `${Math.round(d * 10) / 10}s` : d || '');

export function shootRatio(aspect) {
  const m = String(aspect || '').match(/(\d+(?:\.\d+)?)\s*[:/x]\s*(\d+(?:\.\d+)?)/);
  return m ? `${m[1]} / ${m[2]}` : '16 / 9';
}
export const sortedShots = (shoot) => [...(shoot?.shots || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
/** Every shot frame, for the full-screen viewer (ImageLightbox items). */
export const shotFrameItems = (shoot) => sortedShots(shoot).filter((s) => s.frame?.url)
  .map((s) => ({ url: s.frame.url, prompt: s.frame_prompt || '', label: `Shot ${s.code}${s.action ? ` · ${s.action}` : ''}`, id: s.id }));

function Chip({ children, tone = 'gray' }) {
  return (
    <span className={clsx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium',
      tone === 'indigo' ? 'bg-indigo-50 text-indigo-700' : tone === 'amber' ? 'bg-amber-50 text-amber-700' : 'bg-gray-100 text-gray-600')}>{children}</span>
  );
}

function Summary({ shoot }) {
  const shots = shoot.shots || [];
  const total = shots.reduce((n, s) => n + (Number(s.duration) || 0), 0);
  const minutes = (shoot.setups || []).reduce((n, s) => n + (Number(s.minutes) || 0), 0);
  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-gray-500">
      <span><b className="font-semibold text-gray-900">{shots.length}</b> shots</span>
      <span className="h-1 w-1 rounded-full bg-gray-300" />
      <span className="flex items-center gap-1"><Clock size={13} className="text-gray-400" /><b className="font-semibold text-gray-900 tabular-nums">{fmtRuntime(total)}</b></span>
      <span className="h-1 w-1 rounded-full bg-gray-300" />
      <span><b className="font-semibold text-gray-900">{(shoot.setups || []).length}</b> set-ups{minutes ? <> · ~{Math.round(minutes / 6) / 10} h on set</> : null}</span>
      {shoot.product && <><span className="h-1 w-1 rounded-full bg-gray-300" /><span className="flex items-center gap-1"><Package size={13} className="text-gray-400" />{shoot.product}</span></>}
    </div>
  );
}

/** The shot board. onOpenFrame(shotId) opens a frame full screen. */
/** pins = { comments, focusId, canComment, onCreate, onOpenThread } → notes pinned on the frames (2 Dec 2026), optional. */
export function ShootBoard({ shoot, onOpenFrame, pins = null }) {
  const ratio = shootRatio(shoot?.aspect);
  const tall = /^(\d+(?:\.\d+)?) \/ (\d+(?:\.\d+)?)$/.test(ratio) && (() => { const [w, h] = ratio.split(' / ').map(Number); return h > w * 1.1; })();
  const shots = useMemo(() => sortedShots(shoot), [shoot]);
  const setupName = useMemo(() => Object.fromEntries((shoot?.setups || []).map((s) => [s.id, s.location])), [shoot]);
  if (!shots.length) return <Empty />;
  return (
    <div>
      <Summary shoot={shoot} />
      <div className={clsx('grid gap-4', tall ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4')}>
        {shots.map((s) => (
          <article key={s.id} className="group flex flex-col overflow-hidden rounded-2xl border border-gray-200/70 bg-white shadow-sm transition-shadow hover:shadow-md">
            <div className="relative overflow-hidden bg-gradient-to-br from-gray-100 to-gray-200" style={{ aspectRatio: ratio }}>
              {s.frame?.url ? (
                <button type="button" onClick={() => onOpenFrame?.(s.id)} className="absolute inset-0 cursor-zoom-in" aria-label={`Shot ${s.code} full screen`}>
                  <img src={s.frame.url} alt="" loading="lazy" draggable={false} className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.03]" />
                </button>
              ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-gray-400"><Film size={22} strokeWidth={1.5} /><span className="text-[11px]">No frame yet</span></div>
              )}
              <div className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-black/50 to-transparent" />
              <span className="pointer-events-none absolute left-2.5 top-2 font-particle-title text-2xl font-extrabold leading-none text-white drop-shadow">{s.code}</span>
              {s.duration ? <span className="pointer-events-none absolute right-2 top-2 rounded-full bg-black/45 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-md tabular-nums">{secs(s.duration)}</span> : null}
              {s.product && <span className="pointer-events-none absolute bottom-2 left-2 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">Product</span>}
              {s.frame?.url && pins && (
                <FramePins overlay size="sm" togglePosition="bottom-right" comments={pins.comments || []} shotId={s.id} sceneId={s.scene_id} imageUrl={s.frame.url}
                  canComment={pins.canComment !== false && !!pins.onCreate} people={pins.people || []} activeCommentId={pins.focusId}
                  onCreate={pins.onCreate} onOpenThread={pins.onOpenThread} />
              )}
            </div>
            <div className="flex flex-1 flex-col gap-2 p-3.5">
              <div className="flex flex-wrap gap-1">
                <Chip tone="indigo">{s.size}</Chip>
                {s.angle && <Chip>{s.angle}</Chip>}
                {s.move && <Chip>{s.move}</Chip>}
                {s.lens && <Chip>{s.lens}</Chip>}
              </div>
              {s.action && <p className="text-[13.5px] leading-snug text-gray-800">{s.action}</p>}
              {s.audio && (
                <p className="rounded-xl bg-indigo-50/70 px-2.5 py-1.5 text-[12.5px] leading-snug text-indigo-900/80 ring-1 ring-inset ring-indigo-100">
                  <span className="mr-1 text-[10px] font-semibold uppercase tracking-wider text-indigo-500">VO</span>{s.audio}
                </p>
              )}
              {s.super && <p className="flex items-start gap-1 text-[12px] text-amber-700"><Type size={12} className="mt-0.5 shrink-0" />{s.super}</p>}
              {s.setup && (
                <p className="mt-auto flex items-center gap-1 pt-1 text-[11.5px] text-gray-400"><MapPin size={11} /> Set-up {s.setup}{setupName[s.setup] ? ` · ${setupName[s.setup]}` : ''}</p>
              )}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

function Empty() {
  return (
    <div className="rounded-2xl border border-gray-200/70 bg-white py-16 text-center shadow-sm">
      <Clapperboard size={30} className="mx-auto mb-2 text-gray-300" />
      <p className="text-sm text-gray-400">No shots yet</p>
    </div>
  );
}

/** The shot list, grouped by set-up in shooting order. A table on wide screens, cards on a phone. */
export function ShotList({ shoot }) {
  const groups = useMemo(() => shotsBySetup(shoot), [shoot]);
  if (!groups.length) return <Empty />;
  return (
    <div className="space-y-5">
      <Summary shoot={shoot} />
      {groups.map(({ setup, shots }) => {
        const t = shots.reduce((n, s) => n + (Number(s.duration) || 0), 0);
        return (
          <section key={setup.id} className="overflow-hidden rounded-2xl border border-gray-200/70 bg-white shadow-sm">
            <header className="flex flex-wrap items-start gap-x-4 gap-y-1 border-b border-gray-100 bg-gray-50/60 px-4 py-3">
              <span className="font-particle-title text-[28px] font-extrabold leading-none text-indigo-600">{setup.id}</span>
              <div className="min-w-0 flex-1">
                <h3 className="font-particle-title text-lg font-bold uppercase leading-tight tracking-[0.03em] text-gray-900">{setup.location || 'Set-up'}</h3>
                {setup.description && <p className="text-[12.5px] text-gray-500">{setup.description}</p>}
              </div>
              <div className="flex items-center gap-2 text-[12px] text-gray-500">
                {setup.minutes ? <span className="rounded-full bg-white px-2.5 py-0.5 font-medium ring-1 ring-gray-200">~{setup.minutes} min</span> : null}
                <span className="rounded-full bg-white px-2.5 py-0.5 font-medium ring-1 ring-gray-200">{shots.length} shot{shots.length === 1 ? '' : 's'} · {fmtRuntime(t)}</span>
              </div>
            </header>

            {/* phone: cards */}
            <ul className="divide-y divide-gray-100 md:hidden">
              {shots.map((s) => (
                <li key={s.id} className="flex gap-3 px-4 py-3">
                  {s.frame?.url
                    ? <img src={s.frame.url} alt="" loading="lazy" className="h-14 w-24 shrink-0 rounded-lg object-cover ring-1 ring-black/5" />
                    : <div className="flex h-14 w-24 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-300"><Film size={16} /></div>}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-particle-title text-lg font-extrabold leading-none text-gray-900">{s.code}</span>
                      <span className="text-[11.5px] text-gray-500">{[SIZE_NAMES[s.size] || s.size, s.angle, s.move, s.lens].filter(Boolean).join(' · ')}</span>
                      {s.duration ? <span className="ml-auto text-[11.5px] tabular-nums text-gray-500">{secs(s.duration)}</span> : null}
                    </div>
                    {s.action && <p className="mt-1 text-[13px] leading-snug text-gray-800">{s.action}</p>}
                    {s.audio && <p className="mt-1 text-[12px] leading-snug text-indigo-900/70">“{s.audio}”</p>}
                    {(s.cast?.length > 0 || s.props?.length > 0) && (
                      <p className="mt-1 text-[11.5px] text-gray-400">{[s.cast?.length ? s.cast.join(', ') : null, s.props?.length ? s.props.join(', ') : null].filter(Boolean).join(' · ')}</p>
                    )}
                  </div>
                </li>
              ))}
            </ul>

            {/* wide: table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[900px] text-left">
                <thead className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-gray-400">
                  <tr className="border-b border-gray-100">
                    <th className="w-16 px-4 py-2.5">Shot</th>
                    <th className="w-24 px-2 py-2.5">Frame</th>
                    <th className="w-44 px-2 py-2.5">Camera</th>
                    <th className="px-2 py-2.5">Action</th>
                    <th className="px-2 py-2.5">Audio / super</th>
                    <th className="w-40 px-2 py-2.5"><span className="inline-flex items-center gap-1"><Users size={11} /> Cast · props</span></th>
                    <th className="w-14 px-2 py-2.5 text-right">Time</th>
                    <th className="w-44 px-4 py-2.5">Notes</th>
                  </tr>
                </thead>
                <tbody className="text-[13px]">
                  {shots.map((s) => (
                    <tr key={s.id} className="border-b border-gray-100 align-top last:border-0">
                      <td className="px-4 py-3 font-particle-title text-lg font-extrabold leading-none text-gray-900">{s.code}</td>
                      <td className="px-2 py-2.5">
                        {s.frame?.url ? <img src={s.frame.url} alt="" loading="lazy" className="h-12 w-20 rounded-md object-cover ring-1 ring-black/5" /> : <div className="h-12 w-20 rounded-md bg-gray-100" />}
                      </td>
                      <td className="px-2 py-3 text-gray-600">
                        <div className="font-medium text-gray-800">{SIZE_NAMES[s.size] || s.size}</div>
                        <div className="text-[12px]">{[s.angle, s.move, s.lens].filter(Boolean).join(' · ')}</div>
                      </td>
                      <td className="px-2 py-3 text-gray-800">{s.action}{s.product && <span className="ml-1.5 rounded-full bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">Product</span>}</td>
                      <td className="px-2 py-3 text-indigo-900/80">{s.audio}{s.super && <div className="mt-1 text-[12px] text-amber-700">Super: {s.super}</div>}</td>
                      <td className="px-2 py-3 text-[12px] text-gray-600">
                        {s.cast?.length ? <div>{s.cast.join(', ')}</div> : null}
                        {s.wardrobe ? <div className="text-gray-400">{s.wardrobe}</div> : null}
                        {s.props?.length ? <div className="text-gray-500">{s.props.join(', ')}</div> : null}
                      </td>
                      <td className="px-2 py-3 text-right tabular-nums text-gray-600">{secs(s.duration)}</td>
                      <td className="px-4 py-3 text-[12px] text-gray-500">{s.notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </div>
  );
}
