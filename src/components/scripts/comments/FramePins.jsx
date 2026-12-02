import { useState, useMemo, useRef, useEffect } from 'react';
import { MapPinPlus, X, Loader2 } from 'lucide-react';
import clsx from 'clsx';
import MentionTextarea from './MentionTextarea';
import { pinNumbers } from './commentUtils';

/**
 * Comments pinned on a storyboard frame (2 Dec 2026). Wrap the frame's picture:
 *
 *   <FramePins comments={comments} sceneId={scene.id} imageIndex={0} onCreate={…} onOpenThread={…}>
 *     <img src={url} className="w-full h-auto block" />
 *   </FramePins>
 *
 * The wrapper is `relative` and takes the size of its children, so x / y (0–1 fractions) are measured on the
 * picture's box — wrap the element whose box IS the visible picture (not a letterboxed container).
 *
 * Props
 *   comments         the script's comments, flat (same array the sidebar gets); pins = top-level comments whose
 *                    `anchor` matches this frame
 *   sceneId          the frame's scene id
 *   shotId           Shoot Mode shot id — when given, matching uses the shot only
 *   imageIndex       which picture of scene.images (default 0)
 *   imageUrl         optional, kept on the anchor for reference
 *   match            optional (anchor, comment) => boolean to replace the default matching
 *   canComment       false → show pins only (read-only views). Default true
 *   people           [{ id, name }] for @mentions in the composer (signed-in CP only)
 *   showResolved     also show resolved pins (dimmed). Default false
 *   activeCommentId  highlight one pin (e.g. the thread open in the sidebar)
 *   onCreate({ text, mentions, anchor }) → Promise   post the new comment; anchor = { kind: 'frame', scene_id,
 *                    shot_id?, image_index, image_url?, x, y }. Pass the same object to the sidebar's
 *                    onSubmitComment (or POST it) — the server stores `anchor` and `mentions`
 *   onOpenThread(comment)   a pin was clicked → e.g. open the sidebar with focusCommentId={comment.id}
 *   dropMode / onDropModeChange   optional, controlled "click to drop a pin" mode. Left out → a small
 *                    "Add pin" button appears on the frame (hover on desktop, always on touch)
 *   size             'sm' | 'md' pin size (default 'md'; 'sm' for small thumbnails)
 *   overlay          true → no children needed: FramePins fills its positioned parent (absolute inset-0). Use it inside a
 *                    box that already is the picture, e.g. Shoot Mode's aspect-ratio panel:
 *                    <div className="relative" style={{ aspectRatio }}><img className="absolute inset-0 …" /><FramePins overlay … /></div>
 *   togglePosition   where the "Add note" button sits: 'top-right' (default) | 'top-left' | 'bottom-right' | 'bottom-left' | 'none'
 */
export default function FramePins({
  comments = [], sceneId = null, shotId = null, imageIndex = 0, imageUrl = null, match = null,
  canComment = true, people = [], showResolved = false, activeCommentId = null,
  onCreate, onOpenThread, dropMode, onDropModeChange, size = 'md', overlay = false, togglePosition = 'top-right', className, children,
}) {
  const [innerDrop, setInnerDrop] = useState(false);
  const dropping = dropMode !== undefined ? !!dropMode : innerDrop;
  const setDropping = (v) => { if (dropMode === undefined) setInnerDrop(v); onDropModeChange?.(v); };
  const [draftAt, setDraftAt] = useState(null);   // { x, y }
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const boxRef = useRef(null);

  const matches = useMemo(() => {
    if (match) return (a, c) => match(a, c);
    return (a) => {
      if (a?.kind !== 'frame') return false;
      if (shotId != null) return String(a.shot_id ?? '') === String(shotId);
      return !a.shot_id && String(a.scene_id ?? '') === String(sceneId ?? '') && (a.image_index ?? 0) === (imageIndex ?? 0);
    };
  }, [match, shotId, sceneId, imageIndex]);

  const numbers = useMemo(() => pinNumbers(comments), [comments]);
  const pins = useMemo(() => (comments || [])
    .filter(c => !c.parent_comment_id && !c.deleted_at && c.anchor && matches(c.anchor, c) && (showResolved || c.status === 'open' || !c.status))
    .map(c => ({ c, n: numbers.get(c.id) || 0, replies: (comments || []).filter(r => r.parent_comment_id === c.id).length })),
  [comments, matches, numbers, showResolved]);

  const active = dropping || !!draftAt;
  useEffect(() => {
    if (!active) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') { setDraftAt(null); setDropping(false); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

  function place(e) {
    if (!dropping || !boxRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    const r = boxRef.current.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    setDraftAt({ x, y });
    setError('');
  }

  async function submit(t, mentions) {
    const body = String(t ?? text).trim();
    if (!body || !draftAt || !onCreate) return;
    setBusy(true);
    setError('');
    const anchor = {
      kind: 'frame', x: Math.round(draftAt.x * 10000) / 10000, y: Math.round(draftAt.y * 10000) / 10000,
      ...(sceneId != null ? { scene_id: String(sceneId) } : {}),
      ...(shotId != null ? { shot_id: String(shotId) } : {}),
      image_index: imageIndex ?? 0,
      ...(imageUrl ? { image_url: imageUrl } : {}),
    };
    try {
      await onCreate({ text: body, mentions: mentions || [], anchor });
      setText('');
      setDraftAt(null);
      setDropping(false);
    } catch (e) {
      setError(e?.message || 'Could not save the pin');
    }
    setBusy(false);
  }

  const dot = size === 'sm' ? 'w-5 h-5 text-[10px]' : 'w-6 h-6 text-[11px]';
  const flipX = draftAt && draftAt.x > 0.55;
  const flipY = draftAt && draftAt.y > 0.6;

  return (
    <div ref={boxRef} className={clsx(overlay ? 'absolute inset-0 pointer-events-none [&>*]:pointer-events-auto' : 'relative', 'group/frame', className)}>
      {children}

      {/* click layer (only while dropping) */}
      {dropping && (
        <div
          onClick={place}
          className="absolute inset-0 z-10 cursor-crosshair bg-indigo-600/5 ring-2 ring-inset ring-indigo-500/40 rounded-[inherit]"
          title="Click where the note belongs"
        >
          {!draftAt && (
            <span className="absolute top-2 left-1/2 -translate-x-1/2 rounded-full bg-gray-900/80 text-white text-[11px] font-medium px-2.5 py-1 shadow pointer-events-none whitespace-nowrap">
              Click to place a note · Esc to cancel
            </span>
          )}
        </div>
      )}

      {/* pins */}
      {pins.map(({ c, n, replies }) => {
        const resolved = c.status && c.status !== 'open';
        const isActive = activeCommentId && String(activeCommentId) === String(c.id);
        return (
          <button
            key={c.id}
            type="button"
            onClick={e => { e.stopPropagation(); onOpenThread?.(c); }}
            style={{ left: `${(c.anchor.x ?? 0) * 100}%`, top: `${(c.anchor.y ?? 0) * 100}%` }}
            aria-label={`Note ${n} by ${c.author_name || 'someone'}: ${c.text || ''}`}
            className={clsx(
              'group/pin absolute z-20 -translate-x-1/2 -translate-y-1/2 rounded-full flex items-center justify-center font-semibold text-white min-h-0',   // min-h-0: phones' 40px button rule made pins ovals
              'ring-2 ring-white shadow-md transition-transform duration-150 hover:scale-110 focus:outline-none focus-visible:ring-indigo-300',
              dot,
              resolved ? 'bg-gray-400' : 'bg-indigo-600',
              isActive && 'scale-125 ring-indigo-200',
            )}
          >
            {n}
            <span className={clsx(
              'pointer-events-none absolute left-1/2 -translate-x-1/2 top-full mt-1.5 w-max max-w-[14rem] rounded-xl bg-gray-900/90 text-white text-left px-2.5 py-1.5 shadow-lg',
              'opacity-0 group-hover/pin:opacity-100 transition-opacity text-[11px] leading-snug font-normal',
            )}>
              <span className="font-semibold">{c.author_name || 'Anonymous'}</span>
              {c.text && <span className="block line-clamp-2 opacity-90">{c.text}</span>}
              {replies > 0 && <span className="block opacity-70">{replies} repl{replies === 1 ? 'y' : 'ies'}</span>}
            </span>
          </button>
        );
      })}

      {/* the new pin + its composer */}
      {draftAt && (
        <>
          <span
            style={{ left: `${draftAt.x * 100}%`, top: `${draftAt.y * 100}%` }}
            className={clsx('absolute z-20 -translate-x-1/2 -translate-y-1/2 rounded-full bg-indigo-600 ring-2 ring-white shadow-md animate-pulse', dot)}
          />
          <div
            onClick={e => e.stopPropagation()}
            style={{ left: `${draftAt.x * 100}%`, top: `${draftAt.y * 100}%` }}
            className={clsx(
              'absolute z-30 w-60 max-w-[80vw] bg-white border border-gray-200/70 rounded-2xl shadow-xl p-2.5 animate-fade-in',
              flipX ? '-translate-x-full -ml-3' : 'ml-3',
              flipY ? '-translate-y-full' : '',
            )}
          >
            <MentionTextarea value={text} onChange={setText} onSubmit={submit} onCancel={() => setDraftAt(null)} people={people}
              rows={2} autoFocus placeholder="Note on this frame…" disabled={busy} placement={flipY ? 'top' : 'bottom'} />
            {error && <p className="mt-1 text-[11px] text-red-600">{error}</p>}
            <div className="flex items-center justify-end gap-1.5 mt-1.5">
              <span className="mr-auto text-[10px] text-gray-400">⌘↵</span>
              <button type="button" onClick={() => setDraftAt(null)} className="text-xs text-gray-500 px-2 py-1 rounded-lg hover:bg-gray-100">Cancel</button>
              <button type="button" onClick={() => submit()} disabled={busy || !text.trim()}
                className="text-xs font-semibold bg-indigo-600 text-white px-3 py-1 rounded-lg hover:bg-indigo-700 disabled:opacity-40">
                {busy ? <Loader2 size={12} className="animate-spin" /> : 'Pin'}
              </button>
            </div>
          </div>
        </>
      )}

      {/* add-pin toggle (uncontrolled mode) */}
      {canComment && onCreate && dropMode === undefined && togglePosition !== 'none' && (
        <button
          type="button"
          onClick={e => { e.stopPropagation(); setDraftAt(null); setDropping(!dropping); }}
          className={clsx(
            'absolute z-20 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium shadow-sm transition-opacity',
            { 'top-right': 'top-2 right-2', 'top-left': 'top-2 left-2', 'bottom-right': 'bottom-2 right-2', 'bottom-left': 'bottom-2 left-2' }[togglePosition] || 'top-2 right-2',
            dropping ? 'bg-indigo-600 text-white opacity-100' : 'bg-white/90 text-gray-700 hover:bg-white opacity-100 sm:opacity-0 sm:group-hover/frame:opacity-100 focus:opacity-100',
          )}
          aria-pressed={dropping}
        >
          {dropping ? <><X size={12} /> Cancel</> : <><MapPinPlus size={12} /> Add note</>}
        </button>
      )}
    </div>
  );
}
