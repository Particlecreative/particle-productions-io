// Brand kit (Tomer, 29 Nov 2026: "per product: packshots, logos, fonts, colour codes and the copy rules Captain Caption
// checks — designers hunt for these every day"). Everyone reads it; the studio (Editor / Admin) fills it in here.
// Products and their colours come from Monday's product labels; the copy rules are Captain Caption's Brain.
import { useEffect, useMemo, useState } from 'react';
import { Loader2, Copy, Check, ExternalLink, Pencil, Save, X, Plus, Trash2, SpellCheck, Palette, Type, Image as ImageIcon, Layers, BookOpen, FolderOpen } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { studioApi } from '../../lib/studioService';
import { meApi } from '../../lib/meService';

const LINKS = [
  ['packshots', 'Packshots', ImageIcon], ['logos', 'Logos', Layers], ['fonts_link', 'Fonts', Type], ['figma', 'Figma library', Palette], ['guide', 'Brand guide', BookOpen],
];
const EMPTY = { links: {}, fonts: '', colors: [], notes: '' };
const hasAny = (e) => e && (Object.keys(e.links || {}).length || e.fonts || e.colors?.length || e.notes);

function Swatch({ c }) {
  const [done, setDone] = useState(false);
  const copy = () => navigator.clipboard?.writeText(c.hex).then(() => { setDone(true); setTimeout(() => setDone(false), 1200); }).catch(() => {});
  return (
    <button type="button" onClick={copy} title={`Copy ${c.hex}`} className="group flex items-center gap-2 pr-2.5 rounded-xl border border-gray-200 bg-white hover:border-gray-400 overflow-hidden">
      <span className="w-9 h-9 flex-none" style={{ background: c.hex }} />
      <span className="text-left leading-tight">
        <span className="block text-[11.5px] font-semibold text-[#030b2e]">{c.name || 'Colour'}</span>
        <span className="block text-[11px] text-gray-500 font-mono uppercase">{c.hex}</span>
      </span>
      <span className="text-gray-400 group-hover:text-[#0808f8]">{done ? <Check size={13} className="text-emerald-600" /> : <Copy size={12} />}</span>
    </button>
  );
}

function EntryView({ e }) {
  if (!hasAny(e)) return null;
  return (
    <div className="flex flex-col gap-3">
      {Object.keys(e.links || {}).length > 0 && (
        <div className="flex flex-wrap gap-2">
          {LINKS.filter(([k]) => e.links[k]).map(([k, label, Icon]) => (
            <a key={k} href={e.links[k]} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-[12.5px] font-semibold px-3 py-2 rounded-xl bg-[#0808f8]/[0.06] text-[#0808f8] hover:bg-[#0808f8]/10">
              <Icon size={14} /> {label} <ExternalLink size={11} className="opacity-60" />
            </a>
          ))}
        </div>
      )}
      {e.colors?.length > 0 && <div className="flex flex-wrap gap-2">{e.colors.map((c, i) => <Swatch key={`${c.hex}-${i}`} c={c} />)}</div>}
      {e.fonts && <div className="text-[13px] text-gray-700 flex items-start gap-2"><Type size={14} className="text-gray-400 mt-0.5 flex-none" /><span>{e.fonts}</span></div>}
      {e.notes && <div className="text-[13px] text-gray-600 whitespace-pre-line bg-amber-50/60 border border-amber-100 rounded-xl px-3 py-2">{e.notes}</div>}
    </div>
  );
}

function EntryEdit({ e, onChange }) {
  const set = (patch) => onChange({ ...EMPTY, ...e, ...patch });
  const input = 'w-full text-[13px] px-2.5 py-1.5 rounded-lg border border-gray-200 focus:border-[#0808f8] focus:ring-2 focus:ring-[#0808f8]/15 outline-none';
  return (
    <div className="flex flex-col gap-2.5">
      <div className="grid sm:grid-cols-2 gap-2">
        {LINKS.map(([k, label]) => (
          <label key={k} className="text-[11px] font-semibold text-gray-500">{label} link
            <input type="url" value={e.links?.[k] || ''} placeholder="https://…" onChange={(ev) => set({ links: { ...(e.links || {}), [k]: ev.target.value } })} className={`${input} mt-0.5`} />
          </label>
        ))}
      </div>
      <label className="text-[11px] font-semibold text-gray-500">Fonts
        <input value={e.fonts || ''} placeholder="e.g. Sofia Sans Extra Condensed (titles) · Sofia Sans (text)" onChange={(ev) => set({ fonts: ev.target.value })} className={`${input} mt-0.5`} />
      </label>
      <div>
        <div className="text-[11px] font-semibold text-gray-500 mb-1">Colours</div>
        <div className="flex flex-col gap-1.5">
          {(e.colors || []).map((c, i) => (
            <div key={i} className="flex items-center gap-2">
              <input type="color" value={/^#[0-9a-f]{6}$/i.test(c.hex) ? c.hex : '#000000'} onChange={(ev) => set({ colors: e.colors.map((x, j) => (j === i ? { ...x, hex: ev.target.value } : x)) })} className="w-9 h-9 rounded-lg border border-gray-200 p-0.5 bg-white" aria-label="Pick the colour" />
              <input value={c.name || ''} placeholder="Name" onChange={(ev) => set({ colors: e.colors.map((x, j) => (j === i ? { ...x, name: ev.target.value } : x)) })} className={`${input} max-w-[160px]`} />
              <input value={c.hex || ''} placeholder="#000000" onChange={(ev) => set({ colors: e.colors.map((x, j) => (j === i ? { ...x, hex: ev.target.value } : x)) })} className={`${input} max-w-[110px] font-mono`} />
              <button type="button" onClick={() => set({ colors: e.colors.filter((_, j) => j !== i) })} className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50" aria-label="Remove colour"><Trash2 size={14} /></button>
            </div>
          ))}
          <button type="button" onClick={() => set({ colors: [...(e.colors || []), { name: '', hex: '#0808f8' }] })} className="self-start flex items-center gap-1 text-[12px] font-semibold text-[#0808f8] hover:underline"><Plus size={13} /> Add a colour</button>
        </div>
      </div>
      <label className="text-[11px] font-semibold text-gray-500">Notes
        <textarea rows={2} value={e.notes || ''} placeholder="Anything the team should know — e.g. which packshot is current" onChange={(ev) => set({ notes: ev.target.value })} className={`${input} mt-0.5 resize-y`} />
      </label>
    </div>
  );
}

export default function BrandKit() {
  const { isEditor, isAdmin, isCreative } = useAuth();
  const canEdit = (isEditor || isAdmin) && !isCreative;
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [q, setQ] = useState('');
  useEffect(() => {
    meApi.pageView('Brand kit');
    studioApi.brandKit().then(setD).catch(e => setErr(e.message));
  }, []);
  const kit = edit ? draft : d?.kit;
  const products = useMemo(() => {
    const names = new Map((d?.products || []).map(p => [p.name, p]));
    for (const n of Object.keys(d?.kit?.products || {})) if (!names.has(n)) names.set(n, { name: n, color: null });
    return [...names.values()].filter(p => !q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase()))
      .sort((a, b) => Number(!!hasAny(d?.kit?.products?.[b.name])) - Number(!!hasAny(d?.kit?.products?.[a.name])) || a.name.localeCompare(b.name));
  }, [d, q]);
  const save = async () => {
    setSaving(true); setErr(null);
    try { const r = await studioApi.saveBrandKit(draft); setD(r); setEdit(false); } catch (e) { setErr(e.message); } finally { setSaving(false); }
  };
  const copy = d?.copy || { terms: [], rules: [], brands: [] };
  const rulesBy = useMemo(() => {
    const m = new Map();
    for (const r of copy.rules) { const k = r.brand || 'Every brand'; if (!m.has(k)) m.set(k, []); m.get(k).push(r.text); }
    return [...m.entries()].sort((a, b) => (a[0] === 'Every brand' ? -1 : b[0] === 'Every brand' ? 1 : a[0].localeCompare(b[0])));
  }, [copy.rules]);

  return (
    <div className="max-w-[1400px] mx-auto pb-16">
      <div className="flex flex-wrap items-end gap-3 mb-6">
        <div className="min-w-0 flex-1 basis-[260px]">
          <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#0808f8]">Brand kit</div>
          <h1 className="font-black uppercase leading-none text-[34px] sm:text-[48px] mt-1" style={{ fontFamily: '"Sofia Sans Extra Condensed", sans-serif', color: '#030b2e' }}>Brand kit</h1>
          <p className="text-sm text-gray-500 mt-1.5 max-w-[720px]">Logos, fonts, colours and packshots per product — and the copy rules Captain Caption checks. Click a colour to copy its code.</p>
        </div>
        {canEdit && !edit && d && <button type="button" onClick={() => { setDraft(JSON.parse(JSON.stringify(d.kit || { general: EMPTY, products: {} }))); setEdit(true); }} className="flex items-center gap-1.5 text-[13px] font-semibold px-4 py-2 rounded-xl border border-gray-200 bg-white hover:border-gray-400"><Pencil size={14} /> Edit the kit</button>}
        {edit && (
          <>
            <button type="button" onClick={() => setEdit(false)} className="flex items-center gap-1.5 text-[13px] font-semibold px-4 py-2 rounded-xl border border-gray-200 bg-white"><X size={14} /> Cancel</button>
            <button type="button" onClick={save} disabled={saving} className="flex items-center gap-1.5 text-[13px] font-bold px-4 py-2 rounded-xl text-white bg-[#0808f8] disabled:opacity-50">{saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save</button>
          </>
        )}
      </div>
      {err && <div className="mb-4 text-red-600 text-sm">{err}</div>}
      {!d && !err && <div className="py-20 text-center text-gray-400"><Loader2 className="inline animate-spin" /></div>}
      {d && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
          <div className="flex flex-col gap-5 min-w-0">
            <section className="rounded-3xl bg-white border border-gray-200 p-5">
              <h2 className="font-bold text-[15px] text-[#030b2e] mb-3 flex items-center gap-2"><FolderOpen size={16} className="text-[#0808f8]" /> Every product</h2>
              {edit ? <EntryEdit e={kit.general || EMPTY} onChange={(g) => setDraft({ ...draft, general: g })} />
                : hasAny(kit?.general) ? <EntryView e={kit.general} /> : <div className="text-[13px] text-gray-400">{canEdit ? 'Add the logos, fonts and brand colours everyone uses — “Edit the kit”.' : 'The studio hasn’t added the shared logos and fonts yet.'}</div>}
            </section>
            <div className="flex items-center gap-2">
              <h2 className="text-[13px] font-bold uppercase tracking-[0.14em] text-gray-400">Products</h2>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a product" className="ml-auto text-[13px] px-3 py-1.5 rounded-xl border border-gray-200 w-[200px] focus:border-[#0808f8] outline-none" aria-label="Find a product" />
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              {products.map(p => {
                const e = kit?.products?.[p.name] || EMPTY;
                return (
                  <section key={p.name} className="rounded-3xl bg-white border border-gray-200 p-5 min-w-0">
                    <h3 className="flex items-center gap-2 mb-3">
                      <span className="w-3 h-3 rounded-full flex-none" style={{ background: p.color || '#c4c4c4' }} />
                      <span className="font-black uppercase text-[22px] leading-none text-[#030b2e] truncate" style={{ fontFamily: '"Sofia Sans Extra Condensed", sans-serif' }}>{p.name}</span>
                    </h3>
                    {edit ? <EntryEdit e={e} onChange={(v) => setDraft({ ...draft, products: { ...(draft.products || {}), [p.name]: v } })} />
                      : hasAny(e) ? <EntryView e={e} /> : <div className="text-[13px] text-gray-400">{canEdit ? 'Nothing yet — add its packshots and colours.' : 'Nothing here yet — ask the studio.'}</div>}
                  </section>
                );
              })}
            </div>
          </div>
          <aside className="flex flex-col gap-5">
            <section className="rounded-3xl p-5 text-white" style={{ background: 'linear-gradient(160deg,#030b2e,#0a1a7a)' }}>
              <h2 className="font-bold text-[15px] mb-1 flex items-center gap-2"><SpellCheck size={16} className="text-[#8c93ff]" /> Copy rules</h2>
              <p className="text-[12px] text-white/60 mb-4">What Captain Caption checks every caption against.</p>
              {copy.terms.length > 0 && (
                <>
                  <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#8c93ff] mb-1.5">Spell them exactly</div>
                  <div className="flex flex-wrap gap-1.5 mb-4">{copy.terms.map((t, i) => <span key={i} className="text-[12.5px] font-semibold px-2.5 py-1 rounded-full bg-white/10" title={t.brand || ''}>{t.text}</span>)}</div>
                </>
              )}
              {rulesBy.map(([brand, list]) => (
                <div key={brand} className="mb-3">
                  <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#8c93ff] mb-1">{brand}</div>
                  <ul className="flex flex-col gap-1.5">{list.slice(0, 30).map((t, i) => <li key={i} className="text-[12.5px] text-white/85 leading-snug pl-3 relative"><span className="absolute left-0 top-[7px] w-1 h-1 rounded-full bg-[#8c93ff]" />{t}</li>)}</ul>
                </div>
              ))}
              {!copy.terms.length && !copy.rules.length && <div className="text-[12.5px] text-white/60">Captain Caption hasn’t learned any rules yet.</div>}
            </section>
            {copy.brands.length > 0 && (
              <section className="rounded-3xl bg-white border border-gray-200 p-5">
                <h2 className="font-bold text-[15px] text-[#030b2e] mb-3">The brands</h2>
                <div className="flex flex-col gap-3">
                  {copy.brands.map(b => (
                    <div key={b.name}>
                      <div className="font-bold text-[13.5px] text-[#030b2e]">{b.name}{b.site ? <span className="text-gray-400 font-normal"> · {b.site}</span> : null}</div>
                      {b.about && <div className="text-[12.5px] text-gray-500 leading-snug">{b.about}</div>}
                    </div>
                  ))}
                </div>
              </section>
            )}
            {d.updated_at && <div className="text-[11.5px] text-gray-400 px-1">Kit last updated {new Date(d.updated_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}{d.updated_by ? ` by ${d.updated_by}` : ''}</div>}
          </aside>
        </div>
      )}
    </div>
  );
}
