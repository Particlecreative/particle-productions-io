// Brand kit — Manage (Editors / Admins): the Dropbox folders, the brand book, the guidelines, per-product notes.
import { useState } from 'react';
import { X, Plus, Trash2, Save, Loader2, RefreshCw, FolderOpen, BookOpen, Palette as PaletteIcon, Type, ListChecks, Quote, Package, Upload, AlertTriangle, ChevronDown } from 'lucide-react';
import { SECTIONS, ago } from './model';

const input = 'w-full text-[13px] px-2.5 py-1.5 rounded-lg border border-gray-200 focus:border-[#0808f8] focus:ring-2 focus:ring-[#0808f8]/15 outline-none bg-white';
const LINKS = [['packshots', 'Packshots'], ['logos', 'Logos'], ['fonts_link', 'Fonts'], ['figma', 'Figma library'], ['guide', 'Brand guide']];
const EMPTY = { links: {}, fonts: '', colors: [], notes: '' };

function Block({ icon: Icon, title, children, open: startOpen = true, right }) {
  const [open, setOpen] = useState(startOpen);
  return (
    <section className="rounded-2xl border border-gray-200 bg-white">
      <div className="flex items-center gap-2 px-4 py-3">
        <button type="button" onClick={() => setOpen(v => !v)} className="flex items-center gap-2 flex-1 text-left" aria-expanded={open}>
          <Icon size={16} className="text-[#0808f8]" /><span className="font-bold text-[14px] text-[#030b2e]">{title}</span>
          <ChevronDown size={15} className={`text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        {right}
      </div>
      {open && <div className="px-4 pb-4 flex flex-col gap-2.5">{children}</div>}
    </section>
  );
}

function ProductEdit({ e, onChange }) {
  const set = (patch) => onChange({ ...EMPTY, ...e, ...patch });
  return (
    <div className="flex flex-col gap-2">
      <div className="grid sm:grid-cols-2 gap-2">
        {LINKS.map(([k, label]) => (
          <label key={k} className="text-[11px] font-semibold text-gray-500">{label} link
            <input type="url" value={e.links?.[k] || ''} placeholder="https://…" onChange={(ev) => set({ links: { ...(e.links || {}), [k]: ev.target.value } })} className={`${input} mt-0.5`} />
          </label>
        ))}
      </div>
      <label className="text-[11px] font-semibold text-gray-500">Notes
        <textarea rows={2} value={e.notes || ''} placeholder="e.g. which packshot is current" onChange={(ev) => set({ notes: ev.target.value })} className={`${input} mt-0.5 resize-y`} />
      </label>
    </div>
  );
}

export default function Manage({ initial, products, assets, onClose, onSave, onReindex, onUploadPages }) {
  const [k, setK] = useState(() => JSON.parse(JSON.stringify(initial)));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [pagesMsg, setPagesMsg] = useState(null);
  const [prod, setProd] = useState('');
  const g = k.guide || { palette: [], typefaces: [], rules: [], taglines: [], brandbook: {} };
  const setG = (patch) => setK({ ...k, guide: { ...g, ...patch } });
  const list = (key) => g[key] || [];
  const setItem = (key, i, patch) => setG({ [key]: list(key).map((x, j) => (j === i ? (typeof x === 'string' ? patch : { ...x, ...patch }) : x)) });
  const drop = (key, i) => setG({ [key]: list(key).filter((_, j) => j !== i) });
  const status = new Map((assets?.sources || []).map(s => [s.url, s]));
  const save = async () => {
    setSaving(true); setErr(null);
    try { await onSave(k); } catch (e) { setErr(e.message); setSaving(false); }
  };
  const upload = async (files) => {
    if (!files?.length) return;
    setUploading(true); setPagesMsg(null);
    try { const r = await onUploadPages([...files]); setPagesMsg(`${r.pages} pages saved`); } catch (e) { setPagesMsg(e.message); } finally { setUploading(false); }
  };
  return (
    <div role="dialog" aria-modal="true" aria-label="Manage the brand kit" className="fixed inset-0 z-[85] flex justify-end bg-black/40" onClick={onClose}>
      <div className="w-full max-w-[760px] h-full bg-[#f4f5f8] flex flex-col shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 px-5 py-4 bg-white border-b border-gray-200">
          <div className="flex-1 min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#0808f8]">Brand kit</div>
            <h2 className="font-black uppercase text-[26px] leading-none text-[#030b2e]" style={{ fontFamily: '"Sofia Sans Extra Condensed", sans-serif' }}>Manage the kit</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="w-9 h-9 rounded-xl hover:bg-gray-100 flex items-center justify-center text-gray-500"><X size={18} /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-3">
          <Block icon={FolderOpen} title="Dropbox folders" right={<button type="button" onClick={onReindex} className="flex items-center gap-1.5 text-[12px] font-semibold px-2.5 py-1.5 rounded-lg border border-gray-200 hover:border-gray-400"><RefreshCw size={13} className={assets?.indexing ? 'animate-spin' : ''} /> Refresh from Dropbox</button>}>
            <p className="text-[12.5px] text-gray-500">Paste a Dropbox <b>shared folder</b> link (Share → Copy link). Every file in it — and in its folders — shows up in the kit, in the tab its section points to. The kit re-reads the folders every day.</p>
            {(k.sources || []).map((s, i) => {
              const st = status.get(s.url);
              return (
                <div key={i} className="rounded-xl border border-gray-200 p-3 flex flex-col gap-2 bg-[#fafbfc]">
                  <div className="flex gap-2">
                    <input value={s.title} placeholder="Name, e.g. Logos" onChange={(e) => setK({ ...k, sources: k.sources.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })} className={`${input} flex-1`} aria-label="Folder name" />
                    <select value={s.section} onChange={(e) => setK({ ...k, sources: k.sources.map((x, j) => (j === i ? { ...x, section: e.target.value } : x)) })} className={`${input} max-w-[170px]`} aria-label="Shows in tab">
                      {SECTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                    <button type="button" onClick={() => setK({ ...k, sources: k.sources.filter((_, j) => j !== i) })} aria-label="Remove this folder" className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50"><Trash2 size={15} /></button>
                  </div>
                  <input type="url" value={s.url} placeholder="https://www.dropbox.com/scl/fo/…" onChange={(e) => setK({ ...k, sources: k.sources.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)) })} className={`${input} font-mono text-[12px]`} aria-label="Dropbox link" />
                  <div className="text-[11.5px] text-gray-500">
                    {st?.error ? <span className="text-red-600 flex items-center gap-1"><AlertTriangle size={12} /> {st.error}</span>
                      : st?.indexed_at ? `${st.count.toLocaleString()} files · read ${ago(st.indexed_at)}${st.truncated ? ' · very large, partly read' : ''}`
                        : 'Read after you save'}
                  </div>
                </div>
              );
            })}
            <button type="button" onClick={() => setK({ ...k, sources: [...(k.sources || []), { title: '', section: 'logos', url: '' }] })} className="self-start flex items-center gap-1 text-[12.5px] font-semibold text-[#0808f8] hover:underline"><Plus size={14} /> Add a folder</button>
          </Block>

          <Block icon={BookOpen} title="Brand book">
            <div className="grid sm:grid-cols-[1fr_140px] gap-2">
              <label className="text-[11px] font-semibold text-gray-500">Link to the full PDF<input type="url" value={g.brandbook?.url || ''} placeholder="https://drive.google.com/…" onChange={(e) => setG({ brandbook: { ...g.brandbook, url: e.target.value } })} className={`${input} mt-0.5`} /></label>
              <label className="text-[11px] font-semibold text-gray-500">Updated<input type="date" value={g.brandbook?.updated || ''} onChange={(e) => setG({ brandbook: { ...g.brandbook, updated: e.target.value } })} className={`${input} mt-0.5`} /></label>
            </div>
            <label className="text-[11px] font-semibold text-gray-500">Title<input value={g.brandbook?.title || ''} onChange={(e) => setG({ brandbook: { ...g.brandbook, title: e.target.value } })} className={`${input} mt-0.5`} /></label>
            <div className="flex items-center gap-3 flex-wrap">
              <label className={`flex items-center gap-1.5 text-[12.5px] font-semibold px-3 py-2 rounded-xl border border-gray-200 bg-white cursor-pointer hover:border-gray-400 ${uploading ? 'opacity-60 pointer-events-none' : ''}`}>
                {uploading ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} Replace the pages (JPG / PNG, in order)
                <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" onChange={(e) => upload(e.target.files)} />
              </label>
              <span className="text-[12px] text-gray-500">{pagesMsg || `${assets?.pages || 0} pages in the kit`}</span>
            </div>
          </Block>

          <Block icon={PaletteIcon} title="Colour palette" open={false}>
            {list('palette').map((c, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <input type="color" value={/^#[0-9a-f]{6}$/i.test(c.hex) ? c.hex : '#000000'} onChange={(e) => setItem('palette', i, { hex: e.target.value })} className="w-9 h-9 rounded-lg border border-gray-200 p-0.5 bg-white" aria-label="Pick the colour" />
                <input value={c.name} placeholder="Name" onChange={(e) => setItem('palette', i, { name: e.target.value })} className={`${input} max-w-[140px]`} />
                <input value={c.hex} placeholder="#000000" onChange={(e) => setItem('palette', i, { hex: e.target.value })} className={`${input} max-w-[96px] font-mono`} />
                <input value={c.pantone} placeholder="Pantone" onChange={(e) => setItem('palette', i, { pantone: e.target.value })} className={`${input} max-w-[150px]`} />
                <input value={c.cmyk} placeholder="CMYK 0 0 0 0" onChange={(e) => setItem('palette', i, { cmyk: e.target.value })} className={`${input} max-w-[110px]`} />
                <select value={c.role} onChange={(e) => setItem('palette', i, { role: e.target.value })} className={`${input} max-w-[110px]`}><option value="primary">Primary</option><option value="secondary">Secondary</option><option value="accent">Accent</option></select>
                <button type="button" onClick={() => drop('palette', i)} aria-label="Remove colour" className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50"><Trash2 size={14} /></button>
              </div>
            ))}
            <button type="button" onClick={() => setG({ palette: [...list('palette'), { name: '', hex: '#0808f8', role: 'secondary', pantone: '', cmyk: '' }] })} className="self-start flex items-center gap-1 text-[12.5px] font-semibold text-[#0808f8] hover:underline"><Plus size={14} /> Add a colour</button>
          </Block>

          <Block icon={Type} title="Typefaces" open={false}>
            {list('typefaces').map((t, i) => (
              <div key={i} className="rounded-xl border border-gray-200 p-3 grid sm:grid-cols-2 gap-2 bg-[#fafbfc]">
                <input value={t.name} placeholder="Typeface" onChange={(e) => setItem('typefaces', i, { name: e.target.value })} className={input} />
                <input value={t.role} placeholder="Role, e.g. Typeface 01 · brand" onChange={(e) => setItem('typefaces', i, { role: e.target.value })} className={input} />
                <input value={t.usage} placeholder="Used for…" onChange={(e) => setItem('typefaces', i, { usage: e.target.value })} className={`${input} sm:col-span-2`} />
                <input value={(t.weights || []).join(', ')} placeholder="Weights: Light, Regular, Bold" onChange={(e) => setItem('typefaces', i, { weights: e.target.value.split(',').map(x => x.trim()).filter(Boolean) })} className={input} />
                <div className="flex gap-2"><input type="url" value={t.link || ''} placeholder="Link (Google Fonts…)" onChange={(e) => setItem('typefaces', i, { link: e.target.value })} className={input} />
                  <button type="button" onClick={() => drop('typefaces', i)} aria-label="Remove typeface" className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50"><Trash2 size={14} /></button></div>
              </div>
            ))}
            <button type="button" onClick={() => setG({ typefaces: [...list('typefaces'), { name: '', role: '', usage: '', weights: [], link: '' }] })} className="self-start flex items-center gap-1 text-[12.5px] font-semibold text-[#0808f8] hover:underline"><Plus size={14} /> Add a typeface</button>
          </Block>

          <Block icon={ListChecks} title="Logo rules" open={false}>
            {list('rules').map((r, i) => (
              <div key={i} className="flex gap-2 items-start">
                <input value={r.title} placeholder="Rule" onChange={(e) => setItem('rules', i, { title: e.target.value })} className={`${input} max-w-[170px]`} />
                <textarea rows={2} value={r.text} onChange={(e) => setItem('rules', i, { text: e.target.value })} className={`${input} resize-y`} />
                <button type="button" onClick={() => drop('rules', i)} aria-label="Remove rule" className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50"><Trash2 size={14} /></button>
              </div>
            ))}
            <button type="button" onClick={() => setG({ rules: [...list('rules'), { title: '', text: '' }] })} className="self-start flex items-center gap-1 text-[12.5px] font-semibold text-[#0808f8] hover:underline"><Plus size={14} /> Add a rule</button>
          </Block>

          <Block icon={Quote} title="Taglines" open={false}>
            {list('taglines').map((t, i) => (
              <div key={i} className="flex gap-2"><input value={t} onChange={(e) => setItem('taglines', i, e.target.value)} className={input} />
                <button type="button" onClick={() => drop('taglines', i)} aria-label="Remove tagline" className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50"><Trash2 size={14} /></button></div>
            ))}
            <button type="button" onClick={() => setG({ taglines: [...list('taglines'), ''] })} className="self-start flex items-center gap-1 text-[12.5px] font-semibold text-[#0808f8] hover:underline"><Plus size={14} /> Add a tagline</button>
          </Block>

          <Block icon={Package} title="Product notes" open={false}>
            <select value={prod} onChange={(e) => setProd(e.target.value)} className={input} aria-label="Product">
              <option value="">Pick a product…</option>
              {products.map(p => <option key={p.name} value={p.name}>{p.name}</option>)}
            </select>
            {prod && <ProductEdit e={k.products?.[prod] || EMPTY} onChange={(v) => setK({ ...k, products: { ...(k.products || {}), [prod]: v } })} />}
          </Block>
        </div>
        <div className="flex items-center gap-3 px-5 py-3 bg-white border-t border-gray-200">
          {err && <span className="text-[12.5px] text-red-600 flex-1">{err}</span>}
          <span className="flex-1" />
          <button type="button" onClick={onClose} className="text-[13px] font-semibold px-4 py-2 rounded-xl border border-gray-200">Cancel</button>
          <button type="button" onClick={save} disabled={saving} className="flex items-center gap-1.5 text-[13px] font-bold px-4 py-2 rounded-xl text-white bg-[#0808f8] disabled:opacity-50">{saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save</button>
        </div>
      </div>
    </div>
  );
}
