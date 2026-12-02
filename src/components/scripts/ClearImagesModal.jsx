// "Delete all images" (Tomer, 2 Dec 2026: "in the script panel an option to delete all images"). Since the storyboard
// fills the Script view, a scene's Visuals can be its own pictures or its shots' drawn frames — pick which go.
import { useEffect, useState } from 'react';
import { Trash2, X, Loader2, Image as ImageIcon, Clapperboard } from 'lucide-react';

/**
 * Props: open · onClose · ownCount (pictures added in the scenes) · frameCount (drawn storyboard frames) ·
 * onConfirm({ own, frames }) → Promise (the modal closes when it resolves)
 */
export default function ClearImagesModal({ open, onClose, ownCount = 0, frameCount = 0, onConfirm }) {
  const [own, setOwn] = useState(true);
  const [frames, setFrames] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setOwn(ownCount > 0); setFrames(frameCount > 0); setBusy(false); } }, [open, ownCount, frameCount]);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);
  if (!open) return null;

  const total = (own ? ownCount : 0) + (frames ? frameCount : 0);
  const go = async () => {
    if (!total || busy) return;
    setBusy(true);
    try { await onConfirm({ own: own && ownCount > 0, frames: frames && frameCount > 0 }); onClose(); } catch { setBusy(false); }
  };
  const Row = ({ on, set, count, icon: Icon, title, sub }) => (
    <label className={`flex items-start gap-3 rounded-xl border px-3.5 py-3 transition-colors ${count ? 'cursor-pointer' : 'opacity-50'} ${on && count ? 'border-red-300 bg-red-50/60' : 'border-gray-200 hover:bg-gray-50'}`}>
      <input type="checkbox" checked={on && count > 0} disabled={!count || busy} onChange={(e) => set(e.target.checked)} className="mt-0.5 h-4 w-4 accent-red-500" />
      <Icon size={16} className="mt-0.5 flex-none text-gray-400" />
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-gray-800">{title} <span className="font-normal tabular-nums text-gray-400">· {count}</span></span>
        <span className="block text-xs leading-snug text-gray-500">{sub}</span>
      </span>
    </label>
  );

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="clear-images-title" className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
        <div className="mb-1 flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-red-50 text-red-500"><Trash2 size={16} /></span>
          <h3 id="clear-images-title" className="flex-1 text-base font-bold text-gray-900">Delete all images</h3>
          <button type="button" onClick={onClose} disabled={busy} className="flex h-8 min-h-0 w-8 items-center justify-center rounded-full text-gray-400 hover:bg-gray-100" aria-label="Close"><X size={16} /></button>
        </div>
        <p className="mb-4 text-xs text-gray-500">Choose what to delete from every scene. The text stays.</p>
        <div className="flex flex-col gap-2">
          <Row on={own} set={setOwn} count={ownCount} icon={ImageIcon} title="Pictures in the scenes"
            sub="Uploaded, generated or imported. The script before this is kept in Versions." />
          <Row on={frames} set={setFrames} count={frameCount} icon={Clapperboard} title="Storyboard frames"
            sub="The drawn shot frames (Storyboard → Shots). The shots stay; drawing them again uses Higgsfield credits. Can’t be undone." />
        </div>
        <div className="mt-5 flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className="rounded-xl px-3.5 py-2 text-sm font-semibold text-gray-600 hover:bg-gray-100">Cancel</button>
          <button type="button" onClick={go} disabled={!total || busy}
            className="flex items-center gap-1.5 rounded-xl bg-red-500 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-red-600 disabled:opacity-40">
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
            {busy ? 'Deleting…' : total ? `Delete ${total} image${total === 1 ? '' : 's'}` : 'Nothing chosen'}
          </button>
        </div>
      </div>
    </div>
  );
}
