// Script views, 2026 (Tomer, 30 Nov 2026: "the storyboard — small text, cut off, with <br>, messy; play — text is huge,
// image is tiny; clicking an image should be full screen; in the table images are tiny … fix fonts, colors, look, size,
// and make sure it reflects in the sharing").
// One set of views for the editor (StoryboardEditor) and the share link (ScriptSharePage):
//   StoryboardGrid  — big frames, number + timing on the picture, clean reflowed text, S / M / L card sizes
//   ScenePresenter  — "Play": the frame dominates, readable text beside it, a filmstrip, an animatic that advances by
//                     each scene's timing, keyboard (← → Space F Esc) and swipe
//   ImageLightbox   — any frame full screen, ← → through every frame of the script, prompt + copy, open original
import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import DOMPurify from 'dompurify';
import clsx from 'clsx';
import {
  X, ChevronLeft, ChevronRight, Play, Pause, Maximize2, Minimize2, Volume2, Film, Copy, Check,
  ExternalLink, Clock, Images, Rows3, LayoutGrid, Grid3x3, Eye, MapPinPlus,
} from 'lucide-react';
import { reflowHtml, sceneSeconds, durationLabel, fmtRuntime } from '../../lib/sceneText';
import FramePins from './comments/FramePins';

const PURIFY = {
  ALLOWED_TAGS: ['b', 'i', 'u', 'strong', 'em', 'span', 'br', 'font', 'p'],
  ALLOWED_ATTR: ['style', 'class', 'data-muted', 'color'],
};
const pad2 = (n) => String(n).padStart(2, '0');
const hasText = (html) => !!String(html || '').replace(/<[^>]*>|&nbsp;/g, '').trim();

/** Scene text, reflowed and sanitized. `clamp` = max lines (the rest opens in Play). */
export function SceneText({ html, field = 'see', className, clamp, empty = null }) {
  const clean = useMemo(() => DOMPurify.sanitize(reflowHtml(html, { field }), PURIFY), [html, field]);
  if (!hasText(clean)) return empty;
  return (
    <div
      className={clsx('sv-text', className)}
      style={clamp ? { display: '-webkit-box', WebkitLineClamp: clamp, WebkitBoxOrient: 'vertical', overflow: 'hidden' } : undefined}
      dangerouslySetInnerHTML={{ __html: clean }}
    />
  );
}

/** Every frame of the script, in order — what the lightbox steps through. */
export function sceneImageItems(scenes) {
  const out = [];
  (scenes || []).forEach((s, si) => (s.images || []).forEach((im, ii) => {
    if (im?.url) out.push({ url: im.url, prompt: im.prompt || '', label: `Scene ${si + 1}${s.location ? ` · ${s.location}` : ''}`, si, ii, id: im.id });
  }));
  return out;
}
export const itemIndex = (items, si, ii) => Math.max(0, items.findIndex((x) => x.si === si && x.ii === ii));

/** The frames' shape, read from the first picture: '16 / 9', '4 / 3', '1 / 1' or '9 / 16'. */
export function useFrameRatio(scenes) {
  const first = useMemo(() => (scenes || []).find((s) => s.images?.[0]?.url)?.images[0].url, [scenes]);
  const [ratio, setRatio] = useState('16 / 9');
  useEffect(() => {
    if (!first) return undefined;
    let live = true;
    const im = new Image();
    im.onload = () => {
      if (!live || !im.naturalWidth) return;
      const r = im.naturalWidth / im.naturalHeight;
      setRatio(r < 0.8 ? '9 / 16' : r < 1.15 ? '1 / 1' : r < 1.55 ? '4 / 3' : '16 / 9');
    };
    im.src = first;
    return () => { live = false; };
  }, [first]);
  return ratio;
}

function readPref(key, fallback) { try { return localStorage.getItem(key) || fallback; } catch { return fallback; } }
function writePref(key, v) { try { localStorage.setItem(key, v); } catch { /* private window */ } }

const SIZES = [
  { id: 's', label: 'Small cards', icon: Grid3x3 },
  { id: 'm', label: 'Medium cards', icon: LayoutGrid },
  { id: 'l', label: 'Large cards', icon: Rows3 },
];
const COLS = {
  wide: { s: 'grid-cols-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5', m: 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3', l: 'grid-cols-1 lg:grid-cols-2' },
  tall: { s: 'grid-cols-3 md:grid-cols-5 xl:grid-cols-7', m: 'grid-cols-2 md:grid-cols-3 xl:grid-cols-5', l: 'grid-cols-2 md:grid-cols-3' },
};
const CLAMP = { s: 3, m: 5, l: 9 };

/**
 * Notes pinned on a frame (2 Dec 2026). `pins` = { comments, focusId, canComment, people, onCreate, onOpenThread } — the
 * same object Shoot Mode takes; left out → no pins. (ScriptViews' grid and Play both use it.)
 */
function framePinProps(pins, scene, img) {
  return {
    comments: pins.comments || [], sceneId: scene.id, imageIndex: Math.max(0, (scene.images || []).indexOf(img)), imageUrl: img.url,
    shotId: img.from_shot || null,   // a frame lent by a shot: its notes belong to that shot (they show in Shots too)
    canComment: pins.canComment !== false && !!pins.onCreate, people: pins.people || [], activeCommentId: pins.focusId,
    onCreate: pins.onCreate, onOpenThread: pins.onOpenThread,
  };
}

/**
 * The storyboard. onPlay() starts Play from scene 1; onOpenScene(i) plays from scene i; onOpenImage(si, ii) opens a
 * frame full screen. renderSee / renderHear replace the text (the share link's edit mode); renderActions sits by the
 * scene title (comments), renderHearActions by "Sound" (play the VO). pins → notes pinned on the frames (see above).
 */
export function StoryboardGrid({
  scenes, onPlay, onOpenScene, onOpenImage, renderSee, renderHear, renderActions, renderHearActions,
  emptyText = 'No scenes yet', className, toolbarExtra, pins = null,
}) {
  const [dropFor, setDropFor] = useState(null);   // the scene whose frame is taking a new pin
  const [size, setSizeState] = useState(() => readPref('cp_storyboard_size', 'm'));
  const setSize = (v) => { setSizeState(v); writePref('cp_storyboard_size', v); };
  const ratio = useFrameRatio(scenes);
  const tall = ratio === '9 / 16';
  const editable = !!(renderSee || renderHear);
  const total = useMemo(() => scenes.reduce((n, s) => n + sceneSeconds(s), 0), [scenes]);
  const frames = useMemo(() => scenes.reduce((n, s) => n + (s.images || []).filter((i) => i?.url).length, 0), [scenes]);

  if (!scenes.length) {
    return (
      <div className={clsx('py-20 text-center text-gray-400', className)}>
        <Film size={34} className="mx-auto mb-3 text-gray-300" />
        <p className="text-sm">{emptyText}</p>
      </div>
    );
  }

  return (
    <div className={className}>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-3 text-[13px] text-gray-500">
          <span><b className="font-semibold text-gray-900">{scenes.length}</b> scene{scenes.length === 1 ? '' : 's'}</span>
          <span className="h-1 w-1 rounded-full bg-gray-300" />
          <span className="flex items-center gap-1"><Clock size={13} className="text-gray-400" /> <b className="font-semibold text-gray-900 tabular-nums">{fmtRuntime(total)}</b></span>
          <span className="h-1 w-1 rounded-full bg-gray-300" />
          <span className="flex items-center gap-1"><Images size={13} className="text-gray-400" /> <b className="font-semibold text-gray-900">{frames}</b> frame{frames === 1 ? '' : 's'}</span>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {toolbarExtra}
          <div className="flex rounded-xl bg-gray-100 p-0.5" role="group" aria-label="Card size">
            {SIZES.map(({ id, label, icon: Icon }) => (
              <button key={id} type="button" title={label} aria-pressed={size === id} onClick={() => setSize(id)}
                className={clsx('flex h-8 w-9 items-center justify-center rounded-[10px] transition-all',
                  size === id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-400 hover:text-gray-700')}>
                <Icon size={15} />
              </button>
            ))}
          </div>
          {onPlay && (
            <button type="button" onClick={onPlay}
              className="flex h-9 items-center gap-2 rounded-xl bg-gray-900 px-4 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-black">
              <Play size={14} className="fill-current" /> Play
            </button>
          )}
        </div>
      </div>

      <div className={clsx('grid gap-4 xl:gap-5', COLS[tall ? 'tall' : 'wide'][size])}>
        {scenes.map((scene, idx) => {
          const imgs = (scene.images || []).filter((i) => i?.url);
          const img = imgs[0];
          const accent = scene.highlight_color || null;
          const hear = hasText(scene.what_we_hear);
          return (
            <article key={scene.id || idx}
              className="group/card relative flex flex-col overflow-hidden rounded-2xl bg-white shadow-[0_1px_2px_rgba(16,24,40,0.05)] ring-1 ring-black/[0.07] transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_18px_40px_-18px_rgba(16,24,40,0.35)]">
              {/* frame */}
              <div className="relative overflow-hidden bg-gradient-to-br from-gray-100 to-gray-200" style={{ aspectRatio: ratio }}>
                {img ? (
                  <button type="button" onClick={() => onOpenImage?.(idx, 0)} className="absolute inset-0 cursor-zoom-in" aria-label={`Scene ${idx + 1} full screen`}>
                    <img src={img.url} alt="" loading="lazy" draggable={false}
                      className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover/card:scale-[1.04]" />
                  </button>
                ) : (
                  <button type="button" onClick={() => onOpenScene?.(idx)} className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-gray-400">
                    <Film size={size === 's' ? 20 : 26} strokeWidth={1.5} />
                    {size !== 's' && <span className="text-[11px] font-medium">No frame yet</span>}
                  </button>
                )}
                <div className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/55 via-black/20 to-transparent" />
                <span className={clsx('pointer-events-none absolute left-3 top-2.5 font-particle-title font-extrabold leading-none text-white tabular-nums drop-shadow-[0_1px_6px_rgba(0,0,0,0.45)]',
                  size === 's' ? 'text-xl' : 'text-[28px]')}>{pad2(idx + 1)}</span>
                <span className="pointer-events-none absolute right-2.5 top-2.5 flex items-center gap-1 rounded-full bg-black/45 px-2 py-0.5 text-[11px] font-medium text-white tabular-nums backdrop-blur-md">
                  {durationLabel(scene)}
                </span>
                {imgs.length > 1 && !img?.from_shot && (
                  <span className="pointer-events-none absolute bottom-2.5 left-2.5 flex items-center gap-1 rounded-full bg-black/45 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-md">
                    <Images size={11} /> {imgs.length}
                  </span>
                )}
                {img?.from_shot && (
                  <span title={imgs.length > 1 ? `This scene's ${imgs.length} shots (Shots) — open it to step through them` : 'The shot’s frame (Shots)'}
                    className="pointer-events-none absolute bottom-2.5 left-2.5 flex items-center gap-1 rounded-full bg-black/45 px-2 py-0.5 text-[10.5px] font-medium text-white backdrop-blur-md">
                    {imgs.length > 1 ? <><Images size={11} /> {imgs.length} shots</> : <>Shot {img.from_shot_code}</>}
                  </span>
                )}
                {img && pins && (
                  <FramePins overlay size={size === 's' ? 'sm' : 'md'} togglePosition="none" {...framePinProps(pins, scene, img)}
                    dropMode={dropFor === (scene.id || idx)} onDropModeChange={(v) => setDropFor(v ? (scene.id || idx) : null)} />
                )}
                <div className="absolute bottom-2.5 right-2.5 z-20 flex items-center gap-1.5">
                  {img && pins && pins.canComment !== false && pins.onCreate && (
                    <button type="button" onClick={() => setDropFor((cur) => (cur === (scene.id || idx) ? null : (scene.id || idx)))}
                      title={dropFor === (scene.id || idx) ? 'Cancel' : 'Pin a note on this frame'} aria-pressed={dropFor === (scene.id || idx)}
                      className={clsx('flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-semibold shadow-lg backdrop-blur transition-all duration-200',
                        dropFor === (scene.id || idx) ? 'bg-indigo-600 text-white opacity-100' : 'bg-white/90 text-gray-900 opacity-100 hover:bg-white sm:opacity-0 sm:group-hover/card:opacity-100 focus:opacity-100')}>
                      {dropFor === (scene.id || idx) ? <X size={13} /> : <MapPinPlus size={13} />}{size !== 's' && (dropFor === (scene.id || idx) ? 'Cancel' : 'Note')}
                    </button>
                  )}
                  {onOpenScene && (
                    <button type="button" onClick={() => onOpenScene(idx)} title="Play from this scene"
                      className="flex h-8 items-center gap-1.5 rounded-full bg-white/90 px-3 text-[12px] font-semibold text-gray-900 opacity-0 shadow-lg backdrop-blur transition-all duration-200 hover:bg-white group-hover/card:opacity-100 focus:opacity-100">
                      <Play size={12} className="fill-current" /> {size === 's' ? '' : 'Play'}
                    </button>
                  )}
                </div>
                {accent && <span className="absolute inset-x-0 bottom-0 h-1" style={{ backgroundColor: accent }} />}
              </div>

              {/* text */}
              <div
                className={clsx('flex flex-1 flex-col', size === 's' ? 'gap-2 p-3' : 'gap-3 p-4', !editable && onOpenScene && 'cursor-pointer')}
                onClick={!editable && onOpenScene ? () => onOpenScene(idx) : undefined}
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className={clsx('font-particle-title font-bold uppercase leading-[1.1] tracking-[0.04em] text-gray-900',
                    size === 's' ? 'line-clamp-1 text-[15px]' : 'line-clamp-2 text-[18px]')}>
                    {scene.location || `Scene ${idx + 1}`}
                  </h3>
                  {renderActions && <div className="shrink-0" onClick={(e) => e.stopPropagation()}>{renderActions(scene, idx)}</div>}
                </div>
                {renderSee ? renderSee(scene, idx) : (
                  <SceneText html={scene.what_we_see} field="see" clamp={CLAMP[size]}
                    className={clsx('text-gray-700', size === 's' ? 'text-[12.5px] leading-[1.5]' : 'text-[14px] leading-[1.6]')}
                    empty={<p className="text-[13px] italic text-gray-300">No picture notes</p>} />
                )}
                {(hear || renderHear) && size !== 's' && (
                  <div className="mt-auto rounded-xl bg-indigo-50/60 px-3 py-2.5 ring-1 ring-inset ring-indigo-100/70">
                    <div className="mb-1 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-indigo-500">
                      <Volume2 size={12} /> Sound
                      {renderHearActions && <span className="ml-auto normal-case tracking-normal" onClick={(e) => e.stopPropagation()}>{renderHearActions(scene, idx)}</span>}
                    </div>
                    {renderHear ? renderHear(scene, idx) : (
                      <SceneText html={scene.what_we_hear} field="hear" clamp={size === 'l' ? 6 : 3} className="text-[13.5px] leading-[1.55] text-gray-700" />
                    )}
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

/** Full-screen frame viewer. items: [{ url, prompt, label }] (sceneImageItems). */
export function ImageLightbox({ items, index, onIndex, onClose }) {
  const it = items[index];
  const [copied, setCopied] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);
  const touchX = useRef(null);
  const n = items.length;
  const go = useCallback((d) => onIndex((i) => Math.min(Math.max(i + d, 0), n - 1)), [onIndex, n]);

  useEffect(() => {
    const h = (e) => {
      if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose(); }
      else if (e.key === 'ArrowRight') { e.stopImmediatePropagation(); go(1); }
      else if (e.key === 'ArrowLeft') { e.stopImmediatePropagation(); go(-1); }
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, [go, onClose]);
  useEffect(() => { setCopied(false); }, [index]);
  useEffect(() => { // the next frame is ready before they ask for it
    const next = items[index + 1];
    if (next) { const im = new Image(); im.src = next.url; }
  }, [index, items]);

  if (!it) return null;
  const copy = () => {
    const ok = () => { setCopied(true); setTimeout(() => setCopied(false), 1600); };
    try { navigator.clipboard.writeText(it.prompt).then(ok).catch(() => {}); } catch { /* no clipboard */ }
  };
  return (
    <div className="fixed inset-0 z-[120] flex flex-col bg-black/95 text-white animate-fade-in" onClick={onClose}
      onTouchStart={(e) => { touchX.current = e.touches[0].clientX; }}
      onTouchEnd={(e) => {
        if (touchX.current == null) return;
        const dx = e.changedTouches[0].clientX - touchX.current;
        touchX.current = null;
        if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
      }}>
      <div className="flex h-14 shrink-0 items-center gap-3 px-4 md:px-6" onClick={(e) => e.stopPropagation()}>
        <div className="min-w-0 flex-1">
          <div className="truncate font-particle-title text-[17px] font-bold uppercase tracking-[0.05em]">{it.label}</div>
        </div>
        {n > 1 && <span className="text-xs tabular-nums text-white/50">{index + 1} / {n}</span>}
        {it.prompt && (
          <button type="button" onClick={copy} className="flex h-9 items-center gap-1.5 rounded-full bg-white/10 px-3 text-xs font-medium hover:bg-white/20">
            {copied ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy prompt</>}
          </button>
        )}
        <a href={it.url} target="_blank" rel="noopener noreferrer" title="Open the original"
          className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 hover:bg-white/20"><ExternalLink size={15} /></a>
        <button type="button" onClick={onClose} title="Close (Esc)" className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 hover:bg-white/20"><X size={18} /></button>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center px-3 md:px-16">
        <img key={it.url} src={it.url} alt={it.label} draggable={false} onClick={(e) => e.stopPropagation()}
          className="max-h-full max-w-full rounded-lg object-contain shadow-2xl animate-fade-in" />
        {n > 1 && index > 0 && (
          <button type="button" onClick={(e) => { e.stopPropagation(); go(-1); }} title="Previous (←)"
            className="absolute left-2 top-1/2 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 backdrop-blur hover:bg-white/20 md:left-4">
            <ChevronLeft size={26} />
          </button>
        )}
        {n > 1 && index < n - 1 && (
          <button type="button" onClick={(e) => { e.stopPropagation(); go(1); }} title="Next (→)"
            className="absolute right-2 top-1/2 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 backdrop-blur hover:bg-white/20 md:right-4">
            <ChevronRight size={26} />
          </button>
        )}
      </div>

      <div className="flex min-h-[56px] shrink-0 items-center justify-center px-6 py-3" onClick={(e) => e.stopPropagation()}>
        {it.prompt ? (
          <button type="button" onClick={() => setShowPrompt((v) => !v)}
            className={clsx('max-w-3xl text-center text-[13px] leading-relaxed text-white/60 hover:text-white/80', !showPrompt && 'line-clamp-2')}>
            {it.prompt}
          </button>
        ) : <span className="text-xs text-white/30">Click outside the picture or press Esc to close</span>}
      </div>
    </div>
  );
}

function Label({ children, tone = 'plain' }) {
  return (
    <div className={clsx('mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em]',
      tone === 'indigo' ? 'text-indigo-300/80' : 'text-white/40')}>{children}</div>
  );
}

/**
 * Play mode. index / onIndex are the parent's state (onIndex accepts a number or an updater).
 * renderHearActions(scene) — e.g. the share link's "Play VO" button.
 */
export function ScenePresenter({ scenes, index, onIndex, onClose, title, subtitle, renderHearActions, pins = null }) {
  const n = scenes.length;
  const scene = scenes[Math.min(index, n - 1)] || {};
  const imgs = useMemo(() => (scene.images || []).filter((i) => i?.url), [scene]);
  const [imgIdx, setImgIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [full, setFull] = useState(false);
  const [lb, setLb] = useState(null);           // index into this scene's frames, or null
  const rootRef = useRef(null);
  const stripRef = useRef(null);
  const elapsed = useRef(0);
  const touchX = useRef(null);
  const secs = sceneSeconds(scene);

  const go = useCallback((d) => onIndex((i) => Math.min(Math.max(i + d, 0), n - 1)), [onIndex, n]);
  const togglePlay = useCallback(() => {
    if (!playing && index === n - 1 && progress >= 1) {   // at the end: Play starts over
      elapsed.current = 0;
      setProgress(0);
      onIndex(0);
    }
    setPlaying((p) => !p);
  }, [playing, index, n, progress, onIndex]);
  const toggleFull = useCallback(() => {
    try {
      if (document.fullscreenElement) document.exitFullscreen();
      else rootRef.current?.requestFullscreen?.();
    } catch { /* not allowed */ }
  }, []);

  // a new scene starts at its first frame and at 0
  useEffect(() => { setImgIdx(0); elapsed.current = 0; setProgress(0); }, [index]);
  // the animatic: each scene stays for its own timing, then the next one comes
  useEffect(() => {
    if (!playing) return undefined;
    let raf;
    let last = performance.now();
    const tick = (t) => {
      elapsed.current += t - last;
      last = t;
      const p = elapsed.current / (secs * 1000);
      if (p >= 1) {
        if (index < n - 1) onIndex(index + 1);
        else { setPlaying(false); setProgress(1); }
        return;
      }
      setProgress(p);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, index, secs, n, onIndex]);
  // frames of a scene with several pictures take turns while playing
  useEffect(() => {
    if (!playing || imgs.length < 2) return;
    setImgIdx(Math.min(imgs.length - 1, Math.floor(progress * imgs.length)));
  }, [playing, progress, imgs.length]);

  useEffect(() => {
    const h = (e) => {
      if (lb != null) return;                                          // the lightbox has the keys
      if (e.target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (['ArrowRight', 'ArrowDown', 'PageDown'].includes(e.key)) { e.preventDefault(); go(1); }
      else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); go(-1); }
      else if (e.key === 'Home') onIndex(0);
      else if (e.key === 'End') onIndex(n - 1);
      else if (e.key === ' ' || e.key === 'k') { e.preventDefault(); togglePlay(); }
      else if (e.key === 'f' || e.key === 'F') toggleFull();
      else if (e.key === 'Escape' && !document.fullscreenElement) onClose();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [go, onIndex, n, togglePlay, toggleFull, onClose, lb]);

  useEffect(() => {
    const h = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', h);
    return () => { document.removeEventListener('fullscreenchange', h); if (document.fullscreenElement) document.exitFullscreen?.().catch?.(() => {}); };
  }, []);
  useEffect(() => { // keep the current scene in view in the filmstrip
    stripRef.current?.querySelector(`[data-i="${index}"]`)?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }, [index]);
  useEffect(() => { // the next scene's frame is loaded before it's needed
    const next = scenes[index + 1]?.images?.[0]?.url;
    if (next) { const im = new Image(); im.src = next; }
  }, [index, scenes]);
  useEffect(() => { // the page behind doesn't scroll
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  const img = imgs[imgIdx] || imgs[0];
  // where the picture actually sits on the stage (it's letterboxed), so pins stay on the same spot of the picture
  const imgRef = useRef(null);
  const [box, setBox] = useState(null);
  const measure = useCallback(() => {
    const el = imgRef.current;
    if (!el || !el.offsetWidth) { setBox((b) => (b ? null : b)); return; }
    const next = { left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight };
    setBox((b) => (b && b.left === next.left && b.top === next.top && b.width === next.width && b.height === next.height ? b : next));
  }, []);
  const hasPins = !!pins;
  useEffect(() => {
    if (!hasPins) return undefined;
    measure();
    const el = imgRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (el.parentElement) ro.observe(el.parentElement);
    return () => ro.disconnect();
  }, [hasPins, img?.url, measure]);
  const lbItems = useMemo(() => imgs.map((im, i) => ({ url: im.url, prompt: im.prompt || '', label: `Scene ${index + 1}${scene.location ? ` · ${scene.location}` : ''}${imgs.length > 1 ? ` · frame ${i + 1}` : ''}` })), [imgs, index, scene.location]);
  const hear = hasText(scene.what_we_hear);

  return (
    <div ref={rootRef} className="fixed inset-0 z-[90] flex flex-col bg-[#0b0c11] text-white"
      style={{ backgroundImage: 'radial-gradient(1100px 520px at 28% -12%, rgba(99,102,241,0.13), transparent 62%)' }}>
      {/* top bar */}
      <header className="flex h-14 shrink-0 items-center gap-3 px-4 md:px-8">
        <div className="min-w-0 flex-1">
          <div className="truncate font-particle-title text-lg font-bold tracking-[0.02em] md:text-xl">{title || 'Storyboard'}</div>
          {subtitle && <div className="truncate text-[11px] text-white/40">{subtitle}</div>}
        </div>
        <span className="hidden text-xs tabular-nums text-white/45 sm:inline">Scene {index + 1} of {n}</span>
        <button type="button" onClick={togglePlay} title={playing ? 'Pause (Space)' : 'Play the storyboard (Space)'}
          className={clsx('flex h-9 items-center gap-2 rounded-full px-4 text-[13px] font-semibold transition-colors',
            playing ? 'bg-white/15 text-white hover:bg-white/25' : 'bg-white text-gray-900 hover:bg-white/90')}>
          {playing ? <><Pause size={14} className="fill-current" /> Pause</> : <><Play size={14} className="fill-current" /> Play</>}
        </button>
        <button type="button" onClick={toggleFull} title={full ? 'Exit full screen (F)' : 'Full screen (F)'}
          className="hidden h-9 w-9 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 sm:flex">
          {full ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
        </button>
        <button type="button" onClick={onClose} title="Close (Esc)" className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 hover:bg-white/20">
          <X size={18} />
        </button>
      </header>

      {/* progress, one segment per scene */}
      <div className="flex shrink-0 gap-1 px-4 md:px-8">
        {scenes.map((s, i) => (
          <button key={s.id || i} type="button" onClick={() => onIndex(i)} title={`Scene ${i + 1}`} className="group/seg flex-1 py-1.5">
            <span className="block h-[3px] overflow-hidden rounded-full bg-white/15 transition-colors group-hover/seg:bg-white/30">
              <span className="block h-full rounded-full bg-white"
                style={{ width: i < index ? '100%' : i === index ? `${playing || progress > 0 ? Math.round(progress * 1000) / 10 : 100}%` : '0%' }} />
            </span>
          </button>
        ))}
      </div>

      {/* stage + notes */}
      <main className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 py-4 md:px-8 lg:flex-row lg:gap-8 lg:overflow-hidden"
        onTouchStart={(e) => { touchX.current = e.touches[0].clientX; }}
        onTouchEnd={(e) => {
          if (touchX.current == null) return;
          const dx = e.changedTouches[0].clientX - touchX.current;
          touchX.current = null;
          if (Math.abs(dx) > 60) go(dx < 0 ? 1 : -1);
        }}>
        <section className="flex min-h-[42vh] min-w-0 flex-1 flex-col gap-3 lg:min-h-0">
          <div className="group/stage relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-2xl bg-black/50 ring-1 ring-white/[0.07]">
            {img ? (
              <img key={img.url} ref={imgRef} src={img.url} alt="" draggable={false} onClick={() => setLb(Math.max(0, imgs.indexOf(img)))}
                onLoad={measure} className="max-h-full max-w-full cursor-zoom-in object-contain animate-fade-in" />
            ) : (
              <div className="flex flex-col items-center gap-2 text-white/25"><Film size={40} strokeWidth={1.25} /><span className="text-sm">No frame for this scene</span></div>
            )}
            {img && pins && box && (
              <div className="pointer-events-none absolute" style={{ left: box.left, top: box.top, width: box.width, height: box.height }}>
                <FramePins overlay togglePosition="bottom-right" {...framePinProps(pins, scene, img)} canComment={!playing && pins.canComment !== false && !!pins.onCreate} />
              </div>
            )}
            {img && (
              <button type="button" onClick={() => setLb(Math.max(0, imgs.indexOf(img)))} title="Full screen"
                className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-black/50 text-white/80 opacity-0 backdrop-blur transition-opacity hover:text-white group-hover/stage:opacity-100">
                <Maximize2 size={15} />
              </button>
            )}
            {index > 0 && (
              <button type="button" onClick={() => go(-1)} title="Previous scene (←)"
                className="absolute left-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white opacity-0 backdrop-blur transition-opacity hover:bg-black/70 group-hover/stage:opacity-100">
                <ChevronLeft size={24} />
              </button>
            )}
            {index < n - 1 && (
              <button type="button" onClick={() => go(1)} title="Next scene (→)"
                className="absolute right-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white opacity-0 backdrop-blur transition-opacity hover:bg-black/70 group-hover/stage:opacity-100">
                <ChevronRight size={24} />
              </button>
            )}
          </div>
          {imgs.length > 1 && (
            <div className="flex shrink-0 justify-center gap-2">
              {imgs.map((im, i) => (
                <button key={im.id || i} type="button" onClick={() => setImgIdx(i)}
                  className={clsx('h-12 overflow-hidden rounded-lg ring-2 transition md:h-14', i === imgIdx ? 'ring-white' : 'opacity-50 ring-transparent hover:opacity-90')}
                  style={{ aspectRatio: '16 / 9' }}>
                  <img src={im.url} alt="" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </section>

        <aside className="flex shrink-0 flex-col gap-6 pb-2 lg:w-[400px] lg:overflow-y-auto lg:pr-1 xl:w-[460px]">
          <div>
            <div className="flex items-center gap-3">
              <span className="font-particle-title text-[52px] font-extrabold leading-[0.85] tabular-nums" style={scene.highlight_color ? { color: scene.highlight_color } : undefined}>{pad2(index + 1)}</span>
              <span className="flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-xs tabular-nums text-white/75"><Clock size={12} /> {durationLabel(scene)}</span>
            </div>
            {scene.location && <h2 className="mt-3 font-particle-title text-[26px] font-bold uppercase leading-[1.05] tracking-[0.04em] text-white">{scene.location}</h2>}
          </div>
          <div>
            <Label><Eye size={12} /> Picture</Label>
            <SceneText html={scene.what_we_see} field="see" className="text-[17px] leading-[1.65] text-white/85"
              empty={<p className="text-[15px] italic text-white/30">No picture notes</p>} />
          </div>
          {(hear || renderHearActions) && (
            <div className="rounded-2xl bg-white/[0.05] p-4 ring-1 ring-white/[0.08]">
              <Label tone="indigo"><Volume2 size={12} /> Sound</Label>
              <SceneText html={scene.what_we_hear} field="hear" className="text-[16px] leading-[1.6] text-indigo-50/90"
                empty={<p className="text-[14px] italic text-white/30">No sound notes</p>} />
              {renderHearActions && hear && <div className="mt-3">{renderHearActions(scene)}</div>}
            </div>
          )}
        </aside>
      </main>

      {/* filmstrip */}
      <footer className="shrink-0 border-t border-white/[0.06] px-4 py-3 md:px-8">
        <div ref={stripRef} className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]">
          {scenes.map((s, i) => {
            const t = (s.images || []).find((x) => x?.url);
            return (
              <button key={s.id || i} type="button" data-i={i} onClick={() => onIndex(i)} title={`${i + 1}${s.location ? ` · ${s.location}` : ''}`}
                className={clsx('relative h-12 shrink-0 overflow-hidden rounded-lg ring-2 transition md:h-14',
                  i === index ? 'ring-white' : 'opacity-45 ring-transparent hover:opacity-90')}
                style={{ aspectRatio: '16 / 9' }}>
                {t ? <img src={t.url} alt="" loading="lazy" className="h-full w-full object-cover" /> : <span className="block h-full w-full bg-white/[0.06]" />}
                <span className="absolute bottom-0.5 left-1.5 font-particle-title text-[13px] font-extrabold text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)]">{i + 1}</span>
              </button>
            );
          })}
        </div>
      </footer>

      {lb != null && lbItems.length > 0 && (
        <ImageLightbox items={lbItems} index={Math.min(lb, lbItems.length - 1)} onIndex={(v) => setLb((cur) => (typeof v === 'function' ? v(cur) : v))} onClose={() => setLb(null)} />
      )}
    </div>
  );
}
