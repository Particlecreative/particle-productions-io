import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronLeft, Check, CloudOff, Loader2, RefreshCw, Mic, Type, Users, Package, Clock, ChevronDown, Clapperboard, AlertCircle, X, FileDown, Eye, EyeOff, Shirt,
} from 'lucide-react';
import clsx from 'clsx';
import { homeApi } from '../home/homeApi';
import { minutes as fmtMinutes } from '../home/format';
import { downloadShotListPdf } from '../home/shotListPdf';
import {
  shootingOrder, progressOf, nextShot, effectiveTicks, enqueueTick, ackTicks, retryDelay, loadQueue, saveQueue, queueKey, OTHER,
} from './setLogic';

const storage = typeof window !== 'undefined' ? window.localStorage : null;

function Bar({ pct, className = '', tone = 'indigo' }) {
  return (
    <div className={clsx('h-1.5 overflow-hidden rounded-full bg-gray-100', className)}>
      <div className={clsx('h-full rounded-full transition-all duration-500', tone === 'done' ? 'bg-emerald-500' : 'bg-indigo-500')} style={{ width: `${pct}%` }} />
    </div>
  );
}

function Chip({ icon: Icon, children }) {
  return <span className="inline-flex max-w-full items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] text-gray-600"><Icon size={11} className="shrink-0" /><span className="truncate">{children}</span></span>;
}

function TickButton({ done, pending, onClick, big = false, label }) {
  return (
    <button onClick={onClick} aria-pressed={done} aria-label={label}
      className={clsx('flex shrink-0 items-center justify-center rounded-full border-2 transition active:scale-95',
        big ? 'h-14 w-14' : 'h-11 w-11',
        done ? 'border-emerald-500 bg-emerald-500 text-white shadow-sm' : 'border-gray-300 bg-white text-transparent hover:border-indigo-400')}>
      <Check size={big ? 26 : 20} strokeWidth={3} />
      {pending && <span className="sr-only">(not saved yet)</span>}
    </button>
  );
}

function ShotRow({ shot, done, pending, isNext, onTick, onZoom }) {
  return (
    <li className={clsx('flex gap-3 rounded-2xl border bg-white p-3 transition',
      isNext ? 'border-indigo-300 shadow-sm ring-2 ring-indigo-100 dark:ring-indigo-400/20' : 'border-gray-200/70 dark:border-white/10',
      done && 'opacity-60')}>
      <TickButton done={done} pending={pending} onClick={onTick} label={`${done ? 'Untick' : 'Tick'} shot ${shot.code}`} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className={clsx('font-mono text-sm font-bold text-gray-900', done && 'line-through')}>{shot.code}</span>
          <span className="truncate text-xs text-gray-500">{[shot.size, shot.angle, shot.move].filter(Boolean).join(' · ')}{shot.lens ? ` · ${shot.lens}` : ''}</span>
          {isNext && <span className="ml-auto shrink-0 rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">Next</span>}
          {pending && <CloudOff size={12} className="ml-auto shrink-0 text-amber-500" title="Not saved yet" />}
        </div>
        {shot.action && <p className="mt-1 text-[13px] leading-snug text-gray-800">{shot.action}</p>}
        {shot.audio && <p className="mt-1 flex gap-1.5 text-[13px] italic leading-snug text-gray-600"><Mic size={13} className="mt-0.5 shrink-0 text-gray-400" />“{shot.audio}”</p>}
        {shot.super && <p className="mt-1 flex gap-1.5 text-xs font-medium text-gray-700"><Type size={13} className="mt-px shrink-0 text-gray-400" />{shot.super}</p>}
        <div className="mt-1.5 flex flex-wrap gap-1">
          {shot.duration ? <Chip icon={Clock}>{shot.duration}s</Chip> : null}
          {shot.cast?.length > 0 && <Chip icon={Users}>{shot.cast.join(', ')}</Chip>}
          {shot.props?.length > 0 && <Chip icon={Package}>{shot.props.join(', ')}</Chip>}
          {shot.wardrobe && <Chip icon={Shirt}>{shot.wardrobe}</Chip>}
          {shot.product && <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-600">Product</span>}
        </div>
        {shot.notes && <p className="mt-1.5 text-[11px] text-gray-500">{shot.notes}</p>}
      </div>
      {shot.frame?.url && (
        <button onClick={() => onZoom(shot)} className="h-16 w-24 shrink-0 overflow-hidden rounded-xl bg-gray-100 sm:h-20 sm:w-32" aria-label={`See frame ${shot.code}`}>
          <img src={shot.frame.url} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
        </button>
      )}
    </li>
  );
}

/**
 * On set: the Shoot Mode shot list in shooting order, grouped by set-up, with a big tick per shot. Ticks show at once,
 * are queued on the phone (localStorage) and sent in the background; a failed save is retried (2s, 4s… a minute) and
 * again when the signal comes back. Other phones' ticks arrive every 30 seconds.
 * Props: scriptId.
 */
export default function OnSetView({ scriptId }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [queue, setQueue] = useState(() => loadQueue(storage, queueKey(scriptId)));
  const [sync, setSync] = useState({ state: 'idle', attempt: 0, error: '' });   // idle | saving | waiting
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
  const [hideDone, setHideDone] = useState(false);
  const [collapsed, setCollapsed] = useState({});
  const [zoom, setZoom] = useState(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const queueRef = useRef(queue);
  const inflight = useRef(false);
  const retryTimer = useRef(null);
  const attemptRef = useRef(0);

  // every change starts from queueRef (always current), so a save that lands mid-tick never loses a tick
  const setQ = useCallback((next) => {
    queueRef.current = next;
    saveQueue(storage, queueKey(scriptId), next);
    setQueue(next);
  }, [scriptId]);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setError('');
    try {
      const d = await homeApi.set(scriptId);
      setData(d);
    } catch (e) { if (!quiet) setError(e.message); }
  }, [scriptId]);

  const flush = useCallback(async () => {
    clearTimeout(retryTimer.current);
    if (inflight.current) return;
    const send = queueRef.current;
    if (!send.length) { setSync({ state: 'idle', attempt: 0, error: '' }); return; }
    inflight.current = true;
    setSync(s => ({ ...s, state: 'saving' }));
    try {
      const res = await homeApi.ticks(scriptId, send);
      setData(d => (d ? { ...d, ticks: res.ticks || d.ticks } : d));
      setQ(ackTicks(queueRef.current, send));
      attemptRef.current = 0;
      setSync({ state: 'idle', attempt: 0, error: '' });
      inflight.current = false;
      if (queueRef.current.length) flush();   // ticked again while saving
    } catch (e) {
      inflight.current = false;
      if (e.status === 404 || e.status === 403) {   // the script is gone or not yours — keeping them won't help
        setQ([]);
        setSync({ state: 'idle', attempt: 0, error: e.message });
        return;
      }
      attemptRef.current += 1;
      setSync({ state: 'waiting', attempt: attemptRef.current, error: e.message });
      retryTimer.current = setTimeout(flush, retryDelay(attemptRef.current));
    }
  }, [scriptId, setQ]);

  useEffect(() => { load(); }, [load]);
  // anything left from last time (closed the tab offline) goes out now
  useEffect(() => { if (queueRef.current.length) flush(); return () => clearTimeout(retryTimer.current); }, [flush]);

  useEffect(() => {
    const up = () => { setOnline(true); attemptRef.current = 0; flush(); load(true); };
    const down = () => setOnline(false);
    const seen = () => { if (document.visibilityState === 'visible') { flush(); load(true); } };
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    document.addEventListener('visibilitychange', seen);
    const poll = setInterval(() => { if (document.visibilityState === 'visible' && !inflight.current) load(true); }, 30000);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); document.removeEventListener('visibilitychange', seen); clearInterval(poll); };
  }, [flush, load]);

  const ticks = data?.ticks || {};
  const eff = useMemo(() => effectiveTicks(ticks, queue), [ticks, queue]);
  const groups = useMemo(() => shootingOrder(data?.shoot, ticks, queue), [data, ticks, queue]);
  const prog = useMemo(() => progressOf(groups), [groups]);
  const next = useMemo(() => nextShot(groups, ticks, queue), [groups, ticks, queue]);

  function tick(shot) {
    const done = !eff[shot.id]?.done;
    try { navigator.vibrate?.(done ? 15 : [8, 40, 8]); } catch { /* no vibration */ }
    setQ(enqueueTick(queueRef.current, { shot_id: shot.id, done, at: new Date().toISOString() }));
    flush();
  }

  async function pdf() {
    setPdfBusy(true);
    try { await downloadShotListPdf({ ...data, ticks: eff }); } catch (e) { setSync(s => ({ ...s, error: e.message })); }
    setPdfBusy(false);
  }

  const back = `/scripts?script_id=${scriptId}`;
  const waiting = queue.length;
  const syncChip = !online
    ? { icon: CloudOff, text: waiting ? `Offline · ${waiting} waiting` : 'Offline', cls: 'bg-amber-100 text-amber-700' }
    : sync.state === 'saving' ? { icon: Loader2, text: 'Saving…', cls: 'bg-gray-100 text-gray-600', spin: true }
    : sync.state === 'waiting' ? { icon: RefreshCw, text: `${waiting} not saved · retrying`, cls: 'bg-amber-100 text-amber-700' }
    : { icon: Check, text: 'Saved', cls: 'bg-emerald-50 text-emerald-700' };

  if (error && !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 p-6">
        <div className="w-full max-w-sm rounded-2xl border border-gray-200/70 bg-white p-6 text-center shadow-sm dark:border-white/10">
          <AlertCircle size={22} className="mx-auto text-red-500" />
          <p className="mt-2 text-sm font-medium text-gray-800">Couldn’t open the shot list</p>
          <p className="mt-1 text-xs text-gray-500">{error}</p>
          <div className="mt-4 flex justify-center gap-2">
            <Link to={back} className="rounded-xl border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50">Back</Link>
            <button onClick={() => load()} className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white"><RefreshCw size={14} /> Try again</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 pb-16">
      {/* header */}
      <header className="sticky top-0 z-20 border-b border-gray-200/70 bg-white/90 backdrop-blur dark:border-white/10">
        <div className="mx-auto max-w-3xl px-4 pb-3 pt-3">
          <div className="flex items-center gap-2">
            <Link to={back} className="-ml-1.5 rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-900" aria-label="Back to the script"><ChevronLeft size={20} /></Link>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-[15px] font-semibold text-gray-900">{data?.script?.title || 'Shot list'}</h1>
              <p className="truncate text-[11px] text-gray-500">{[data?.script?.project_name, data?.shoot?.product].filter(Boolean).join(' · ') || 'On set'}</p>
            </div>
            {data && (
              <span className={clsx('inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium', syncChip.cls)} role="status">
                <syncChip.icon size={12} className={syncChip.spin ? 'animate-spin' : ''} /> {syncChip.text}
              </span>
            )}
          </div>
          {data && prog.total > 0 && (
            <div className="mt-2.5">
              <div className="flex items-baseline justify-between text-xs">
                <span className="text-gray-600"><span className="text-base font-semibold tabular-nums text-gray-900">{prog.done}</span> / {prog.total} shots</span>
                <span className="text-gray-500">{prog.finished ? 'That’s a wrap' : prog.minutesLeft ? `~${fmtMinutes(prog.minutesLeft)} left` : `${prog.pct}%`}</span>
              </div>
              <Bar pct={prog.pct} tone={prog.finished ? 'done' : 'indigo'} className="mt-1.5" />
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-4 px-4 pt-4">
        {!data ? (
          <div className="space-y-3">{[0, 1, 2, 3].map(i => <div key={i} className="skeleton-block h-24 rounded-2xl" />)}</div>
        ) : !prog.total ? (
          <div className="rounded-2xl border border-dashed border-gray-300 bg-white p-8 text-center">
            <Clapperboard size={22} className="mx-auto text-gray-300" />
            <p className="mt-2 text-sm font-medium text-gray-800">No shot list yet</p>
            <p className="mt-1 text-xs text-gray-500">{data.shoot?.status === 'breaking' ? 'Shoot Mode is breaking the script into shots — check back in a minute.' : 'Turn on Shoot Mode in the script to break it into shots.'}</p>
            <Link to={back} className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-indigo-600 hover:underline"><ChevronLeft size={15} /> Back to the script</Link>
          </div>
        ) : (
          <>
            {sync.error && sync.state !== 'waiting' && <div className="rounded-xl bg-red-50 p-3 text-xs text-red-600">{sync.error}</div>}

            {/* next shot */}
            {next && (
              <section className="overflow-hidden rounded-2xl border border-indigo-200 bg-white shadow-sm dark:border-indigo-400/30">
                {next.shot.frame?.url && (
                  <button onClick={() => setZoom(next.shot)} className="block w-full bg-gray-100" aria-label="See the frame">
                    <img src={next.shot.frame.url} alt="" className={clsx('w-full object-cover', data.shoot.aspect === '9:16' ? 'mx-auto max-h-80 w-auto' : 'aspect-video')} />
                  </button>
                )}
                <div className="flex items-start gap-3 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-indigo-600">Next shot{next.groupId !== OTHER ? ` · set-up ${next.groupId}` : ''}</div>
                    <div className="mt-0.5 flex items-baseline gap-2">
                      <span className="font-mono text-xl font-bold text-gray-900">{next.shot.code}</span>
                      <span className="truncate text-sm text-gray-600">{[next.shot.size, next.shot.angle, next.shot.move].filter(Boolean).join(' · ')}</span>
                    </div>
                    {next.shot.action && <p className="mt-1.5 text-sm leading-snug text-gray-800">{next.shot.action}</p>}
                    {next.shot.audio && <p className="mt-1.5 flex gap-1.5 text-sm italic text-gray-600"><Mic size={14} className="mt-0.5 shrink-0 text-gray-400" />“{next.shot.audio}”</p>}
                  </div>
                  <TickButton big done={false} onClick={() => tick(next.shot)} label={`Mark shot ${next.shot.code} done`} />
                </div>
              </section>
            )}
            {prog.finished && (
              <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-center">
                <Check size={24} className="mx-auto text-emerald-600" />
                <p className="mt-1 text-sm font-semibold text-emerald-800">Every shot is done — that’s a wrap.</p>
              </section>
            )}

            {/* tools */}
            <div className="flex items-center gap-2">
              <button onClick={() => setHideDone(v => !v)} aria-pressed={hideDone}
                className={clsx('inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition', hideDone ? 'border-indigo-300 bg-indigo-50 text-indigo-700' : 'border-gray-200 bg-white text-gray-600')}>
                {hideDone ? <EyeOff size={13} /> : <Eye size={13} />} {hideDone ? 'Done hidden' : 'Hide done'}
              </button>
              <button onClick={pdf} disabled={pdfBusy} className="ml-auto inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-600 disabled:opacity-50">
                {pdfBusy ? <Loader2 size={13} className="animate-spin" /> : <FileDown size={13} />} PDF
              </button>
            </div>

            {/* set-ups */}
            {groups.map(g => {
              const open = !collapsed[g.id];
              const shots = hideDone ? g.shots.filter(s => !eff[s.id]?.done) : g.shots;
              const pct = Math.round((g.done / g.total) * 100);
              return (
                <section key={g.id}>
                  <button onClick={() => setCollapsed(c => ({ ...c, [g.id]: !c[g.id] }))} className="flex w-full items-center gap-3 rounded-2xl px-1 py-2 text-left" aria-expanded={open}>
                    <span className={clsx('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-bold', g.done === g.total ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-900 text-white')}>
                      {g.done === g.total ? <Check size={16} /> : g.id === OTHER ? '·' : g.setup.id}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-gray-900">{g.setup.location || 'Set-up'}</span>
                      <span className="mt-1 flex items-center gap-2">
                        <Bar pct={pct} tone={g.done === g.total ? 'done' : 'indigo'} className="w-24" />
                        <span className="text-[11px] tabular-nums text-gray-500">{g.done}/{g.total}{g.minutes ? ` · ~${fmtMinutes(g.minutes)}` : ''}</span>
                      </span>
                    </span>
                    <ChevronDown size={16} className={clsx('shrink-0 text-gray-400 transition', !open && '-rotate-90')} />
                  </button>
                  {open && (
                    <>
                      {g.setup.description && <p className="mb-2 px-1 text-xs text-gray-500">{g.setup.description}</p>}
                      {shots.length ? (
                        <ul className="space-y-2">
                          {shots.map(s => (
                            <ShotRow key={s.id} shot={s} done={!!eff[s.id]?.done} pending={!!eff[s.id]?.pending}
                              isNext={next?.shot.id === s.id} onTick={() => tick(s)} onZoom={setZoom} />
                          ))}
                        </ul>
                      ) : <p className="px-1 text-xs text-gray-400">All done here.</p>}
                    </>
                  )}
                </section>
              );
            })}

            {data.shoot.cast?.length > 0 && (
              <section className="rounded-2xl border border-gray-200/70 bg-white p-4 shadow-sm dark:border-white/10">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-400">Cast</h2>
                <ul className="mt-2 space-y-1.5">
                  {data.shoot.cast.map(c => <li key={c.name} className="text-xs text-gray-600"><span className="font-semibold text-gray-800">{c.name}</span>{c.description ? ` — ${c.description}` : ''}</li>)}
                </ul>
              </section>
            )}
          </>
        )}
      </main>

      {zoom && (
        <div className="fixed inset-0 z-50 flex flex-col bg-black/90 p-4" role="dialog" aria-modal="true" onClick={() => setZoom(null)}>
          <div className="flex items-center justify-between text-white">
            <span className="font-mono text-sm font-bold">{zoom.code}</span>
            <button className="rounded-lg p-2 hover:bg-white/10" aria-label="Close"><X size={20} /></button>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center">
            <img src={zoom.frame?.url} alt={zoom.code} className="max-h-full max-w-full rounded-lg object-contain" />
          </div>
          {zoom.action && <p className="mx-auto max-w-2xl pt-3 text-center text-sm text-white/80">{zoom.action}</p>}
        </div>
      )}
    </div>
  );
}
