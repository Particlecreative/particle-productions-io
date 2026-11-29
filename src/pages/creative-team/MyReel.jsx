// My reel (Tomer, 29 Nov 2026: "an automatic portfolio of everything each person delivered, as thumbnails, by month —
// for reviews, motivation and showing work"). The last 120 days of their delivered tasks (what My Studio keeps), each
// with its final picture (Dropbox, else one Figma frame / the Frame.io cut). Click one to see it full size.
import { useEffect, useMemo, useState } from 'react';
import { Loader2, Film, PenTool, Play } from 'lucide-react';
import CreativeShell from '../../components/creative-team/CreativeShell';
import { MediaLightbox } from '../../components/studio/TaskThumb';
import { studioApi } from '../../lib/studioService';
import { meApi } from '../../lib/meService';

const monthOf = (d) => (d ? new Date(`${String(d).slice(0, 7)}-01T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : 'Earlier');

function ReelTile({ x, onOpen }) {
  const [bad, setBad] = useState(false);
  const pic = x.thumb?.thumb && !bad ? x.thumb.thumb : null;
  const color = x.product?.color || '#8c93ff';
  return (
    <button type="button" onClick={() => pic && onOpen(x)} disabled={!pic}
      className="group relative aspect-[4/5] rounded-2xl overflow-hidden bg-[#f4f5f8] text-left focus-visible:ring-2 focus-visible:ring-[#0808f8] outline-none disabled:cursor-default">
      {pic
        ? <img src={pic} alt={x.title} loading="lazy" onError={() => setBad(true)} className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.04]" />
        : <span className="absolute inset-0 flex items-center justify-center" style={{ background: `linear-gradient(150deg, ${color}2e, ${color}0f)` }}>{x.board === 'video' ? <Film size={26} style={{ color }} /> : <PenTool size={26} style={{ color }} />}</span>}
      {pic && x.board === 'video' && <span className="absolute left-2 top-2 w-7 h-7 rounded-full bg-black/55 text-white flex items-center justify-center"><Play size={12} fill="#fff" className="ml-[1px]" /></span>}
      <span className="absolute inset-x-0 bottom-0 p-2.5 pt-10 bg-gradient-to-t from-[#030b2e]/90 via-[#030b2e]/40 to-transparent text-white">
        <span className="block text-[12.5px] font-bold leading-tight line-clamp-2">{x.title}</span>
        <span className="block text-[11px] text-white/70 truncate">{[x.product?.label, x.date ? new Date(`${x.date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : null].filter(Boolean).join(' · ')}</span>
      </span>
    </button>
  );
}

export default function MyReel() {
  const [r, setR] = useState(null);
  const [err, setErr] = useState(null);
  const [kind, setKind] = useState('all');
  const [product, setProduct] = useState('');
  const [open, setOpen] = useState(null);
  useEffect(() => {
    meApi.pageView('My reel');
    studioApi.myReel().then(setR).catch(e => setErr(e.message));
  }, []);
  const items = r?.items || [];
  const products = useMemo(() => [...new Map(items.filter(x => x.product?.label && x.product.label !== '-').map(x => [x.product.label, x.product])).values()], [items]);
  const shown = items.filter(x => (kind === 'all' || x.board === kind) && (!product || x.product?.label === product));
  const months = useMemo(() => {
    const m = new Map();
    for (const x of shown) { const k = monthOf(x.date); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }
    return [...m.entries()];
  }, [shown]);
  const n = (b) => items.filter(x => x.board === b).length;
  const chip = (on) => `text-[12.5px] font-semibold px-3 py-1.5 rounded-full border transition-colors ${on ? 'bg-[#030b2e] text-white border-[#030b2e]' : 'bg-white text-gray-600 border-gray-200 hover:border-gray-400'}`;
  return (
    <CreativeShell eyebrow="My reel" title="Your work" sub="Everything you delivered lately, by month, with the finals.">
      {err && <div className="text-red-600 text-sm">{err}</div>}
      {!r && !err && <div className="py-20 text-center text-gray-400"><Loader2 className="inline animate-spin" /></div>}
      {r && (
        <>
          <div className="flex flex-wrap items-center gap-2 mb-5">
            <span className="text-[13px] text-gray-500 mr-1"><b className="text-[#030b2e] text-[22px] align-middle">{items.length}</b> delivered · {n('video')} video · {n('design')} design</span>
            <span className="flex-1" />
            {[['all', 'All'], ['video', 'Video'], ['design', 'Design']].map(([k, l]) => <button key={k} type="button" onClick={() => setKind(k)} className={chip(kind === k)} aria-pressed={kind === k}>{l}</button>)}
          </div>
          {products.length > 1 && (
            <div className="flex flex-wrap gap-1.5 mb-6">
              <button type="button" onClick={() => setProduct('')} className={chip(!product)} aria-pressed={!product}>All products</button>
              {products.map(p => (
                <button key={p.label} type="button" onClick={() => setProduct(v => (v === p.label ? '' : p.label))} className={chip(product === p.label)} aria-pressed={product === p.label}>
                  <span className="inline-block w-2 h-2 rounded-full mr-1.5 align-middle" style={{ background: p.color || '#8c93ff' }} />{p.label}
                </button>
              ))}
            </div>
          )}
          {!shown.length && <div className="rounded-3xl border border-dashed border-gray-200 py-16 text-center text-gray-500">{items.length ? 'Nothing matches these filters.' : 'What you deliver shows up here — your reel grows with every task you finish.'}</div>}
          {months.map(([label, list]) => (
            <section key={label} className="mb-8">
              <h2 className="flex items-baseline gap-2 mb-3">
                <span className="text-[26px] font-black uppercase leading-none text-[#030b2e]" style={{ fontFamily: '"Sofia Sans Extra Condensed", sans-serif' }}>{label}</span>
                <span className="text-[13px] text-gray-400 font-semibold">{list.length}</span>
              </h2>
              <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
                {list.map(x => <ReelTile key={x.id} x={x} onOpen={setOpen} />)}
              </div>
            </section>
          ))}
        </>
      )}
      {open && <MediaLightbox media={open.thumb} title={open.title} onClose={() => setOpen(null)} />}
    </CreativeShell>
  );
}
