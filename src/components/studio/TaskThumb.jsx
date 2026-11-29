import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Film, PenTool, Play, X, Smartphone, ExternalLink } from 'lucide-react';
import { studioApi } from '../../lib/studioService';

/**
 * Task pictures (Tomer, 29 Nov 2026: "make it visual — designers and editors think in frames"). The same picture the
 * Creative Weekly deck picks: work in progress → its latest Figma frame / Frame.io version, marked "WIP · Not final";
 * delivered → the Dropbox final, else one Figma frame (backend lib/studio/thumbs.js).
 * One shared store: every card asks for its task, the store batches them into one request (≤ 50 ids) and remembers
 * the answers for 20 minutes (the signed links last 12 h; the server re-picks every 15 min).
 */
const TTL = 20 * 60 * 1000;
const store = new Map();      // id → { at, value }   value: object | null (nothing to show)
const listeners = new Set();
let queue = new Set();
let timer = null;
const emit = () => listeners.forEach(fn => fn());

async function flush() {
  timer = null;
  const ids = [...queue].slice(0, 50);
  queue = new Set([...queue].slice(50));
  if (queue.size) timer = setTimeout(flush, 30);
  if (!ids.length) return;
  try {
    const r = await studioApi.thumbs(ids);
    for (const id of ids) store.set(id, { at: Date.now(), value: r?.thumbs?.[id] ?? null });
  } catch {
    for (const id of ids) store.set(id, { at: Date.now() - TTL + 60 * 1000, value: null });   // try again in a minute
  }
  emit();
}
function want(id) {
  if (!id) return;
  const hit = store.get(id);
  if (hit && Date.now() - hit.at < TTL) return;
  if (queue.has(id)) return;
  queue.add(id);
  if (!timer) timer = setTimeout(flush, 30);
}
const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

/** The picture for a task: undefined while loading, null when there's nothing to show. */
export function useThumb(id) {
  const key = id ? String(id) : null;
  useEffect(() => { want(key); }, [key]);
  return useSyncExternalStore(subscribe, () => (key ? store.get(key)?.value : null));
}

export const WIP_LABEL = 'WIP · Not final';

/** Small amber mark on the picture of unfinished work. */
export function WipMark({ compact = false, className = '' }) {
  return (
    <span title="The latest version — not the final" className={`rounded font-bold bg-[#ffb547] text-[#1a0b00] ${compact ? 'px-1 text-[8.5px]' : 'px-1.5 py-0.5 text-[10px]'} ${className}`}>
      {compact ? 'WIP' : WIP_LABEL}
    </span>
  );
}

function Fallback({ it, size = 22 }) {
  const color = it?.product?.color || '#8c93ff';
  return (
    <div className="absolute inset-0 flex items-center justify-center" style={{ background: `linear-gradient(150deg, ${color}26, ${color}0d)` }}>
      {it?.board === 'video' ? <Film size={size} style={{ color }} className="opacity-70" /> : <PenTool size={size} style={{ color }} className="opacity-70" />}
    </div>
  );
}

/**
 * A task's picture. fit 'cover' for cards, 'contain' (over a blurred copy) for the task panel's preview.
 * onOpen: makes it a button (opens the viewer).
 */
export function TaskThumb({ it, className = '', fit = 'cover', compact = false, onOpen, rounded = 'rounded-lg' }) {
  const t = useThumb(it?.id);
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [t?.thumb]);
  const show = t && !broken;
  const body = (
    <>
      {t === undefined && <div className="absolute inset-0 bg-gray-100 animate-pulse" />}
      {t !== undefined && !show && <Fallback it={it} size={compact ? 16 : 24} />}
      {show && fit === 'contain' && <img src={t.thumb} alt="" aria-hidden="true" className="absolute inset-0 w-full h-full object-cover scale-110 blur-xl opacity-40" />}
      {show && <img src={t.thumb} alt={it?.title ? `Latest picture of ${it.title}` : ''} loading="lazy" onError={() => setBroken(true)}
        className={`absolute inset-0 w-full h-full ${fit === 'contain' ? 'object-contain' : 'object-cover'}`} />}
      {show && (it?.board === 'video' || t.kind === 'video') && (
        <span className={`absolute ${compact ? 'left-1 bottom-1 w-4 h-4' : 'left-1.5 bottom-1.5 w-6 h-6'} rounded-full bg-black/55 text-white flex items-center justify-center`}>
          <Play size={compact ? 8 : 11} fill="#fff" className="ml-[1px]" />
        </span>
      )}
      {show && t.wip && <WipMark compact={compact} className={`absolute ${compact ? 'right-1 bottom-1' : 'right-1.5 bottom-1.5'}`} />}
    </>
  );
  const cls = `relative overflow-hidden bg-[#f4f5f8] ${rounded} ${className}`;
  if (onOpen && show) {
    return <button type="button" onClick={(e) => { e.stopPropagation(); onOpen(t); }} className={`${cls} block cursor-zoom-in`} title="Open full size">{body}</button>;
  }
  return <div className={cls}>{body}</div>;
}

// ── Viewer with safe zones ────────────────────────────────────────────────────────────────────────────────────────────
/**
 * Where each platform's interface sits on a 9:16 creative (approximate, % of the frame) — Tomer, 29 Nov 2026: "a
 * safe-zone overlay in the viewer, to catch text hidden under buttons before it goes out".
 */
export const SAFE_ZONES = {
  reels: { label: 'Reels', zones: [
    { top: 0, left: 0, right: 0, height: 14, text: 'Top bar' },
    { bottom: 0, left: 0, right: 0, height: 35, text: 'Caption, name & audio' },
    { bottom: 35, right: 0, width: 20, height: 30, text: 'Buttons' },
  ] },
  stories: { label: 'Stories', zones: [
    { top: 0, left: 0, right: 0, height: 14, text: 'Profile & progress bar' },
    { bottom: 0, left: 0, right: 0, height: 20, text: 'Reply & link sticker' },
  ] },
  tiktok: { label: 'TikTok', zones: [
    { top: 0, left: 0, right: 0, height: 9, text: 'Following / For You' },
    { bottom: 0, left: 0, right: 0, height: 26, text: 'Caption & sound' },
    { bottom: 26, right: 0, width: 16, height: 38, text: 'Buttons' },
  ] },
};

export function SafeZoneOverlay({ preset }) {
  const p = SAFE_ZONES[preset];
  if (!p) return null;
  return (
    <div className="absolute inset-0 pointer-events-none" aria-hidden="true">
      {p.zones.map((z, i) => (
        <div key={i} className="absolute flex items-center justify-center text-center"
          style={{
            top: z.top != null ? `${z.top}%` : undefined, bottom: z.bottom != null ? `${z.bottom}%` : undefined,
            left: z.left != null ? `${z.left}%` : undefined, right: z.right != null ? `${z.right}%` : undefined,
            width: z.width != null ? `${z.width}%` : undefined, height: `${z.height}%`,
            background: 'repeating-linear-gradient(135deg, rgba(226,68,92,.34) 0 10px, rgba(226,68,92,.22) 10px 20px)',
            outline: '1px dashed rgba(255,255,255,.7)',
          }}>
          <span className="text-[10px] sm:text-[11px] font-bold text-white px-1 leading-tight" style={{ textShadow: '0 1px 2px rgba(0,0,0,.6)' }}>{z.text}</span>
        </div>
      ))}
    </div>
  );
}

/** Full-screen viewer: the full-size picture (or the cut), with safe zones for vertical creatives. */
export function MediaLightbox({ media, title, links = [], onClose }) {
  const [ratio, setRatio] = useState(null);
  const [zone, setZone] = useState(null);
  const [failed, setFailed] = useState(false);
  const video = !!media?.play && !failed;
  const src = video ? media.play : (failed ? media?.thumb : (media?.full || media?.thumb));
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [onClose]);
  const vertical = ratio != null && ratio < 0.7;
  const box = useMemo(() => (ratio ? { aspectRatio: String(ratio), height: 'min(82vh, calc((100vw - 48px) / ' + ratio + '))' } : { height: '82vh', aspectRatio: '9 / 16' }), [ratio]);
  if (!media) return null;
  return createPortal(
    <div className="fixed inset-0 z-[120] bg-[#020617]/95 backdrop-blur-sm flex flex-col" role="dialog" aria-modal="true" aria-label={title || 'Preview'} onClick={onClose}>
      <div className="flex items-center gap-3 px-4 sm:px-6 py-3 text-white" onClick={(e) => e.stopPropagation()}>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] tracking-[.14em] uppercase text-[#8c93ff] font-semibold flex items-center gap-2">
            {media.source === 'figma' ? 'Figma' : media.source === 'frameio' ? 'Frame.io' : media.source === 'dropbox' ? 'Dropbox' : 'Preview'}
            {media.wip && <WipMark />}
          </div>
          <div className="font-bold text-[15px] truncate">{title}</div>
        </div>
        {vertical && (
          <div className="hidden sm:flex items-center gap-1 rounded-full bg-white/10 p-1" role="group" aria-label="Safe zones">
            <span className="text-[11px] text-white/60 px-2 flex items-center gap-1"><Smartphone size={12} /> Safe zones</span>
            {Object.entries(SAFE_ZONES).map(([k, p]) => (
              <button key={k} type="button" onClick={() => setZone(z => (z === k ? null : k))} aria-pressed={zone === k}
                className={`text-[12px] font-semibold px-3 py-1 rounded-full ${zone === k ? 'bg-white text-[#030b2e]' : 'text-white/80 hover:bg-white/10'}`}>{p.label}</button>
            ))}
          </div>
        )}
        {links.map(l => (
          <a key={l.href} href={l.href} target="_blank" rel="noopener noreferrer" className="hidden sm:inline-flex items-center gap-1.5 text-[12.5px] font-semibold px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20">
            {l.label} <ExternalLink size={12} />
          </a>
        ))}
        <button type="button" onClick={onClose} aria-label="Close" className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center"><X size={18} /></button>
      </div>
      <div className="flex-1 min-h-0 flex items-center justify-center p-4" onClick={(e) => e.stopPropagation()}>
        <div className="relative max-w-full" style={box}>
          {video
            ? <video src={src} controls autoPlay playsInline className="absolute inset-0 w-full h-full object-contain bg-black rounded-lg"
                onLoadedMetadata={(e) => { const v = e.currentTarget; if (v.videoWidth) setRatio(v.videoWidth / v.videoHeight); }} onError={() => setFailed(true)} />
            : <img src={src} alt={title || ''} className="absolute inset-0 w-full h-full object-contain rounded-lg"
                onLoad={(e) => { const i = e.currentTarget; if (i.naturalWidth) setRatio(i.naturalWidth / i.naturalHeight); }} onError={() => { if (!failed) setFailed(true); }} />}
          {zone && <SafeZoneOverlay preset={zone} />}
        </div>
      </div>
      {vertical && zone && <div className="text-center text-[11px] text-white/50 pb-3">Approximate — the apps move things a little between versions and devices.</div>}
    </div>,
    document.body,
  );
}
