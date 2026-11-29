// Brand kit — the asset browser: cards with real previews, grouped grid, viewer, selection bar (29 Nov 2026).
import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { Download, Check, X, ChevronLeft, ChevronRight, FileArchive, FileVideo, FileAudio, FileText, File as FileIcon, Box, Layers, Type, Image as ImageIcon, Loader2, ExternalLink, Copy, FolderOpen, Play, SquareStack } from 'lucide-react';
import { fileUrl, previewKind, fullImageOk, formatBytes, KIND_LABEL, EXT_TONE, autoBg, BG_CLASS, PLAYABLE, cssWeight } from './model';

const KIND_ICON = { video: FileVideo, audio: FileAudio, archive: FileArchive, doc: FileText, project: Layers, '3d': Box, font: Type, image: ImageIcon, vector: ImageIcon, pdf: FileText };

/** Loads a font file once (FontFace) → the family name to use in CSS, or null while loading / on failure. */
const fontCache = new Map();
export function useFontFace(url, key) {
  const [fam, setFam] = useState(() => (fontCache.get(key)?.ok ? fontCache.get(key).fam : null));
  useEffect(() => {
    if (!url || !key || typeof FontFace === 'undefined') return undefined;
    let alive = true;
    let hit = fontCache.get(key);
    if (!hit) {
      const name = `bk-${key}`;
      const p = new FontFace(name, `url("${url}")`).load().then((ff) => { document.fonts.add(ff); hit.ok = true; return name; }).catch(() => null);
      hit = { fam: name, ok: false, p };
      fontCache.set(key, hit);
    }
    hit.p.then((n) => { if (alive && n) setFam(n); });
    return () => { alive = false; };
  }, [url, key]);
  return fam;
}

function FileTile({ f, big = false }) {
  const Icon = KIND_ICON[f.kind] || FileIcon;
  const tone = EXT_TONE[f.ext] || '#7a7f99';
  return (
    <span className="absolute inset-0 flex flex-col items-center justify-center gap-2" style={{ background: `linear-gradient(150deg, ${tone}14, ${tone}05)` }}>
      <Icon size={big ? 56 : 30} strokeWidth={1.4} style={{ color: tone }} />
      <span className="text-[11px] font-black uppercase tracking-[0.14em] px-2 py-0.5 rounded-md text-white" style={{ background: tone }}>{f.ext || 'file'}</span>
    </span>
  );
}

export function FontSpecimen({ f, assets, big = false, text, px }) {
  const fam = useFontFace(fileUrl(assets, f, 'view'), f.id);
  const local = f.fx?.family;
  const { weight, italic } = cssWeight(f.font?.style || '');
  const family = fam ? `"${fam}"` : local ? `"${local}"` : 'inherit';
  return (
    <span className="absolute inset-0 flex flex-col items-center justify-center px-3 text-center text-[#030b2e]">
      <span className={`${big ? 'text-[96px]' : 'text-[46px]'} leading-none break-words max-w-full`} style={{ fontSize: px || undefined, fontFamily: family, fontWeight: local ? weight : undefined, fontStyle: local && italic ? 'italic' : undefined, opacity: fam || local ? 1 : 0.25 }}>{text || 'Aa'}</span>
      {!big && <span className="mt-2 text-[11px] text-gray-500 truncate max-w-full">{f.font?.family} · {f.font?.style}</span>}
    </span>
  );
}

/** The picture for a file at card size (thumb / the SVG itself / a font specimen / a video poster that plays on hover). */
export function Preview({ f, assets, bg, hover = false, big = false }) {
  const kind = previewKind(f);
  const [bad, setBad] = useState(false);
  const [playBad, setPlayBad] = useState(false);
  useEffect(() => { setBad(false); setPlayBad(false); }, [f.id]);
  if (kind === 'font') return <FontSpecimen f={f} assets={assets} big={big} />;
  const src = kind === 'svg' ? fileUrl(assets, f, 'view') : kind ? fileUrl(assets, f, 'thumb') : null;
  const contain = f.kind === 'vector' || bg === 'dark' || bg === 'checker' || f.ext === 'png' || f.ext === 'pdf';
  return (
    <>
      {src && !bad
        ? <img src={src} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setBad(true)}
            className={`absolute inset-0 w-full h-full ${contain ? 'object-contain p-[9%]' : 'object-cover'} transition-transform duration-500 group-hover:scale-[1.03]`} />
        : <FileTile f={f} big={big} />}
      {kind === 'video' && hover && !playBad && PLAYABLE.has(f.ext) && fileUrl(assets, f, 'view') && !f.fx && (
        <video src={fileUrl(assets, f, 'view')} muted loop playsInline autoPlay preload="auto" onError={() => setPlayBad(true)}
          className="absolute inset-0 w-full h-full object-cover bg-black" />
      )}
      {kind === 'video' && !hover && (
        <span className="absolute left-2.5 bottom-2.5 w-7 h-7 rounded-full bg-black/55 text-white flex items-center justify-center pointer-events-none"><Play size={12} fill="#fff" className="ml-[1px]" /></span>
      )}
    </>
  );
}

export function AssetCard({ f, assets, selected, selecting, onToggle, onOpen, bgMode, size, productColor }) {
  const [hover, setHover] = useState(false);
  const timer = useRef(null);
  const bg = bgMode === 'auto' ? autoBg(f) : bgMode;
  const enter = () => { clearTimeout(timer.current); timer.current = setTimeout(() => setHover(true), 280); };
  const leave = () => { clearTimeout(timer.current); setHover(false); };
  useEffect(() => () => clearTimeout(timer.current), []);
  const dl = fileUrl(assets, f, 'download');
  return (
    <div role="listitem" className={`group relative rounded-2xl border bg-white overflow-hidden transition-shadow ${selected ? 'border-[#0808f8] ring-2 ring-[#0808f8]/40 shadow-md' : 'border-gray-200 hover:shadow-md hover:border-gray-300'}`}
      onMouseEnter={enter} onMouseLeave={leave}>
      <button type="button" onClick={(e) => (selecting || e.metaKey || e.ctrlKey || e.shiftKey ? onToggle(f, e) : onOpen(f))}
        className={`relative block w-full ${size === 'l' ? 'aspect-[4/3]' : 'aspect-square'} ${BG_CLASS[bg] || BG_CLASS.light} overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0808f8]`}
        aria-label={`${selecting ? (selected ? 'Unselect' : 'Select') : 'Preview'} ${f.name}`}>
        <Preview f={f} assets={assets} bg={bg} hover={hover} />
      </button>
      <label className={`absolute top-2 left-2 w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer transition-opacity ${selected ? 'bg-[#0808f8] text-white opacity-100' : 'bg-white/90 text-transparent border border-gray-300 shadow-sm opacity-0 group-hover:opacity-100 focus-within:opacity-100'} ${selecting ? 'opacity-100' : ''}`}>
        <input type="checkbox" className="sr-only" checked={selected} onChange={(e) => onToggle(f, e.nativeEvent)} aria-label={`Select ${f.name}`} />
        <Check size={15} strokeWidth={3} />
      </label>
      {dl && (
        <a href={dl} download={f.name} onClick={(e) => e.stopPropagation()} aria-label={`Download ${f.name}`} title="Download"
          className="absolute top-2 right-2 w-8 h-8 rounded-lg bg-white/90 border border-gray-200 shadow-sm flex items-center justify-center text-[#030b2e] opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-white">
          <Download size={15} />
        </a>
      )}
      <div className="px-2.5 pt-2 pb-2.5">
        <div className="text-[12.5px] font-semibold text-[#030b2e] dark:text-white leading-snug line-clamp-2 break-words" title={f.name}>{f.name.replace(/\.[^.]+$/, '')}</div>
        <div className="mt-1 flex items-center gap-1.5 text-[11px] text-gray-500 min-w-0">
          <span className="font-bold uppercase" style={{ color: EXT_TONE[f.ext] || '#7a7f99' }}>{f.ext}</span>
          <span>·</span><span className="flex-none">{formatBytes(f.size)}</span>
          {f.product && <><span>·</span><span className="inline-block w-1.5 h-1.5 rounded-full flex-none" style={{ background: productColor || '#b7b7b7' }} /><span className="truncate">{f.product}</span></>}
        </div>
        {size !== 's' && f.tags?.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1">{f.tags.slice(0, 3).map(t => <span key={t} className="text-[10.5px] font-semibold px-1.5 py-0.5 rounded-md bg-gray-100 text-gray-600">{t}</span>)}</div>
        )}
      </div>
    </div>
  );
}

/** Renders a long list a page at a time as you scroll. */
function useIncremental(list, step = 96) {
  const [n, setN] = useState(step);
  const ref = useRef(null);
  useEffect(() => { setN(step); }, [list, step]);
  useEffect(() => {
    const el = ref.current;
    if (!el || n >= list.length) return undefined;
    const io = new IntersectionObserver((es) => { if (es.some(e => e.isIntersecting)) setN(v => v + step); }, { rootMargin: '800px' });
    io.observe(el);
    return () => io.disconnect();
  }, [n, list.length, step]);
  return [list.slice(0, n), ref, n < list.length];
}

const GRID = { s: 'grid-cols-3 sm:grid-cols-4 md:grid-cols-6 xl:grid-cols-8', m: 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6', l: 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4' };

/** The grid, grouped by folder (or flat when sorted otherwise). */
export function AssetGrid({ files, assets, grouped, selected, onToggle, onToggleMany, onOpen, onZip, bgMode, size, productColors, groupOf }) {
  const groups = useMemo(() => {
    if (!grouped) return [['', files]];
    const m = new Map();
    for (const f of files) { const k = (groupOf ? groupOf(f) : f.group) || 'Top folder'; if (!m.has(k)) m.set(k, []); m.get(k).push(f); }
    return [...m.entries()];
  }, [files, grouped, groupOf]);
  const flat = useMemo(() => groups.flatMap(([g, list]) => list.map(f => [g, f])), [groups]);
  const [shown, sentinel, more] = useIncremental(flat);
  const selecting = selected.size > 0;
  const blocks = [];
  let cur = null;
  for (const [g, f] of shown) {
    if (!cur || cur.g !== g) { cur = { g, list: [] }; blocks.push(cur); }
    cur.list.push(f);
  }
  return (
    <div>
      {blocks.map(({ g, list }) => {
        const all = groups.find(x => x[0] === g)?.[1] || list;
        const allOn = all.every(f => selected.has(f.id));
        return (
          <section key={g || 'all'} className="mb-7" aria-label={g || 'Files'}>
            {grouped && (
              <div className="flex flex-wrap items-center gap-2 mb-2.5">
                <h3 className="text-[13.5px] font-bold text-[#030b2e] dark:text-white flex items-center gap-1.5 min-w-0"><FolderOpen size={14} className="text-[#0808f8] flex-none" /><span className="truncate">{g}</span></h3>
                <span className="text-[12px] text-gray-400 font-semibold">{all.length}</span>
                <span className="flex-1" />
                <button type="button" onClick={() => onToggleMany(all, !allOn)} className="text-[12px] font-semibold text-gray-500 hover:text-[#0808f8] px-2 py-1 rounded-lg hover:bg-gray-100">{allOn ? 'Unselect folder' : 'Select folder'}</button>
                {all.length > 1 && <button type="button" onClick={() => onZip(all, g.split(' › ').pop())} className="text-[12px] font-semibold text-gray-500 hover:text-[#0808f8] px-2 py-1 rounded-lg hover:bg-gray-100 flex items-center gap-1"><FileArchive size={13} /> Download folder</button>}
              </div>
            )}
            <div role="list" className={`grid gap-3 ${GRID[size] || GRID.m}`}>
              {list.map(f => <AssetCard key={f.id} f={f} assets={assets} selected={selected.has(f.id)} selecting={selecting} onToggle={onToggle} onOpen={onOpen} bgMode={bgMode} size={size} productColor={productColors.get(f.product)} />)}
            </div>
          </section>
        );
      })}
      {more && <div ref={sentinel} className="py-8 text-center text-gray-400"><Loader2 className="inline animate-spin" size={18} /></div>}
    </div>
  );
}

/** Full-screen viewer: the real file (image / video / SVG / PDF / font / audio), details, download, ← → through the list. */
export function AssetViewer({ f, list, assets, onClose, onMove, selected, onToggle, sourceOf }) {
  const i = list.findIndex(x => x.id === f.id);
  const [bg, setBg] = useState(autoBg(f));
  const [fullOk, setFullOk] = useState(false);
  const [sample, setSample] = useState('Science-Driven. Effortlessly Refined.');
  const [copied, setCopied] = useState(false);
  const closeRef = useRef(null);
  useEffect(() => { setBg(autoBg(f)); setFullOk(false); }, [f]);
  useEffect(() => {
    const prev = document.activeElement;
    closeRef.current?.focus();
    return () => prev?.focus?.();
  }, []);
  useEffect(() => {
    const onKey = (e) => {
      if (e.target?.tagName === 'INPUT' || e.target?.tagName === 'TEXTAREA') return;
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight' && i < list.length - 1) onMove(list[i + 1]);
      else if (e.key === 'ArrowLeft' && i > 0) onMove(list[i - 1]);
      else if (e.key === ' ') { e.preventDefault(); onToggle(f, e); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [i, list, onClose, onMove, onToggle, f]);
  const kind = previewKind(f);
  const view = fileUrl(assets, f, 'view');
  const thumb = fileUrl(assets, f, 'thumb');
  const dl = fileUrl(assets, f, 'download');
  const src = sourceOf(f.src);
  const copyName = () => navigator.clipboard?.writeText(f.name).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200); }).catch(() => {});
  let body;
  if (kind === 'font') {
    body = (
      <div className="w-full max-w-[900px] bg-white rounded-3xl p-8 relative min-h-[360px]">
        <input value={sample} onChange={(e) => setSample(e.target.value)} aria-label="Sample text" className="w-full text-[13px] px-3 py-2 rounded-xl border border-gray-200 mb-6 outline-none focus:border-[#0808f8]" />
        <div className="relative h-[220px]"><FontSpecimen f={f} assets={assets} big px={sample.length > 18 ? 52 : 88} text={sample || 'Aa'} /></div>
        <div className="relative h-[90px] mt-4"><FontSpecimen f={f} assets={assets} big px={26} text="ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789" /></div>
      </div>
    );
  } else if (f.kind === 'video') {
    body = PLAYABLE.has(f.ext) && view && !f.fx
      ? <video key={f.id} src={view} poster={thumb || undefined} controls autoPlay playsInline className="max-w-full max-h-full rounded-xl bg-black shadow-2xl" />
      : <div className="relative w-[min(80vw,720px)] aspect-video rounded-2xl overflow-hidden"><Preview f={f} assets={assets} bg="dark" big /></div>;
  } else if (f.kind === 'audio' && view) {
    body = <audio src={view} controls autoPlay className="w-[min(80vw,520px)]" />;
  } else if (f.ext === 'pdf' && view && !f.fx) {
    body = <iframe title={f.name} src={view} className="w-[min(92vw,1100px)] h-full rounded-xl bg-white" />;
  } else if (kind) {
    const full = fullImageOk(f) ? view : null;
    body = (
      <div className={`relative w-full h-full flex items-center justify-center rounded-2xl ${BG_CLASS[bg]}`}>
        {thumb && kind !== 'svg' && !fullOk && <img src={thumb} alt="" className="max-w-full max-h-full object-contain p-6" />}
        {(full || kind === 'svg') && <img src={kind === 'svg' ? view : full} alt={f.name} onLoad={() => setFullOk(true)} className={`max-w-full max-h-full object-contain p-6 ${fullOk || kind === 'svg' ? '' : 'absolute opacity-0'}`} />}
      </div>
    );
  } else {
    body = (
      <div className="relative w-[min(80vw,520px)] aspect-[4/3] rounded-3xl overflow-hidden bg-white">
        <FileTile f={f} big />
        <div className="absolute inset-x-0 bottom-0 p-4 text-center text-[13px] text-gray-500">No preview for .{f.ext} files — download it to open in its app.</div>
      </div>
    );
  }
  return (
    <div role="dialog" aria-modal="true" aria-label={f.name} className="fixed inset-0 z-[80] bg-[#030b2e]/95 backdrop-blur-sm flex flex-col lg:flex-row" onClick={onClose}>
      <div className="relative flex-1 min-h-0 flex items-center justify-center p-4 sm:p-8" onClick={(e) => e.stopPropagation()}>
        {body}
        {i > 0 && <button type="button" onClick={() => onMove(list[i - 1])} aria-label="Previous file" className="absolute left-2 sm:left-4 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"><ChevronLeft size={22} /></button>}
        {i < list.length - 1 && <button type="button" onClick={() => onMove(list[i + 1])} aria-label="Next file" className="absolute right-2 sm:right-4 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"><ChevronRight size={22} /></button>}
      </div>
      <aside className="lg:w-[340px] flex-none bg-white lg:h-full overflow-y-auto p-5 flex flex-col gap-4 max-h-[46vh] lg:max-h-none" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#0808f8]">{i + 1} / {list.length}</div>
            <h2 className="text-[16px] font-bold text-[#030b2e] leading-snug break-words mt-0.5">{f.name}</h2>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className="w-9 h-9 rounded-xl hover:bg-gray-100 flex items-center justify-center text-gray-500 flex-none"><X size={18} /></button>
        </div>
        <div className="flex flex-col gap-2">
          {dl ? <a href={dl} download={f.name} className="flex items-center justify-center gap-2 text-[14px] font-bold px-4 py-2.5 rounded-xl text-white bg-[#0808f8] hover:bg-[#0606d0]"><Download size={16} /> Download · {formatBytes(f.size)}</a>
            : <button type="button" disabled className="flex items-center justify-center gap-2 text-[14px] font-bold px-4 py-2.5 rounded-xl text-white bg-[#0808f8]/40 cursor-not-allowed" title="Demo data — downloads work on the live site"><Download size={16} /> Download · {formatBytes(f.size)} (live site)</button>}
          <button type="button" onClick={(e) => onToggle(f, e)} className={`flex items-center justify-center gap-2 text-[13px] font-semibold px-4 py-2 rounded-xl border ${selected ? 'border-[#0808f8] text-[#0808f8] bg-[#0808f8]/[0.06]' : 'border-gray-200 text-[#030b2e] hover:border-gray-400'}`}>
            {selected ? <><Check size={15} /> In your selection</> : <><SquareStack size={15} /> Add to selection</>}
          </button>
        </div>
        {(f.kind === 'image' || f.kind === 'vector') && (
          <div>
            <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-gray-400 mb-1.5">Background</div>
            <div className="flex gap-1.5" role="radiogroup" aria-label="Preview background">
              {[['checker', 'Transparent'], ['light', 'Light'], ['dark', 'Dark Blue'], ['blue', 'Soft Blue']].map(([k, l]) => (
                <button key={k} type="button" role="radio" aria-checked={bg === k} onClick={() => setBg(k)} title={l} aria-label={l}
                  className={`w-9 h-9 rounded-lg border-2 ${BG_CLASS[k]} ${bg === k ? 'border-[#0808f8]' : 'border-gray-200'}`} />
              ))}
            </div>
          </div>
        )}
        <dl className="grid grid-cols-[88px_1fr] gap-x-3 gap-y-1.5 text-[12.5px]">
          <dt className="text-gray-400">Type</dt><dd className="text-[#030b2e]">{KIND_LABEL[f.kind]} · <span className="uppercase font-semibold">{f.ext}</span></dd>
          <dt className="text-gray-400">Size</dt><dd className="text-[#030b2e]">{formatBytes(f.size)}</dd>
          {f.modified && <><dt className="text-gray-400">Updated</dt><dd className="text-[#030b2e]">{new Date(f.modified).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</dd></>}
          {f.product && <><dt className="text-gray-400">Product</dt><dd className="text-[#030b2e]">{f.product}</dd></>}
          {f.font && <><dt className="text-gray-400">Font</dt><dd className="text-[#030b2e]">{f.font.family} · {f.font.style}</dd></>}
          <dt className="text-gray-400">Folder</dt><dd className="text-[#030b2e] break-words">{[src?.title, f.group].filter(Boolean).join(' › ') || '—'}</dd>
          {f.tags?.length > 0 && <><dt className="text-gray-400">Tags</dt><dd className="flex flex-wrap gap-1">{f.tags.map(t => <span key={t} className="text-[11px] font-semibold px-1.5 py-0.5 rounded-md bg-gray-100 text-gray-600">{t}</span>)}</dd></>}
        </dl>
        <div className="flex flex-col gap-1.5 mt-auto pt-2">
          <button type="button" onClick={copyName} className="flex items-center gap-2 text-[12.5px] font-semibold text-gray-600 hover:text-[#0808f8]">{copied ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />} Copy the file name</button>
          {src?.url && <a href={src.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-[12.5px] font-semibold text-gray-600 hover:text-[#0808f8]"><ExternalLink size={14} /> Open “{src.title}” in Dropbox</a>}
          <div className="text-[11px] text-gray-400 mt-1">← → to move · Space to select · Esc to close</div>
        </div>
      </aside>
    </div>
  );
}

/** The bar that appears once files are picked: count, size, one .zip. */
export function SelectionBar({ files, onZip, onClear, onSelectAll, shownCount, busy }) {
  const size = files.reduce((s, f) => s + (f.size || 0), 0);
  const tooMany = files.length > 500 || size > 3.5 * 1024 ** 3;
  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[70] w-[calc(100%-24px)] max-w-[720px]" role="region" aria-label="Selected files">
      <div className="flex flex-wrap items-center gap-2 sm:gap-3 rounded-2xl bg-[#030b2e] text-white px-4 py-3 shadow-[0_18px_50px_rgba(3,11,46,.45)]">
        <div className="min-w-0">
          <div className="text-[14px] font-bold">{files.length} selected <span className="text-white/60 font-semibold">· {formatBytes(size)}</span></div>
          <div className="text-[11px] text-white/55 hidden sm:block">{tooMany ? 'Up to 500 files / 3.5 GB in one download' : 'Click cards to add more · Shift-click for a range'}</div>
        </div>
        <span className="flex-1" />
        {shownCount > files.length && <button type="button" onClick={onSelectAll} className="text-[12.5px] font-semibold px-3 py-2 rounded-xl hover:bg-white/10">Select all {shownCount}</button>}
        <button type="button" onClick={onClear} className="text-[12.5px] font-semibold px-3 py-2 rounded-xl hover:bg-white/10">Clear</button>
        <button type="button" onClick={onZip} disabled={busy || tooMany} className="flex items-center gap-2 text-[13.5px] font-bold px-4 py-2 rounded-xl bg-[#0808f8] hover:bg-[#2a2aff] disabled:opacity-50">
          {busy ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />} {files.length === 1 ? 'Download' : 'Download .zip'}
        </button>
      </div>
    </div>
  );
}

/** Shift-click range selection over the visible list. */
export function useSelection(visible) {
  const [selected, setSelected] = useState(() => new Set());
  const last = useRef(null);
  const toggle = useCallback((f, e) => {
    const from = last.current;          // read now — the updater below runs later, after last.current moves on
    const shift = !!e?.shiftKey;
    setSelected((prev) => {
      const next = new Set(prev);
      if (shift && from) {
        const a = visible.findIndex(x => x.id === from);
        const b = visible.findIndex(x => x.id === f.id);
        if (a >= 0 && b >= 0) {
          const [lo, hi] = a < b ? [a, b] : [b, a];
          for (let k = lo; k <= hi; k++) next.add(visible[k].id);
          return next;
        }
      }
      if (next.has(f.id)) next.delete(f.id); else next.add(f.id);
      return next;
    });
    last.current = f.id;
  }, [visible]);
  const toggleMany = useCallback((list, on) => setSelected((prev) => {
    const next = new Set(prev);
    for (const f of list) { if (on) next.add(f.id); else next.delete(f.id); }
    return next;
  }), []);
  const clear = useCallback(() => setSelected(new Set()), []);
  return { selected, toggle, toggleMany, clear };
}
