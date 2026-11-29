// Brand kit — the brand book, made usable: palette (HEX / RGB / CMYK / Pantone to copy), typefaces, logo rules, the
// atom element, taglines, and the brand book's pages (29 Nov 2026).
import { useEffect, useState } from 'react';
import { Copy, Check, ExternalLink, BookOpen, X, ChevronLeft, ChevronRight, Download, Quote } from 'lucide-react';
import { hexToRgb, inkOn, pageUrl, fileUrl } from './model';

const display = { fontFamily: '"Sofia Sans Extra Condensed", sans-serif' };

export function useCopy() {
  const [done, setDone] = useState(null);
  const copy = (text, key = text) => navigator.clipboard?.writeText(text).then(() => { setDone(key); setTimeout(() => setDone(d => (d === key ? null : d)), 1300); }).catch(() => {});
  return [done, copy];
}

/** The atom: two circles and a ring — the brand's graphic support element. */
export function Atom({ size = 160, color = '#030b2e', className = '', style }) {
  return (
    <svg viewBox="0 0 200 160" width={size} height={size * 0.8} className={className} style={style} aria-hidden="true">
      <circle cx="78" cy="88" r="52" fill="none" stroke={color} strokeWidth="16" />
      <circle cx="134" cy="50" r="34" fill={color} />
      <circle cx="40" cy="128" r="14" fill={color} />
    </svg>
  );
}

export function SectionTitle({ eyebrow, title, right }) {
  return (
    <div className="flex flex-wrap items-end gap-3 mb-4">
      <div className="min-w-0">
        {eyebrow && <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#0808f8]">{eyebrow}</div>}
        <h2 className="font-black uppercase leading-none text-[28px] text-[#030b2e] dark:text-white mt-0.5" style={display}>{title}</h2>
      </div>
      <span className="flex-1" />
      {right}
    </div>
  );
}

function Swatch({ c, big }) {
  const [done, copy] = useCopy();
  const rgb = hexToRgb(c.hex);
  const { ink, ratio, grade } = inkOn(c.hex);
  const rows = [['HEX', c.hex.toUpperCase()], ['RGB', rgb.join(' ')], c.cmyk && ['CMYK', c.cmyk], c.pantone && ['Pantone', c.pantone.replace(/^PANTONE\s*/i, '')]].filter(Boolean);
  return (
    <div className="rounded-3xl overflow-hidden border border-gray-200 bg-white flex flex-col">
      <button type="button" onClick={() => copy(c.hex.toUpperCase(), 'hex')} className={`relative ${big ? 'h-44' : 'h-32'} text-left p-4 flex flex-col justify-between outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0808f8]`} style={{ background: c.hex, color: ink }} aria-label={`Copy ${c.name} ${c.hex}`}>
        <span className="font-black uppercase text-[26px] leading-none" style={display}>{c.name}</span>
        <span className="flex items-center justify-between text-[12px] font-semibold opacity-90">
          <span>{done === 'hex' ? 'Copied' : 'Click to copy HEX'}</span>
          <span title={`Contrast ${ratio.toFixed(1)}:1 with ${ink === '#ffffff' ? 'white' : 'Dark Blue'} text`}>{ink === '#ffffff' ? 'White' : 'Dark Blue'} text · {grade}</span>
        </span>
      </button>
      <div className="p-3 flex flex-col">
        {rows.map(([k, v]) => (
          <button key={k} type="button" onClick={() => copy(v, k)} className="group flex items-center gap-2 text-left px-1.5 py-1 rounded-lg hover:bg-gray-50">
            <span className="w-[58px] text-[11px] font-bold uppercase tracking-[0.1em] text-gray-400">{k}</span>
            <span className="flex-1 font-mono text-[12.5px] text-[#030b2e]">{v}</span>
            {done === k ? <Check size={13} className="text-emerald-600" /> : <Copy size={12} className="text-gray-300 group-hover:text-[#0808f8]" />}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Palette({ palette, compact = false }) {
  const [done, copy] = useCopy();
  const primary = palette.filter(c => c.role === 'primary');
  const rest = palette.filter(c => c.role !== 'primary');
  const css = palette.map(c => `--particle-${c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}: ${c.hex};`).join('\n');
  if (compact) {
    return (
      <div className="flex rounded-2xl overflow-hidden h-20 border border-gray-200">
        {palette.map(c => (
          <button key={c.hex} type="button" onClick={() => copy(c.hex.toUpperCase())} title={`${c.name} · ${c.hex} — click to copy`} aria-label={`Copy ${c.name} ${c.hex}`}
            className="group/sw flex-1 min-w-0 flex items-end justify-center pb-2 text-[10px] font-bold uppercase outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white" style={{ background: c.hex, color: inkOn(c.hex).ink }}>
            <span className={`truncate transition-opacity ${done === c.hex.toUpperCase() ? 'opacity-100' : 'opacity-0 group-hover/sw:opacity-100 group-focus-visible/sw:opacity-100'}`}>{done === c.hex.toUpperCase() ? '✓' : c.hex.slice(1)}</span>
          </button>
        ))}
      </div>
    );
  }
  return (
    <div>
      <SectionTitle eyebrow="02 · Colour" title="Colour palette" right={
        <button type="button" onClick={() => copy(css, 'css')} className="flex items-center gap-1.5 text-[12.5px] font-semibold px-3 py-1.5 rounded-xl border border-gray-200 bg-white hover:border-gray-400">
          {done === 'css' ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />} Copy as CSS variables
        </button>} />
      {primary.length > 0 && <div className="text-[12px] font-bold uppercase tracking-[0.14em] text-gray-400 mb-2">Primary</div>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 mb-5">{primary.map(c => <Swatch key={c.hex} c={c} big />)}</div>
      {rest.length > 0 && <div className="text-[12px] font-bold uppercase tracking-[0.14em] text-gray-400 mb-2">Secondary</div>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{rest.map(c => <Swatch key={c.hex} c={c} />)}</div>
    </div>
  );
}

/** Loads Google Fonts families on demand (Roboto for the digital typeface). */
function useGoogleFont(name) {
  useEffect(() => {
    if (!name || !/^[A-Za-z0-9 ]+$/.test(name)) return;
    const id = `gf-${name.replace(/\s+/g, '-')}`;
    if (document.getElementById(id)) return;
    const l = document.createElement('link');
    l.id = id;
    l.rel = 'stylesheet';
    l.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(name).replace(/%20/g, '+')}:wght@100;300;400;500;700;900&display=swap`;
    document.head.appendChild(l);
  }, [name]);
}

function Typeface({ t, files, assets, onZip, fontFamilyFor }) {
  const google = /fonts\.google\.com/.test(t.link || '');
  useGoogleFont(google ? t.name : null);
  const fam = fontFamilyFor(t.name);
  const family = fam ? `"${fam}"` : google ? `"${t.name}"` : '"Helvetica Neue", Helvetica, Arial, sans-serif';
  const weights = t.weights?.length ? t.weights : ['Regular', 'Bold'];
  const W = { thin: 100, light: 300, roman: 400, regular: 400, medium: 500, bold: 700, black: 900 };
  return (
    <div className="rounded-3xl border border-gray-200 bg-white p-6 flex flex-col gap-4 min-w-0">
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#0808f8]">{t.role}</div>
          <div className="text-[30px] leading-tight text-[#030b2e] mt-1 break-words" style={{ fontFamily: family, fontWeight: 700 }}>{t.name}</div>
        </div>
        {t.link && <a href={t.link} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-[12.5px] font-semibold px-3 py-1.5 rounded-xl bg-[#0808f8]/[0.06] text-[#0808f8] hover:bg-[#0808f8]/10">{google ? 'Google Fonts' : 'Get it'} <ExternalLink size={12} /></a>}
        {files.length > 0 && <button type="button" onClick={() => onZip(files, t.name)} className="flex items-center gap-1.5 text-[12.5px] font-semibold px-3 py-1.5 rounded-xl border border-gray-200 hover:border-gray-400"><Download size={13} /> Font files ({files.length})</button>}
      </div>
      <div className="text-[44px] leading-[1.05] text-[#030b2e] break-words" style={{ fontFamily: family, fontWeight: 400 }}>Science-Driven. Effortlessly Refined.</div>
      <div className="text-[15px] text-gray-500 break-words" style={{ fontFamily: family }}>ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789 !”#$%&amp;/()=¿?¡!</div>
      <div className="flex flex-wrap gap-x-5 gap-y-1">
        {weights.map(w => <span key={w} className="text-[17px] text-[#030b2e]" style={{ fontFamily: family, fontWeight: W[w.toLowerCase()] || 400 }}>{w}</span>)}
      </div>
      {t.usage && <div className="text-[13px] text-gray-600 border-t border-gray-100 pt-3">{t.usage}</div>}
      {!fam && !google && <div className="text-[12px] text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">A licensed font — shown here in a stand-in. Its files aren’t in the kit’s Dropbox folders yet; ask the studio.</div>}
    </div>
  );
}

export function Typefaces({ typefaces, families, assets, onZip }) {
  // A typeface whose files are in the kit renders in itself (the Regular / Roman / first style file)
  const [loaded, setLoaded] = useState({});
  const famFiles = (name) => families.find(f => f.family.toLowerCase().replace(/\s+/g, '') === name.toLowerCase().replace(/\s+/g, ''))?.styles.map(s => s.file) || [];
  useEffect(() => {
    if (typeof FontFace === 'undefined') return;
    for (const t of typefaces) {
      const files = famFiles(t.name);
      const reg = files.find(f => /regular|roman|book/i.test(f.font?.style || '')) || files[0];
      const url = reg && fileUrl(assets, reg, 'view');
      if (!url || reg.fx || loaded[t.name]) continue;
      const fam = `bk-tf-${reg.id}`;
      new FontFace(fam, `url("${url}")`).load().then((ff) => { document.fonts.add(ff); setLoaded(l => ({ ...l, [t.name]: fam })); }).catch(() => {});
    }
  }, [typefaces, families, assets]);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div>
      <SectionTitle eyebrow="03 · Typography" title="Typefaces" />
      <div className="grid gap-4 lg:grid-cols-2">
        {typefaces.map(t => <Typeface key={t.name} t={t} files={famFiles(t.name)} assets={assets} onZip={onZip} fontFamilyFor={(n) => loaded[n]} />)}
      </div>
    </div>
  );
}

/** Logo rules, each with a small drawing — and the real logo files when the kit has them. */
export function LogoRules({ rules, logoFor, assets }) {
  const positive = logoFor('primary', 'transparent') || logoFor('black', 'transparent');
  const negative = logoFor('white', 'transparent');
  const art = {
    'clear space': (
      <div className="relative h-full flex items-center justify-center">
        <div className="relative border-2 border-dashed border-[#0808f8]/40 px-9 py-6 rounded-md">
          {positive ? <img src={fileUrl(assets, positive, positive.ext === 'svg' ? 'view' : 'thumb')} alt="" className="h-7 object-contain" /> : <span className="font-semibold tracking-[0.35em] text-[#030b2e] text-[22px]">PARTICLE</span>}
          {['top-0 left-1/2 -translate-x-1/2 -translate-y-1/2', 'bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2', 'left-0 top-1/2 -translate-x-1/2 -translate-y-1/2', 'right-0 top-1/2 translate-x-1/2 -translate-y-1/2'].map(p => (
            <span key={p} className={`absolute ${p} text-[10px] font-black text-[#0808f8] bg-white px-1`}>X</span>
          ))}
        </div>
      </div>
    ),
    'minimum size': (
      <div className="h-full flex items-end justify-center gap-6 pb-2">
        <div className="text-center"><div className="font-semibold tracking-[0.3em] text-[#030b2e] text-[15px]">PARTICLE</div><div className="text-[10.5px] text-gray-500 mt-1">≥ 215 px</div></div>
        <div className="text-center"><div className="font-semibold tracking-[0.3em] text-[#030b2e] text-[10px]">PARTICLE</div><div className="text-[10.5px] text-gray-500 mt-1">≥ 45 mm</div></div>
      </div>
    ),
    'logo variations': (
      <div className="h-full grid grid-cols-3 gap-1.5 p-1">
        {[['#030b2e', negative, '#fff'], ['#ffffff', positive, '#030b2e'], ['#0808f8', negative, '#fff']].map(([bg, f, ink], k) => (
          <div key={k} className="rounded-lg flex items-center justify-center border border-gray-100 px-1.5" style={{ background: bg }}>
            {f ? <img src={fileUrl(assets, f, f.ext === 'svg' ? 'view' : 'thumb')} alt="" className="max-h-5 w-full object-contain" /> : <span className="text-[8px] tracking-[0.25em] font-semibold" style={{ color: ink }}>PARTICLE</span>}
          </div>
        ))}
      </div>
    ),
    'reduced logo': (
      <div className="h-full flex items-center justify-center gap-5">
        <span className="font-black text-[44px] text-[#030b2e] leading-none" style={{ fontFamily: 'Helvetica, Arial, sans-serif' }}>P</span>
        <span className="w-14 h-14 rounded-full bg-[#030b2e] text-white flex items-center justify-center font-black text-[30px]" style={{ fontFamily: 'Helvetica, Arial, sans-serif' }}>P</span>
      </div>
    ),
    'graphic element': <div className="h-full flex items-center justify-center"><Atom size={92} /></div>,
    'visual world': <div className="h-full rounded-xl" style={{ background: 'radial-gradient(circle at 30% 40%, #6fcfeb 0 14%, transparent 15%), radial-gradient(circle at 68% 62%, #0808f8 0 20%, transparent 21%), radial-gradient(circle at 55% 25%, #c19ade 0 8%, transparent 9%), linear-gradient(140deg, #e9efff, #cfe0ff)' }} />,
  };
  return (
    <div>
      <SectionTitle eyebrow="01 · Logotype" title="Using the logo" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {rules.map(r => (
          <div key={r.title} className="rounded-3xl border border-gray-200 bg-white overflow-hidden flex flex-col">
            <div className="h-[120px] bg-[#f4f5f8] p-3">{art[r.title.toLowerCase()] || <div className="h-full flex items-center justify-center"><Atom size={70} color="#b7b7b7" /></div>}</div>
            <div className="p-4">
              <div className="font-bold text-[14px] text-[#030b2e]">{r.title}</div>
              <div className="text-[13px] text-gray-600 mt-1 leading-snug">{r.text}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Taglines({ taglines }) {
  const [done, copy] = useCopy();
  if (!taglines?.length) return null;
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {taglines.map(t => (
        <button key={t} type="button" onClick={() => copy(t)} className="group text-left rounded-3xl p-6 text-white relative overflow-hidden" style={{ background: 'linear-gradient(150deg,#030b2e,#0a1a7a 60%,#0808f8)' }}>
          <Quote size={22} className="text-[#6fcfeb] mb-3" />
          <div className="text-[26px] leading-[1.1] font-semibold pr-6">{t}</div>
          <div className="mt-3 text-[12px] text-white/60 flex items-center gap-1.5">{done === t ? <><Check size={13} /> Copied</> : <><Copy size={12} /> Click to copy</>}</div>
          <Atom size={130} color="rgba(255,255,255,.07)" className="absolute -right-6 -bottom-6" />
        </button>
      ))}
    </div>
  );
}

/** The brand book: its pages as thumbnails (a viewer on click), the link to the full PDF. */
export function BrandBook({ guide, assets, compact = false }) {
  const [open, setOpen] = useState(null);
  const bb = guide.brandbook || {};
  const n = assets?.pages || 0;
  useEffect(() => {
    if (open == null) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(null);
      else if (e.key === 'ArrowRight') setOpen(p => Math.min(n, p + 1));
      else if (e.key === 'ArrowLeft') setOpen(p => Math.max(1, p - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, n]);
  const pages = Array.from({ length: n }, (_, k) => k + 1);
  return (
    <div>
      {!compact && <SectionTitle eyebrow="The source" title="Brand book" right={bb.url && <a href={bb.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-[13px] font-bold px-4 py-2 rounded-xl text-white bg-[#0808f8] hover:bg-[#0606d0]"><BookOpen size={15} /> Open the full PDF</a>} />}
      {n > 0 ? (
        <div className={compact ? 'grid grid-cols-3 gap-2' : 'grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5'}>
          {(compact ? pages.slice(0, 3) : pages).map(p => (
            <button key={p} type="button" onClick={() => setOpen(p)} className="group relative aspect-[16/9] rounded-xl overflow-hidden border border-gray-200 bg-[#f4f5f8] outline-none focus-visible:ring-2 focus-visible:ring-[#0808f8]" aria-label={`Brand book page ${p}`}>
              <img src={pageUrl(assets, p)} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.04]" />
              {!compact && <span className="absolute left-1.5 bottom-1.5 text-[10.5px] font-bold px-1.5 py-0.5 rounded-md bg-black/55 text-white">{p}</span>}
            </button>
          ))}
        </div>
      ) : (
        <div className="rounded-3xl border border-dashed border-gray-200 p-6 text-[13px] text-gray-500 flex items-center gap-3"><BookOpen size={18} className="text-gray-400" /> {bb.url ? 'The brand book’s pages aren’t in the kit yet — open the full PDF.' : 'The brand book isn’t linked yet.'}</div>
      )}
      {open != null && (
        <div role="dialog" aria-modal="true" aria-label={`Brand book page ${open} of ${n}`} className="fixed inset-0 z-[80] bg-[#030b2e]/95 flex items-center justify-center p-4 sm:p-10" onClick={() => setOpen(null)}>
          <img src={pageUrl(assets, open)} alt={`Brand book page ${open}`} className="max-w-full max-h-full object-contain rounded-xl shadow-2xl" onClick={(e) => e.stopPropagation()} />
          <button type="button" onClick={() => setOpen(null)} aria-label="Close" className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"><X size={20} /></button>
          {open > 1 && <button type="button" onClick={(e) => { e.stopPropagation(); setOpen(open - 1); }} aria-label="Previous page" className="absolute left-3 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"><ChevronLeft size={22} /></button>}
          {open < n && <button type="button" onClick={(e) => { e.stopPropagation(); setOpen(open + 1); }} aria-label="Next page" className="absolute right-3 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"><ChevronRight size={22} /></button>}
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 text-[12px] font-semibold text-white/70">{open} / {n}{bb.url ? ' · ' : ''}{bb.url && <a href={bb.url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="underline">Open the full PDF</a>}</div>
        </div>
      )}
    </div>
  );
}
