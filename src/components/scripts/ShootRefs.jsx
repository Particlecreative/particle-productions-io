// The storyboard's references (Tomer, 2 Dec 2026: "keep … the option of adding product images / references / people").
// Saved on the script, so everyone who draws frames uses the same ones:
//   Product — photos of the product (none → the catalog's photos of the product Claude found in the script)
//   People  — the cast's faces; name each photo after the cast member (blank → whoever is in frame)
//   Look    — mood, lighting and colour to match (never copied as content)
import { useRef, useState } from 'react';
import clsx from 'clsx';
import { Plus, X, Loader2, Package, Users, Palette } from 'lucide-react';
import { scriptsCall } from '../../lib/scriptEngines';
import { toast } from '../../lib/toast';

const KINDS = [
  { key: 'product', label: 'Product', icon: Package, max: 3, hint: 'Packshots of the product — drawn exactly like this.' },
  { key: 'people', label: 'People', icon: Users, max: 6, hint: 'The cast’s faces. Name each one after the character.' },
  { key: 'look', label: 'Look', icon: Palette, max: 3, hint: 'Mood, light and colour to match.' },
];

/** A picture file → { base64, mimeType }, scaled down to 1600px JPEG (small enough to keep, sharp enough to draw from). */
function shrink(file, max = 1600) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => {
      const k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);   // transparent packshots on white, not black
      g.drawImage(im, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve({ base64: c.toDataURL('image/jpeg', 0.88).split(',')[1], mimeType: 'image/jpeg' });
    };
    im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file isn’t a picture')); };
    im.src = url;
  });
}

/**
 * Props: scriptId · refs { product, people, look } · onChange(refs) · readOnly · castNames (from the breakdown, for the
 * people names) · product (the product Claude found — shown when no product photos are added) · compact (one row each)
 */
export default function ShootRefs({ scriptId, refs, onChange, readOnly = false, castNames = [], product = '', compact = false }) {
  const [busy, setBusy] = useState(null);       // kind being uploaded
  const [drag, setDrag] = useState(null);
  const inputs = useRef({});
  const r = refs || { product: [], people: [], look: [] };

  async function add(kind, files) {
    const k = KINDS.find(x => x.key === kind);
    const room = k.max - (r[kind]?.length || 0);
    const list = [...(files || [])].filter(f => f.type.startsWith('image/')).slice(0, Math.max(0, room));
    if (!list.length) { if (room <= 0) toast.info(`Up to ${k.max} — remove one first`); return; }
    setBusy(kind);
    let latest = null;
    for (const f of list) {
      try {
        const pic = await shrink(f);
        // a new people photo takes the first cast member who has no photo yet (rename it under the picture)
        const used = new Set(((latest || r).people || []).map(p => p.name));
        const name = kind === 'people' ? (castNames.find(n => !used.has(n)) || '') : '';
        latest = await scriptsCall(`/${scriptId}/shoot/refs`, { method: 'POST', body: { kind, ...pic, name } });
      } catch (e) { toast.error(e.message); break; }
    }
    if (latest) onChange?.(latest);
    setBusy(null);
  }
  async function remove(ref) {
    try { onChange?.(await scriptsCall(`/${scriptId}/shoot/refs/${ref.id}`, { method: 'DELETE' })); } catch (e) { toast.error(e.message); }
  }
  async function rename(ref, name) {
    if ((ref.name || '') === name) return;
    try { onChange?.(await scriptsCall(`/${scriptId}/shoot/refs/${ref.id}`, { method: 'PATCH', body: { name } })); } catch (e) { toast.error(e.message); }
  }

  return (
    <div className={clsx('grid gap-3', compact ? 'sm:grid-cols-3' : 'grid-cols-1')}>
      {KINDS.map(({ key, label, icon: Icon, max, hint }) => {
        const list = r[key] || [];
        return (
          <div key={key}
            onDragOver={readOnly ? undefined : (e) => { e.preventDefault(); setDrag(key); }}
            onDragLeave={() => setDrag(null)}
            onDrop={readOnly ? undefined : (e) => { e.preventDefault(); setDrag(null); add(key, e.dataTransfer.files); }}
            className={clsx('rounded-2xl border bg-white p-3 transition-colors', drag === key ? 'border-indigo-400 bg-indigo-50/50' : 'border-gray-200/80')}>
            <div className="mb-2 flex items-center gap-1.5">
              <Icon size={13} className="text-gray-400" />
              <span className="text-xs font-semibold text-gray-800">{label}</span>
              <span className="text-[11px] text-gray-400">{list.length}/{max}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {list.map(ref => (
                <div key={ref.id} className="group/ref relative w-[68px]">
                  <div className="h-[68px] w-[68px] overflow-hidden rounded-xl bg-gray-100 ring-1 ring-black/[0.06]">
                    <img src={ref.url} alt={ref.name || label} className="h-full w-full object-cover" loading="lazy" />
                  </div>
                  {!readOnly && (
                    <button type="button" onClick={() => remove(ref)} title="Remove"
                      className="absolute -right-1.5 -top-1.5 flex h-5 min-h-0 w-5 items-center justify-center rounded-full bg-gray-900 text-white opacity-100 shadow sm:opacity-0 sm:group-hover/ref:opacity-100">
                      <X size={11} />
                    </button>
                  )}
                  {key === 'people' && (
                    readOnly ? <p className="mt-1 truncate text-center text-[10px] text-gray-500">{ref.name || 'Anyone'}</p> : (
                      <input defaultValue={ref.name} placeholder="Who?" list={`cast-${scriptId}`} onBlur={(e) => rename(ref, e.target.value.trim())}
                        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                        className="mt-1 w-full rounded-md bg-transparent px-1 text-center text-[10.5px] text-gray-600 outline-none placeholder:text-gray-300 focus:bg-gray-50" />
                    )
                  )}
                </div>
              ))}
              {!readOnly && list.length < max && (
                <button type="button" onClick={() => inputs.current[key]?.click()} disabled={busy === key}
                  className="flex h-[68px] w-[68px] flex-col items-center justify-center gap-0.5 rounded-xl border border-dashed border-gray-300 text-gray-400 transition-colors hover:border-indigo-400 hover:text-indigo-600 disabled:opacity-60">
                  {busy === key ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
                  <span className="text-[10px] font-medium">{busy === key ? 'Adding' : 'Add'}</span>
                </button>
              )}
              <input ref={(el) => { inputs.current[key] = el; }} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden
                onChange={(e) => { add(key, e.target.files); e.target.value = ''; }} />
            </div>
            <p className="mt-2 text-[11px] leading-snug text-gray-400">
              {key === 'product' && !list.length && product ? `None added — the catalog photos of ${product} are used.` : hint}
            </p>
          </div>
        );
      })}
      {castNames.length > 0 && <datalist id={`cast-${scriptId}`}>{castNames.map(n => <option key={n} value={n} />)}</datalist>}
    </div>
  );
}
