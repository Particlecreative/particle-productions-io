// The editable preview before a script is created: name, production, and every scene — edit, merge with the next,
// split, move text between "what we see" and "what we hear", reorder (drag or arrows), delete.
import { useRef } from 'react';
import clsx from 'clsx';
import { DndContext, PointerSensor, KeyboardSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy, sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, ChevronUp, ChevronDown, Combine, Scissors, Trash2, ArrowRightLeft, Plus, Paperclip, Sparkles, Info, X, Loader2, Wand2 } from 'lucide-react';
import ProductionPicker from '../../ui/ProductionPicker';
import { mergeWithNext, splitScene, moveText, moveScene, removeScene, totalSeconds } from './logic';

const rowsFor = (t) => Math.min(9, Math.max(2, String(t || '').split('\n').length + 1));

function IconBtn({ title, onClick, disabled, children, danger }) {
  return (
    <button type="button" title={title} aria-label={title} onClick={onClick} disabled={disabled}
      className={clsx('w-7 h-7 rounded-lg flex items-center justify-center text-gray-400 transition-colors disabled:opacity-30 disabled:pointer-events-none',
        danger ? 'hover:bg-red-50 hover:text-red-600' : 'hover:bg-gray-100 hover:text-gray-700')}>
      {children}
    </button>
  );
}

function SceneCard({ scene, index, count, update, act, caretRef }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: scene.id });
  const remember = (field) => (e) => { caretRef.current[scene.id] = { field, start: e.target.selectionStart, end: e.target.selectionEnd }; };
  const sel = (field) => { const c = caretRef.current[scene.id]; return c && c.field === field ? c : null; };
  const field = (key, label, tone) => (
    <div className="min-w-0">
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className={clsx('text-[11px] font-semibold uppercase tracking-wide', tone)}>{label}</span>
        <button type="button" onClick={() => act((d) => moveText(d, index, key, sel(key)))} disabled={!scene[key].trim()}
          title={key === 'see' ? 'Move the selected text (or all of it) to what we hear' : 'Move the selected text (or all of it) to what we see'}
          className="inline-flex min-h-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-gray-400 hover:bg-gray-100 hover:text-indigo-600 disabled:opacity-30">
          <ArrowRightLeft size={12} /> {key === 'see' ? 'To hear' : 'To see'}
        </button>
      </div>
      <textarea value={scene[key]} rows={rowsFor(scene[key])}
        onChange={(e) => { update({ [key]: e.target.value }); remember(key)(e); }}
        onSelect={remember(key)} onClick={remember(key)} onKeyUp={remember(key)}
        placeholder={key === 'see' ? 'Action, camera, supers…' : 'VO, dialogue, SFX, music…'}
        className="w-full resize-y rounded-xl focus-visible:rounded-xl focus-visible:outline-none border border-gray-200 bg-gray-50 px-3 py-2 text-sm leading-relaxed text-gray-800 outline-none focus:bg-white focus:border-indigo-400" />
    </div>
  );

  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition, zIndex: isDragging ? 30 : undefined }}
      className={clsx('rounded-2xl border bg-white p-3 sm:p-4 shadow-sm', isDragging ? 'border-indigo-300 shadow-md' : 'border-gray-200')}>
      <div className="flex items-center gap-1.5">
        <button type="button" {...attributes} {...listeners} aria-label={`Drag scene ${index + 1}`}
          className="w-7 h-7 -ml-1 rounded-lg flex items-center justify-center text-gray-300 hover:text-gray-600 hover:bg-gray-100 cursor-grab active:cursor-grabbing touch-none">
          <GripVertical size={15} />
        </button>
        <span className="shrink-0 rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-600">{index + 1}</span>
        <input value={scene.location} onChange={(e) => update({ location: e.target.value })} placeholder="Location — e.g. INT. BATHROOM - DAY"
          className="min-w-0 flex-1 bg-transparent focus-visible:outline-none px-1 py-1 text-sm font-semibold text-gray-900 placeholder-gray-400 outline-none border-b border-transparent focus:border-indigo-300" />
        <input value={scene.duration} onChange={(e) => update({ duration: e.target.value })} placeholder="0s" aria-label="Duration"
          className="w-12 shrink-0 rounded-lg focus-visible:rounded-lg focus-visible:outline-none bg-gray-50 px-1.5 py-1 text-center text-xs text-gray-600 outline-none focus:bg-white focus:ring-2 focus:ring-indigo-100" />
      </div>

      <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
        {field('see', 'What we see', 'text-gray-500')}
        {field('hear', 'What we hear', 'text-indigo-600')}
      </div>

      {(scene.images || []).length > 0 && (
        <div className="mt-2.5 flex gap-2 overflow-x-auto no-scrollbar">
          {scene.images.map((img) => (
            <div key={img.id} className="relative shrink-0">
              <img src={img.url} alt={img.name || ''} loading="lazy" className="h-16 w-24 rounded-lg border border-gray-200 object-cover bg-gray-100" />
              <button type="button" onClick={() => update({ images: scene.images.filter((x) => x.id !== img.id) })} aria-label="Remove picture"
                className="absolute -top-1.5 -right-1.5 w-5 h-5 min-h-0 rounded-full bg-white border border-gray-200 shadow-sm flex items-center justify-center text-gray-500 hover:text-red-600">
                <X size={11} />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="mt-2 flex items-center gap-0.5 border-t border-gray-100 pt-2">
        <IconBtn title="Move up" onClick={() => act((d) => moveScene(d, index, index - 1))} disabled={index === 0}><ChevronUp size={15} /></IconBtn>
        <IconBtn title="Move down" onClick={() => act((d) => moveScene(d, index, index + 1))} disabled={index === count - 1}><ChevronDown size={15} /></IconBtn>
        <span className="mx-1 h-4 w-px bg-gray-200" />
        <IconBtn title="Merge with the next scene" onClick={() => act((d) => mergeWithNext(d, index))} disabled={index === count - 1}><Combine size={15} /></IconBtn>
        <IconBtn title="Split here (at the cursor, or in the middle)" onClick={() => act((d) => splitScene(d, index, caretRef.current[scene.id] || null))}><Scissors size={15} /></IconBtn>
        <div className="ml-auto"><IconBtn title="Delete scene" danger onClick={() => act((d) => removeScene(d, index))} disabled={count === 1}><Trash2 size={15} /></IconBtn></div>
      </div>
    </div>
  );
}

export default function ScenePreview({ title, setTitle, titleHint, productions, productionId, setProductionId, productionHint, draft, setDraft, sourceFile, notes }) {
  const caretRef = useRef({});
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const act = (fn) => setDraft((d) => fn(d));
  const total = totalSeconds(draft);
  const onDragEnd = ({ active, over }) => {
    if (!over || active.id === over.id) return;
    act((d) => moveScene(d, d.findIndex((s) => s.id === active.id), d.findIndex((s) => s.id === over.id)));
  };
  const addScene = () => act((d) => [...d, { id: globalThis.crypto?.randomUUID?.() || `s-${Date.now()}`, location: '', see: '', hear: '', duration: '', images: [] }]);
  const pictures = draft.reduce((n, s) => n + (s.images || []).length, 0);

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm space-y-3">
        <div>
          <label className="text-[11px] font-semibold uppercase tracking-wide text-gray-400" htmlFor="cp-new-script-title">Script name</label>
          <input id="cp-new-script-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Untitled script"
            className="mt-0.5 w-full bg-transparent focus-visible:outline-none text-xl font-semibold text-gray-900 placeholder-gray-300 outline-none border-b border-transparent focus:border-indigo-300 pb-1" />
          {titleHint && <p className="mt-0.5 flex items-center gap-1 text-xs text-gray-400"><Wand2 size={12} /> {titleHint}</p>}
        </div>
        <div>
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400">Production</p>
          <ProductionPicker productions={productions} value={productionId} onChange={setProductionId} placeholder="No production" mode="dropdown" />
          {productionHint && <p className="mt-1 flex items-center gap-1 text-xs text-gray-400"><Sparkles size={12} /> {productionHint}</p>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-600">{draft.length} scene{draft.length === 1 ? '' : 's'}</span>
          {total != null && <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-600">{total}s</span>}
          {pictures > 0 && <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-600">{pictures} frame{pictures === 1 ? '' : 's'} from the file</span>}
          {sourceFile?.url && (
            <a href={sourceFile.url} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-1 rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-600 hover:text-indigo-600">
              <Paperclip size={12} /> <span className="truncate">Original: {sourceFile.name}</span>
            </a>
          )}
        </div>
        {(notes || []).map((n) => <p key={n} className="flex gap-1.5 text-xs text-gray-500"><Info size={13} className="mt-px shrink-0 text-gray-400" /> {n}</p>)}
      </div>

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={draft.map((s) => s.id)} strategy={verticalListSortingStrategy}>
          <div className="space-y-3">
            {draft.map((s, i) => (
              <SceneCard key={s.id} scene={s} index={i} count={draft.length} caretRef={caretRef} act={act}
                update={(patch) => setDraft((d) => d.map((x) => (x.id === s.id ? { ...x, ...patch } : x)))} />
            ))}
          </div>
        </SortableContext>
      </DndContext>

      <button type="button" onClick={addScene}
        className="w-full inline-flex items-center justify-center gap-1.5 rounded-2xl border border-dashed border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-500 hover:border-indigo-300 hover:text-indigo-600">
        <Plus size={15} /> Add a scene
      </button>
    </div>
  );
}

/** The "Create script" bar — the modal keeps it below the scrolling scenes, always in reach. frames / setFrames: how the
 *  storyboard Shoot Mode draws on its own is drawn ('sketch'), 'photo'-real, or not yet ('none') (2 Dec 2026). */
export function CreateBar({ error, creating, disabled, onCreate, frames, setFrames }) {
  return (
    <div className="border-t border-gray-200 bg-white px-4 sm:px-6 py-3">
      {error && <p className="mb-2 rounded-xl bg-red-50 px-3.5 py-2 text-sm text-red-600">{error}</p>}
      {setFrames && (
        <div className="mb-2.5 flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-gray-600">Storyboard frames:</span>
          <div className="flex items-center gap-0.5 rounded-xl bg-gray-100 p-0.5" role="radiogroup" aria-label="Storyboard frames">
            {[['sketch', 'Drawn'], ['photo', 'Photo-real'], ['none', 'Not now']].map(([k, l]) => (
              <button key={k} type="button" role="radio" aria-checked={frames === k} onClick={() => setFrames(k)} disabled={creating}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${frames === k ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800'}`}>{l}</button>
            ))}
          </div>
          <span className="hidden text-[11px] text-gray-400 sm:inline">{frames === 'none' ? 'Draw them later from Storyboard → Shots.' : 'Drawn by itself after you create.'}</span>
        </div>
      )}
      <button type="button" onClick={onCreate} disabled={creating || disabled}
        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50">
        {creating ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />} {creating ? 'Creating…' : 'Create script'}
      </button>
    </div>
  );
}
