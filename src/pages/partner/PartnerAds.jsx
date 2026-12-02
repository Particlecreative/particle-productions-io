// Brand partners → Ads Library (Tomer, 2 Dec 2026): "2 tabs — my ads library (with a sub-filter of Blurr, Biomella,
// Levitas, Clearstep — it has no running spend data, but it's like AfterLife's ready to launch page), and the 2nd tab is
// Particle (to see Particle's AfterLife)". My ads = every finished ticket of their brands (the last year), as a wall of
// creatives: the latest picture / video, open full size, the Frame.io / Dropbox / Figma links. Particle = AfterLife.
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, X, Loader2, Film, Folder, PenTool, Images, Sparkles } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useStudio } from '../../components/studio/writes';
import { meApi } from '../../lib/meService';
import PartnerShell, { usePartner, touchedOf, fmtDay } from '../../components/partner/PartnerShell';
import { BrandChips, brandColor } from '../../components/partner/Requests';
import { TaskThumb, MediaLightbox } from '../../components/studio/TaskThumb';
import { Seg, ProductTag, DIVISION } from '../../components/studio/Bits';
import AdsLibrary from '../../components/growth/AdsLibrary';

const LINKS = [['frame', 'Frame.io', Film], ['dropbox', 'Dropbox', Folder], ['figma', 'Figma', PenTool]];

export default function PartnerAds() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'particle' ? 'particle' : 'mine';
  const { isBrand, user } = useAuth();
  useEffect(() => { meApi.pageView(`Brand · Ads Library · ${tab === 'particle' ? 'Particle' : 'My ads'}`); }, [tab]);
  const mineLabel = isBrand && user?.studio_brands?.length === 1 ? `${user.studio_brands[0]} ads` : 'My ads library';
  return (
    <PartnerShell eyebrow="Ads Library" title="Ads Library" sub={tab === 'particle' ? 'Particle’s finished ads that never ran on Meta — powered by AfterLife.' : 'Everything the studio finished for your brands, ready to launch.'}>
      <nav className="mb-4 flex w-full gap-1 rounded-2xl border border-gray-200 bg-white p-1 sm:w-fit" role="tablist" aria-label="Ads Library">
        {[['mine', mineLabel, Images], ['particle', 'Particle', Sparkles]].map(([k, label, Icon]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setParams(k === 'mine' ? {} : { tab: k })}
            className={`flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-sm font-semibold transition-colors sm:flex-none ${tab === k ? 'text-white' : 'text-gray-600 hover:bg-gray-100'}`}
            style={tab === k ? { background: '#030b2e' } : undefined}>
            <Icon size={15} /> {label}
          </button>
        ))}
      </nav>
      {tab === 'particle' ? <AdsLibrary /> : <MyAds />}
    </PartnerShell>
  );
}

function MyAds() {
  const { openTask } = useStudio();
  const { data } = usePartner();
  const [brand, setBrand] = useState('all');
  const [kind, setKind] = useState('all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(null);   // { media, it }
  const brands = data?.brands || [];
  const done = useMemo(() => (data?.items || []).filter(it => !it.open), [data]);
  const items = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return done.filter(it => (brand === 'all' || it.brand?.label === brand) && (kind === 'all' || it.board === kind)
      && (!needle || `${it.name} ${it.product?.label || ''}`.toLowerCase().includes(needle)))
      .sort((a, b) => String(touchedOf(b)).localeCompare(String(touchedOf(a))));
  }, [done, brand, kind, q]);
  const counts = useMemo(() => ({ all: done.length, ...Object.fromEntries(brands.map(b => [b, done.filter(it => it.brand?.label === b).length])) }), [done, brands]);
  const [limit, setLimit] = useState(48);
  useEffect(() => setLimit(48), [brand, kind, q]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <BrandChips brands={brands} value={brand} onChange={setBrand} counts={counts} />
      </div>
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-gray-200 bg-white p-2">
        <label className="relative min-w-[180px] max-w-[320px] flex-1">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search ads" className="w-full rounded-xl border border-transparent bg-gray-50 py-2 pl-9 pr-8 text-sm outline-none focus:border-gray-300 focus:bg-white" />
          {q && <button type="button" onClick={() => setQ('')} className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-400" aria-label="Clear search"><X size={14} /></button>}
        </label>
        <Seg value={kind} onChange={setKind} options={[['all', 'Video + Static'], ['video', 'Video'], ['design', 'Static']]} />
        <span className="ml-auto pr-1 text-xs text-gray-400">{items.length} ad{items.length === 1 ? '' : 's'} · no spend data — these are finished files</span>
      </div>

      {!data && <div className="py-20 text-center text-gray-400"><Loader2 className="inline animate-spin" /></div>}
      {data && !items.length && <div className="rounded-2xl border border-gray-200 bg-white py-12 text-center text-sm text-gray-500">Nothing finished here yet — delivered tickets show up as soon as the studio marks them done.</div>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
        {items.slice(0, limit).map(it => {
          const div = DIVISION[it.division] || DIVISION[it.board];
          const links = LINKS.filter(([k]) => it.links?.[k]);
          return (
            <article key={`${it.board}:${it.id}`} className="group flex flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white transition-shadow hover:shadow-md">
              <TaskThumb it={it} fit="contain" rounded="rounded-none" className="aspect-[4/5] w-full" onOpen={(media) => setOpen({ media, it })} />
              <button type="button" onClick={() => openTask(it)} className="flex flex-1 flex-col gap-1 px-3 py-2.5 text-left hover:bg-[#f5f6ff]">
                <span className="line-clamp-2 text-[13px] font-semibold leading-snug text-[#030b2e]" title={it.name}>{it.title || it.name}</span>
                <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-gray-400">
                  {it.brand?.label && <span className="inline-flex items-center gap-1 font-semibold text-gray-600"><span className="h-1.5 w-1.5 rounded-full" style={{ background: brandColor(it.brand.label) }} />{it.brand.label}</span>}
                  {div && <span className="font-semibold" style={{ color: div.color }}>{it.board === 'design' ? 'Static' : div.label}</span>}
                  <ProductTag product={it.product} />
                </span>
                <span className="text-[11px] text-gray-400">Done {fmtDay(touchedOf(it))}{it.platform ? ` · ${it.platform}` : ''}</span>
              </button>
              {links.length > 0 && (
                <div className="flex flex-wrap gap-1 border-t border-gray-100 px-2 py-2">
                  {links.map(([k, label, Icon]) => (
                    <a key={k} href={it.links[k]} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 rounded-lg border border-gray-200 px-2 py-1 text-[11px] font-semibold text-gray-600 hover:border-[#0808f8]/50 hover:text-[#0808f8]">
                      <Icon size={12} /> {label}
                    </a>
                  ))}
                </div>
              )}
            </article>
          );
        })}
      </div>
      {items.length > limit && (
        <button type="button" onClick={() => setLimit(l => l + 48)} className="mx-auto rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50">Show more ({items.length - limit})</button>
      )}
      {open && <span data-lightbox><MediaLightbox media={open.media} title={open.it.title || open.it.name}
        links={LINKS.filter(([k]) => open.it.links?.[k]).map(([k, label]) => ({ href: open.it.links[k], label: `Open in ${label}` }))} onClose={() => setOpen(null)} /></span>}
    </div>
  );
}
