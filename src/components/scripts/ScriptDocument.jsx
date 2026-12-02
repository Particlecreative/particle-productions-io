// The script as a document (Tomer, 2 Dec 2026: "build the rest" — writers want to just write, top to bottom, not fill a
// table). Same scenes and the same rich-text cells as the table (so B / I / AI on a selection, ⌘↵ new scene and
// ⌘⇧↑ / ⌘⇧↓ move all work), laid out like a page: scene heading, the picture, the sound under it, a small frame.
import { useState } from 'react';
import clsx from 'clsx';
import { Plus, Trash2, MessageSquare, Volume2, Play, Pause, Film } from 'lucide-react';

const pad2 = (n) => String(n).padStart(2, '0');

/**
 * Props
 *   scenes, readOnly
 *   Cell                 the editor's rich-text cell ({ value, onChange, placeholder, readOnly, className })
 *   onUpdate(sceneId, field, value)   onAddAfter(sceneId)   onAddScene()   onDelete(sceneId)
 *   onComment({ scene_id, cell, selected_text? })   commentCount(sceneId)
 *   onOpenImage(img)     onPlayTTS(sceneId)   playingSceneId
 */
export default function ScriptDocument({
  scenes, readOnly, Cell, onUpdate, onAddAfter, onAddScene, onDelete, onComment, commentCount, onOpenImage, onPlayTTS, playingSceneId,
}) {
  const [sel, setSel] = useState(null);   // { scene_id, cell, selected_text, top, left } — "Comment" on selected words

  const pick = (sceneId, cell) => (e) => {
    if (readOnly && !onComment) return;
    const s = window.getSelection();
    const text = s?.toString().trim();
    if (!text || !s.rangeCount) { setSel(null); return; }
    const r = s.getRangeAt(0).getBoundingClientRect();
    const box = e.currentTarget.closest('[data-doc]')?.getBoundingClientRect();
    if (!box) return;
    setSel({ scene_id: sceneId, cell, selected_text: text, top: r.bottom - box.top + 6, left: Math.min(box.width - 110, Math.max(0, r.right - box.left - 40)) });
  };

  return (
    <div className="mx-auto max-w-[860px] px-3 py-6 md:py-10">
      <div data-doc className="relative rounded-2xl bg-white px-5 py-6 shadow-[0_1px_2px_rgba(16,24,40,0.05)] ring-1 ring-black/[0.06] md:px-14 md:py-12">
        {!scenes.length && (
          <div className="py-16 text-center text-gray-400">
            <Film size={30} className="mx-auto mb-3 text-gray-200" />
            <p className="text-sm">No scenes yet — start writing below.</p>
          </div>
        )}

        {scenes.map((scene, i) => {
          const img = (scene.images || []).find((x) => x?.url);
          const n = commentCount?.(scene.id) || 0;
          return (
            <section key={scene.id} data-scene-id={scene.id}
              className="group/doc relative border-b border-gray-100 py-6 transition-colors last:border-0 md:py-7">
              {scene.highlight_color && <span className="absolute -left-5 top-6 bottom-6 w-1 rounded-full md:-left-8" style={{ backgroundColor: scene.highlight_color }} />}

              {/* heading: number · location · timing · actions */}
              <div className="flex items-start gap-3">
                <span className="mt-[3px] w-7 shrink-0 font-particle-title text-[13px] font-bold tabular-nums text-gray-300">{pad2(i + 1)}</span>
                <div className="min-w-0 flex-1" onMouseUp={pick(scene.id, 'location')}>
                  <Cell value={scene.location} onChange={(v) => onUpdate(scene.id, 'location', v)} readOnly={readOnly}
                    placeholder="INT. LOCATION – DAY"
                    className="font-particle-title text-[15px] font-bold uppercase leading-snug tracking-[0.06em] text-gray-900" />
                </div>
                <input value={scene.duration || ''} readOnly={readOnly} onChange={(e) => onUpdate(scene.id, 'duration', e.target.value)}
                  placeholder="5s" aria-label={`Scene ${i + 1} timing`}
                  className="mt-[1px] w-14 shrink-0 bg-transparent text-right text-xs tabular-nums text-gray-400 outline-none placeholder:text-gray-200 focus:text-gray-700" />
                <div className="flex shrink-0 items-center gap-0.5">
                  {(n > 0 || onComment) && (
                    <button type="button" onClick={() => onComment?.({ scene_id: scene.id, cell: 'scene' })} title={n ? `${n} comment${n === 1 ? '' : 's'}` : 'Comment on this scene'}
                      className={clsx('flex h-7 min-h-0 items-center gap-1 rounded-full px-2 text-[11px] font-semibold transition-opacity',
                        n ? 'bg-amber-50 text-amber-700 ring-1 ring-amber-200' : 'text-gray-400 opacity-0 hover:bg-gray-100 hover:text-gray-700 group-hover/doc:opacity-100 focus:opacity-100')}>
                      <MessageSquare size={12} />{n > 0 && n}
                    </button>
                  )}
                  {!readOnly && (
                    <>
                      <button type="button" onClick={() => onAddAfter(scene.id)} title="New scene below (⌘↵)"
                        className="flex h-7 min-h-0 w-7 items-center justify-center rounded-full text-gray-400 opacity-0 transition-opacity hover:bg-gray-100 hover:text-indigo-600 group-hover/doc:opacity-100 focus:opacity-100">
                        <Plus size={14} />
                      </button>
                      <button type="button" onClick={() => onDelete(scene.id)} title="Delete this scene"
                        className="flex h-7 min-h-0 w-7 items-center justify-center rounded-full text-gray-400 opacity-0 transition-opacity hover:bg-red-50 hover:text-red-500 group-hover/doc:opacity-100 focus:opacity-100">
                        <Trash2 size={13} />
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* body: picture, sound, frame */}
              <div className="mt-3 flex flex-col gap-4 pl-10 sm:flex-row sm:gap-6">
                <div className="min-w-0 flex-1">
                  <div onMouseUp={pick(scene.id, 'what_we_see')}>
                    <Cell value={scene.what_we_see} onChange={(v) => onUpdate(scene.id, 'what_we_see', v)} readOnly={readOnly}
                      placeholder="What we see — action, camera, supers…"
                      className="min-h-[26px] text-[15.5px] leading-[1.75] text-gray-800" />
                  </div>
                  <div className="mt-4 border-l-2 border-indigo-200 pl-4">
                    <div className="mb-1 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-indigo-400">
                      <Volume2 size={11} /> Sound
                      {onPlayTTS && String(scene.what_we_hear || '').replace(/<[^>]*>/g, '').trim() && (
                        <button type="button" onClick={() => onPlayTTS(scene.id)} title="Play this scene's VO"
                          className={clsx('ml-1 flex h-5 min-h-0 items-center gap-1 rounded-full px-1.5 text-[10px] normal-case tracking-normal transition-colors',
                            playingSceneId === scene.id ? 'bg-indigo-500 text-white' : 'text-indigo-500 hover:bg-indigo-50')}>
                          {playingSceneId === scene.id ? <><Pause size={9} className="fill-current" /> Stop</> : <><Play size={9} className="fill-current" /> VO</>}
                        </button>
                      )}
                    </div>
                    <div onMouseUp={pick(scene.id, 'what_we_hear')}>
                      <Cell value={scene.what_we_hear} onChange={(v) => onUpdate(scene.id, 'what_we_hear', v)} readOnly={readOnly}
                        placeholder="What we hear — VO, dialogue, music, SFX…"
                        className="min-h-[24px] text-[15px] leading-[1.7] text-gray-700" />
                    </div>
                  </div>
                </div>
                {img && (
                  <button type="button" onClick={() => onOpenImage?.(img)} title="Open the frame"
                    className="w-full shrink-0 self-start overflow-hidden rounded-xl ring-1 ring-black/[0.06] transition-shadow hover:shadow-md sm:w-40">
                    <img src={img.url} alt="" loading="lazy" draggable={false} className="aspect-video w-full object-cover" />
                  </button>
                )}
              </div>
            </section>
          );
        })}

        {!readOnly && (
          <button type="button" onClick={onAddScene}
            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-gray-200 py-3 text-sm text-gray-400 transition-colors hover:border-indigo-300 hover:bg-indigo-50/40 hover:text-indigo-600">
            <Plus size={14} /> Add scene
          </button>
        )}

        {sel && onComment && (
          <button type="button" style={{ top: sel.top, left: sel.left }}
            onMouseDown={(e) => { e.preventDefault(); onComment({ scene_id: sel.scene_id, cell: sel.cell, selected_text: sel.selected_text }); setSel(null); }}
            className="absolute z-20 flex min-h-0 items-center gap-1 rounded-full bg-yellow-400 px-2.5 py-1 text-xs font-semibold text-white shadow">
            <MessageSquare size={11} /> Comment
          </button>
        )}
      </div>
    </div>
  );
}
