// Brand kit (Tomer, 29 Nov 2026: "fill the brand kit from the Dropbox folders … take all of the assets and redesign the
// brand kit page to be more accessible and nice to use with search, tabs, previews, multiple downloads").
// Every file under the kit's Dropbox links (logos, 3D renders, motion templates, backgrounds, fonts) with real previews,
// one search across everything, tabs, filters, select-and-download as one .zip — plus the brand book made usable
// (colour codes to copy, typefaces, logo rules, its pages) and Captain Caption's copy rules.
// Everyone reads it; the studio (Editor / Admin) manages the folders and the guidelines ("Manage the kit").
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Loader2, Search, X, Settings2, RefreshCw, SpellCheck, ExternalLink, FolderOpen, Download, ArrowRight, Sparkles, LayoutGrid, Grid3x3, Square, SunMedium, Moon, Grid2x2, Image as ImageIcon, Package, Clapperboard, Type, BookOpen, Layers, AlertTriangle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { studioApi } from '../../lib/studioService';
import { meApi } from '../../lib/meService';
import { TABS, FILE_TABS, tabOf, matcher, previewKind, fileUrl, formatBytes, fontFamilies, ago, EXT_TONE } from '../../components/brandkit/model';
import { AssetGrid, AssetViewer, SelectionBar, useSelection, Preview } from '../../components/brandkit/Assets';
import { Palette, Typefaces, LogoRules, Taglines, BrandBook, Atom, SectionTitle } from '../../components/brandkit/Guidelines';
import FontsPanel from '../../components/brandkit/Fonts';
import Manage from '../../components/brandkit/Manage';

const display = { fontFamily: '"Sofia Sans Extra Condensed", sans-serif' };
const TAB_ICON = { overview: Sparkles, logos: Layers, products: Package, motion: Clapperboard, backgrounds: ImageIcon, fonts: Type, guidelines: BookOpen, copy: SpellCheck, all: FolderOpen };
const store = {
  get: (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

function Chip({ on, onClick, children, count, dot }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on}
      className={`flex items-center gap-1.5 text-[12.5px] font-semibold px-3 py-1.5 rounded-full border transition-colors whitespace-nowrap ${on ? 'bg-[#030b2e] text-white border-[#030b2e]' : 'bg-white text-gray-600 border-gray-200 hover:border-gray-400'}`}>
      {dot && <span className="w-2 h-2 rounded-full flex-none" style={{ background: dot }} />}
      {children}{count != null && <span className={on ? 'text-white/60' : 'text-gray-400'}>{count}</span>}
    </button>
  );
}

function Seg({ value, onChange, options, label }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex items-center rounded-xl border border-gray-200 bg-white p-0.5">
      {options.map(([v, l, Icon]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)} title={l} aria-label={l}
          className={`flex items-center gap-1 text-[12px] font-semibold px-2.5 py-1.5 rounded-[10px] ${value === v ? 'bg-[#0808f8] text-white' : 'text-gray-500 hover:text-[#030b2e]'}`}>
          {Icon ? <Icon size={14} /> : l}
        </button>
      ))}
    </div>
  );
}

function CopyRules({ copy, q }) {
  const m = q.trim().toLowerCase();
  const hit = (t) => !m || String(t).toLowerCase().includes(m);
  const terms = copy.terms.filter(t => hit(t.text));
  const rulesBy = new Map();
  for (const r of copy.rules) if (hit(r.text) || hit(r.brand || '')) { const k = r.brand || 'Every brand'; if (!rulesBy.has(k)) rulesBy.set(k, []); rulesBy.get(k).push(r.text); }
  const groups = [...rulesBy.entries()].sort((a, b) => (a[0] === 'Every brand' ? -1 : b[0] === 'Every brand' ? 1 : a[0].localeCompare(b[0])));
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
      <section className="rounded-3xl p-6 text-white" style={{ background: 'linear-gradient(160deg,#030b2e,#0a1a7a)' }}>
        <h2 className="font-bold text-[16px] mb-1 flex items-center gap-2"><SpellCheck size={17} className="text-[#8c93ff]" /> What Captain Caption checks</h2>
        <p className="text-[12.5px] text-white/60 mb-5">Every caption and on-screen line is checked against these before it ships.</p>
        {terms.length > 0 && (
          <>
            <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#8c93ff] mb-2">Spell them exactly</div>
            <div className="flex flex-wrap gap-1.5 mb-5">{terms.map((t, i) => <span key={i} className="text-[13px] font-semibold px-2.5 py-1 rounded-full bg-white/10" title={t.brand || ''}>{t.text}</span>)}</div>
          </>
        )}
        {groups.map(([brand, list]) => (
          <div key={brand} className="mb-4">
            <div className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#8c93ff] mb-1.5">{brand}</div>
            <ul className="flex flex-col gap-1.5">{list.slice(0, 60).map((t, i) => <li key={i} className="text-[13px] text-white/85 leading-snug pl-3 relative"><span className="absolute left-0 top-[8px] w-1 h-1 rounded-full bg-[#8c93ff]" />{t}</li>)}</ul>
          </div>
        ))}
        {!terms.length && !groups.length && <div className="text-[13px] text-white/60">{m ? 'No copy rule matches your search.' : 'Captain Caption hasn’t learned any rules yet.'}</div>}
      </section>
      {copy.brands.length > 0 && (
        <section className="rounded-3xl bg-white border border-gray-200 p-5 self-start">
          <h2 className="font-bold text-[15px] text-[#030b2e] dark:text-white mb-3">The brands</h2>
          <div className="flex flex-col gap-3">
            {copy.brands.map(b => (
              <div key={b.name}>
                <div className="font-bold text-[13.5px] text-[#030b2e] dark:text-white">{b.name}{b.site ? <span className="text-gray-400 font-normal"> · {b.site}</span> : null}</div>
                {b.about && <div className="text-[12.5px] text-gray-500 leading-snug">{b.about}</div>}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function ProductNotes({ e }) {
  if (!e || !(Object.keys(e.links || {}).length || e.notes || e.colors?.length)) return null;
  const L = { packshots: 'Packshots', logos: 'Logos', fonts_link: 'Fonts', figma: 'Figma library', guide: 'Brand guide' };
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-4 mb-5 flex flex-wrap items-center gap-2">
      {Object.entries(e.links || {}).map(([k, u]) => <a key={k} href={u} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-[12.5px] font-semibold px-3 py-1.5 rounded-xl bg-[#0808f8]/[0.06] text-[#0808f8] hover:bg-[#0808f8]/10">{L[k] || k} <ExternalLink size={11} /></a>)}
      {(e.colors || []).map(c => <span key={c.hex} className="flex items-center gap-1.5 text-[12px] font-semibold text-gray-600"><span className="w-4 h-4 rounded" style={{ background: c.hex }} />{c.name} <span className="font-mono text-gray-400">{c.hex}</span></span>)}
      {e.notes && <div className="basis-full text-[13px] text-gray-600 whitespace-pre-line">{e.notes}</div>}
    </div>
  );
}

export default function BrandKit() {
  const { isEditor, isAdmin, isCreative } = useAuth();
  const canEdit = (isEditor || isAdmin) && !isCreative;
  const [params, setParams] = useSearchParams();
  const tab = TABS.some(t => t.key === params.get('tab')) ? params.get('tab') : 'overview';
  const q = params.get('q') || '';
  const product = params.get('product') || '';
  const group = params.get('group') || '';
  const setParam = useCallback((patch) => setParams((p) => {
    const n = new URLSearchParams(p);
    for (const [k, v] of Object.entries(patch)) { if (v) n.set(k, v); else n.delete(k); }
    return n;
  }, { replace: true }), [setParams]);

  const [d, setD] = useState(null);
  const [a, setA] = useState(null);
  const [err, setErr] = useState(null);
  const [qDraft, setQDraft] = useState(q);
  const [exts, setExts] = useState([]);
  const [scope, setScope] = useState('ready');
  const [sort, setSort] = useState('folder');
  const [size, setSizeS] = useState(() => store.get('bk_size', 'm'));
  const [bgMode, setBgS] = useState(() => store.get('bk_bg', 'auto'));
  const [viewing, setViewing] = useState(null);
  const [manage, setManage] = useState(false);
  const [zipBusy, setZipBusy] = useState(false);
  const [toast, setToast] = useState(null);
  const searchRef = useRef(null);
  const setSize = (v) => { setSizeS(v); store.set('bk_size', v); };
  const setBg = (v) => { setBgS(v); store.set('bk_bg', v); };

  const loadAssets = useCallback(() => studioApi.brandAssets().then(setA).catch(e => setErr(e.message)), []);
  useEffect(() => {
    meApi.pageView('Brand kit');
    studioApi.brandKit().then(setD).catch(e => setErr(e.message));
    loadAssets();
  }, [loadAssets]);
  // While Dropbox is being read, keep the page live
  useEffect(() => {
    if (!a?.indexing) return undefined;
    const t = setTimeout(loadAssets, 5000);
    return () => clearTimeout(t);
  }, [a, loadAssets]);
  // Typing → the URL (debounced); "/" focuses the search
  useEffect(() => { const t = setTimeout(() => { if (qDraft !== q) setParam({ q: qDraft }); }, 220); return () => clearTimeout(t); }, [qDraft]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') && !e.target?.isContentEditable) { e.preventDefault(); searchRef.current?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => { setExts([]); }, [tab]);

  const guide = d?.kit?.guide || { palette: [], typefaces: [], rules: [], taglines: [], brandbook: {} };
  const copy = d?.copy || { terms: [], rules: [], brands: [] };
  const sectionById = useMemo(() => new Map((a?.sources || []).map(s => [s.id, s.section])), [a]);
  const sourceById = useMemo(() => new Map((a?.sources || []).map(s => [s.id, s])), [a]);
  const sectionOf = useCallback((id) => sectionById.get(id), [sectionById]);
  const sourceOf = useCallback((id) => sourceById.get(id), [sourceById]);
  const productColors = useMemo(() => new Map((d?.products || []).map(p => [p.name, p.color])), [d]);
  const files = useMemo(() => (a?.files || []).map(f => ({ ...f, _tab: tabOf(f, sectionOf) })), [a, sectionOf]);
  const byId = useMemo(() => new Map(files.map(f => [f.id, f])), [files]);
  const match = useMemo(() => matcher(q), [q]);
  const families = useMemo(() => fontFamilies(files), [files]);

  // Counts per tab for the current search (ready-to-use files unless "Everything")
  const counts = useMemo(() => {
    const c = {};
    for (const t of FILE_TABS) c[t] = 0;
    for (const f of files) {
      if (!match(f)) continue;
      if (scope === 'ready' && !f.ready && f.kind !== 'font') continue;
      c.all++;
      if (f._tab && c[f._tab] != null) c[f._tab]++;
    }
    return c;
  }, [files, match, scope]);

  const tabFiles = useMemo(() => (FILE_TABS.has(tab) ? files.filter(f => (tab === 'all' || f._tab === tab) && match(f)) : []), [files, tab, match]);
  // A file's folder label: a big link (many top folders, like the video team's library) shows its own folders; a small one
  // ("Biomella CTA" with 4x5 / 9x16, the logo folders) leads with the link's name. "All files" always says which link.
  const bigSources = useMemo(() => {
    const tops = new Map();
    for (const f of tabFiles) { const t = (f.group || '').split(' › ')[0]; if (!tops.has(f.src)) tops.set(f.src, new Set()); if (t) tops.get(f.src).add(t); }
    return new Set([...tops].filter(([, set]) => set.size > 2).map(([id]) => id));
  }, [tabFiles]);
  const groupOf = useCallback((f) => (tab !== 'all' && bigSources.has(f.src) ? f.group : [sourceById.get(f.src)?.title, f.group].filter(Boolean).join(' › ')), [tab, bigSources, sourceById]);
  const topGroup = useCallback((f) => (groupOf(f).split(' › ')[0] || 'Top folder'), [groupOf]);
  const scoped = useMemo(() => tabFiles.filter(f => scope === 'all' || f.ready || f.kind === 'font'), [tabFiles, scope]);
  const hiddenWorking = tabFiles.length - scoped.length;
  const productChips = useMemo(() => {
    const m = new Map();
    for (const f of scoped) if (f.product) m.set(f.product, (m.get(f.product) || 0) + 1);
    return [...m.entries()].sort((x, y) => y[1] - x[1]);
  }, [scoped]);
  const groupChips = useMemo(() => {
    const m = new Map();
    for (const f of scoped) { const g = topGroup(f); m.set(g, (m.get(g) || 0) + 1); }
    return [...m.entries()].sort((x, y) => y[1] - x[1]);
  }, [scoped, topGroup]);
  const extChips = useMemo(() => {
    const m = new Map();
    for (const f of scoped) m.set(f.ext, (m.get(f.ext) || 0) + 1);
    return [...m.entries()].sort((x, y) => y[1] - x[1]).slice(0, 10);
  }, [scoped]);
  const visible = useMemo(() => {
    let list = scoped;
    if (product) list = list.filter(f => f.product === product);
    if (group && tab !== 'products') list = list.filter(f => topGroup(f) === group);
    if (exts.length) list = list.filter(f => exts.includes(f.ext));
    const by = {
      folder: (x, y) => groupOf(x).localeCompare(groupOf(y)) || x.name.localeCompare(y.name, undefined, { numeric: true }),
      name: (x, y) => x.name.localeCompare(y.name, undefined, { numeric: true }),
      new: (x, y) => String(y.modified || '').localeCompare(String(x.modified || '')),
      size: (x, y) => (y.size || 0) - (x.size || 0),
    }[sort];
    return [...list].sort(by);
  }, [scoped, product, group, exts, sort, tab, groupOf, topGroup]);

  const { selected, toggle, toggleMany, clear } = useSelection(visible);
  const selectedFiles = useMemo(() => [...selected].map(id => byId.get(id)).filter(Boolean), [selected, byId]);

  const flash = (msg) => { setToast(msg); setTimeout(() => setToast(t => (t === msg ? null : t)), 4500); };
  const zip = useCallback(async (list, name) => {
    if (!list.length) return;
    if (list.length === 1) {
      const u = fileUrl(a, list[0], 'download');
      if (u) { const el = document.createElement('a'); el.href = u; el.download = list[0].name; document.body.appendChild(el); el.click(); el.remove(); }
      else flash('Downloads work on the live site.');
      return;
    }
    setZipBusy(true);
    try {
      const r = await studioApi.brandZip(list.map(f => f.id), name);
      if (r.url) {
        const el = document.createElement('a');
        el.href = r.url;
        document.body.appendChild(el); el.click(); el.remove();
        flash(`Your .zip is downloading — ${r.count} files, ${formatBytes(r.size)}`);
      } else flash(r.message || 'The .zip download works on the live site.');
    } catch (e) { flash(e.message); } finally { setZipBusy(false); }
  }, [a]);

  const logoFor = useCallback((colour, bg) => {
    const c = colour === 'primary' ? /primary colou?r -/ : new RegExp(`\\b${colour}\\b -`);
    const cands = files.filter(f => f._tab === 'logos' && (f.ext === 'svg' || f.ext === 'png') && c.test(f.name.toLowerCase()) && f.name.toLowerCase().includes(`${bg} background`));
    const score = (f) => (f.ext === 'svg' ? 3 : 0) + (/\blogo\b/i.test(f.name) ? 2 : 0) - (/symbol|gravit/i.test(f.name) ? 4 : 0);
    return cands.sort((x, y) => score(y) - score(x))[0] || null;
  }, [files]);

  const totalSize = (a?.sources || []).reduce((s, x) => s + (x.size || 0), 0);
  const lastRead = (a?.sources || []).map(s => s.indexed_at).filter(Boolean).sort().pop();
  const sourceErrors = (a?.sources || []).filter(s => s.error);
  const otherTabHits = q && FILE_TABS.has(tab) && !visible.length ? [...FILE_TABS].filter(t => t !== tab && t !== 'all' && counts[t] > 0) : [];

  const openTab = (t, extra = {}) => { setParam({ tab: t === 'overview' ? '' : t, product: '', group: '', ...extra }); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const onTabKey = (e, i) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const n = TABS[(i + (e.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length];
    openTab(n.key);
    setTimeout(() => document.getElementById(`bk-tab-${n.key}`)?.focus(), 0);
  };
  const tabCount = (t) => (FILE_TABS.has(t) ? (t === 'fonts' ? families.length : counts[t]) : t === 'copy' ? (copy.terms.length + copy.rules.length) || null : null);
  const reindex = () => studioApi.brandReindex().then(() => { flash('Reading the Dropbox folders again…'); setTimeout(loadAssets, 1500); }).catch(e => flash(e.message));

  const saveKit = async (kit) => {
    const r = await studioApi.saveBrandKit(kit);
    setD(r);
    setManage(false);
    setTimeout(loadAssets, 800);
    flash('Saved. New folders are being read from Dropbox.');
  };
  const recent = useMemo(() => files.filter(f => f.ready && f.kind !== 'font' && previewKind(f)).sort((x, y) => String(y.modified || '').localeCompare(String(x.modified || ''))).slice(0, 12), [files]);

  return (
    <div className="max-w-[1500px] mx-auto pb-28">
      {/* ── Hero: name, what's inside, one search for everything ── */}
      <div className="relative overflow-hidden rounded-[28px] text-white px-5 sm:px-8 pt-7 pb-6 mb-4" style={{ background: 'radial-gradient(120% 140% at 85% 0%, #0808f8 0%, #0a1a7a 38%, #030b2e 75%)' }}>
        <Atom size={300} color="rgba(255,255,255,.06)" className="absolute -right-10 -top-6 pointer-events-none" />
        <div className="relative flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1 basis-[300px]">
            <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#6fcfeb]">Brand kit</div>
            <h1 className="font-black uppercase leading-[0.9] text-[44px] sm:text-[64px] mt-1" style={display}>Particle brand kit</h1>
            <p className="hidden sm:block text-[14px] text-white/70 mt-2 max-w-[640px]">Logos, 3D renders, motion templates, backgrounds and fonts — straight from the studio’s Dropbox — plus the brand book’s colours, type and rules. Search, preview, download one file or a whole selection.</p>
          </div>
          {canEdit && (
            <div className="flex gap-2">
              <button type="button" onClick={reindex} className="flex items-center gap-1.5 text-[13px] font-semibold px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15"><RefreshCw size={14} className={a?.indexing ? 'animate-spin' : ''} /> Refresh</button>
              <button type="button" onClick={() => setManage(true)} disabled={!d} className="flex items-center gap-1.5 text-[13px] font-bold px-3.5 py-2 rounded-xl bg-white text-[#030b2e] hover:bg-white/90"><Settings2 size={14} /> Manage the kit</button>
            </div>
          )}
        </div>
        <div className="relative mt-5 flex flex-wrap items-center gap-3">
          <label className="relative flex-1 basis-[320px] max-w-[760px]">
            <span className="sr-only">Search the brand kit</span>
            <Search size={19} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
            <input ref={searchRef} value={qDraft} onChange={(e) => setQDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setQDraft(''); setParam({ q: '' }); } if (e.key === 'Enter' && tab === 'overview' && qDraft.trim()) openTab('all', { q: qDraft }); }}
              placeholder="Search logos, products, files, fonts, colours…" className="w-full text-[15px] text-[#030b2e] pl-12 pr-20 py-3.5 rounded-2xl bg-white outline-none focus:ring-4 focus:ring-[#6fcfeb]/40 placeholder:text-gray-400" />
            {qDraft ? <button type="button" onClick={() => { setQDraft(''); setParam({ q: '' }); }} aria-label="Clear the search" className="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg hover:bg-gray-100 text-gray-500 flex items-center justify-center"><X size={16} /></button>
              : <kbd className="absolute right-4 top-1/2 -translate-y-1/2 text-[11px] font-bold text-gray-400 border border-gray-200 rounded-md px-1.5 py-0.5">/</kbd>}
          </label>
          <div className="text-[12.5px] text-white/65">
            {a ? <><b className="text-white">{(a.files?.length || 0).toLocaleString()}</b> files · {formatBytes(totalSize)} · {a.sources.length} folders{lastRead ? ` · read ${ago(lastRead)}` : ''}</> : 'Loading…'}
            {a?.indexing && <span className="ml-2 inline-flex items-center gap-1 text-[#6fcfeb]"><Loader2 size={12} className="animate-spin" /> reading Dropbox…</span>}
          </div>
        </div>
      </div>

      {/* ── Tabs ── */}
      <div className="sticky top-0 z-30 -mx-1 px-1 pt-1 pb-2 bg-[#f4f5f8]/90 dark:bg-[#0d1117]/90 backdrop-blur">
        <div role="tablist" aria-label="Brand kit sections" className="flex gap-1 overflow-x-auto no-scrollbar">
          {TABS.map((t, i) => {
            const Icon = TAB_ICON[t.key];
            const on = tab === t.key;
            const n = tabCount(t.key);
            return (
              <button key={t.key} id={`bk-tab-${t.key}`} type="button" role="tab" aria-selected={on} aria-controls="bk-panel" tabIndex={on ? 0 : -1} onClick={() => openTab(t.key)} onKeyDown={(e) => onTabKey(e, i)}
                className={`flex items-center gap-1.5 text-[13px] font-semibold px-3.5 py-2 rounded-xl whitespace-nowrap transition-colors ${on ? 'bg-[#030b2e] text-white shadow-sm' : 'text-gray-600 hover:bg-white hover:text-[#030b2e]'}`}>
                <Icon size={15} /> {t.label}
                {n != null && a && <span className={`text-[11px] font-bold px-1.5 rounded-md ${on ? 'bg-white/15 text-white' : q ? 'bg-[#0808f8]/10 text-[#0808f8]' : 'bg-gray-200/70 text-gray-500'}`}>{n.toLocaleString()}</span>}
              </button>
            );
          })}
        </div>
      </div>

      {err && <div className="my-4 text-red-600 text-sm">{err}</div>}
      {sourceErrors.length > 0 && canEdit && (
        <div className="my-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-800 flex items-start gap-2"><AlertTriangle size={16} className="mt-0.5 flex-none" /><span>{sourceErrors.length} folder{sourceErrors.length === 1 ? '' : 's'} couldn’t be read: {sourceErrors.map(s => `${s.title} (${s.error})`).join(' · ')}</span></div>
      )}

      <div id="bk-panel" role="tabpanel" aria-labelledby={`bk-tab-${tab}`} className="mt-3">
        {(!d || !a) && !err && <div className="py-24 text-center text-gray-400"><Loader2 className="inline animate-spin" /></div>}

        {/* ── Overview ── */}
        {d && a && tab === 'overview' && (
          <div className="flex flex-col gap-8">
            {q && (
              <div className="rounded-2xl bg-white border border-gray-200 p-4 flex flex-wrap items-center gap-2">
                <span className="text-[13px] text-gray-600">“{q}” —</span>
                {[...FILE_TABS].filter(t => t !== 'all' && counts[t]).map(t => <Chip key={t} onClick={() => openTab(t, { q })} count={counts[t]}>{TABS.find(x => x.key === t).label}</Chip>)}
                <Chip onClick={() => openTab('all', { q })} count={counts.all}>All files</Chip>
              </div>
            )}
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              {/* Logo */}
              <section className="rounded-3xl border border-gray-200 bg-white overflow-hidden flex flex-col">
                <div className="grid grid-cols-2 h-36">
                  {[[logoFor('primary', 'transparent') || logoFor('black', 'transparent'), 'bg-white'], [logoFor('white', 'transparent'), 'bg-[#030b2e]']].map(([f, bg], k) => (
                    <button key={k} type="button" onClick={() => f && setViewing({ f, list: files.filter(x => x._tab === 'logos' && x.ready) })} className={`relative ${bg}`} aria-label={f ? `Preview ${f.name}` : 'The logo'}>
                      {f ? <Preview f={f} assets={a} bg={k ? 'dark' : 'light'} /> : <span className={`absolute inset-0 flex items-center justify-center font-semibold tracking-[0.3em] text-[15px] ${k ? 'text-white' : 'text-[#030b2e]'}`}>PARTICLE</span>}
                    </button>
                  ))}
                </div>
                <div className="p-4 flex flex-col gap-2 flex-1">
                  <div className="font-bold text-[15px] text-[#030b2e] dark:text-white">The logo</div>
                  <div className="text-[12.5px] text-gray-500 flex-1">Every version — SVG, PNG, PDF, on every background.</div>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => zip(files.filter(f => f._tab === 'logos' && f.ready && f.kind !== 'archive'), 'Particle logos')} disabled={!counts.logos} className="flex items-center gap-1.5 text-[12.5px] font-bold px-3 py-1.5 rounded-xl text-white bg-[#0808f8] disabled:opacity-40"><Download size={13} /> All logos</button>
                    <button type="button" onClick={() => openTab('logos')} className="text-[12.5px] font-semibold px-3 py-1.5 rounded-xl border border-gray-200 hover:border-gray-400">Browse</button>
                  </div>
                </div>
              </section>
              {/* Colour */}
              <section className="rounded-3xl border border-gray-200 bg-white p-4 flex flex-col gap-3">
                <Palette palette={guide.palette} compact />
                <div className="font-bold text-[15px] text-[#030b2e] dark:text-white">Colours</div>
                <div className="text-[12.5px] text-gray-500 flex-1">Click a colour to copy its HEX. RGB, CMYK and Pantone are in Guidelines.</div>
                <button type="button" onClick={() => openTab('guidelines')} className="self-start text-[12.5px] font-semibold px-3 py-1.5 rounded-xl border border-gray-200 hover:border-gray-400">All the codes</button>
              </section>
              {/* Type */}
              <section className="rounded-3xl border border-gray-200 bg-white p-4 flex flex-col gap-2">
                <div className="h-[88px] rounded-2xl bg-[#f4f5f8] flex items-center justify-center text-[56px] font-medium text-[#030b2e]" style={{ fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif' }}>Aa</div>
                <div className="font-bold text-[15px] text-[#030b2e] dark:text-white">Typography</div>
                <div className="text-[12.5px] text-gray-500 flex-1">{guide.typefaces.map(t => t.name).join(' · ') || 'The brand’s typefaces'}{families.length ? ` — and ${families.length} font families in the kit` : ''}.</div>
                <button type="button" onClick={() => openTab('fonts')} className="self-start text-[12.5px] font-semibold px-3 py-1.5 rounded-xl border border-gray-200 hover:border-gray-400">Fonts</button>
              </section>
              {/* Brand book */}
              <section className="rounded-3xl border border-gray-200 bg-white p-4 flex flex-col gap-2">
                <BrandBook guide={guide} assets={a} compact />
                <div className="font-bold text-[15px] text-[#030b2e] dark:text-white">{guide.brandbook?.title || 'Brand book'}</div>
                <div className="text-[12.5px] text-gray-500 flex-1">{guide.brandbook?.updated ? `Updated ${new Date(`${guide.brandbook.updated}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : 'The full guidelines'}{a.pages ? ` · ${a.pages} pages` : ''}</div>
                <div className="flex gap-2">
                  {guide.brandbook?.url && <a href={guide.brandbook.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-[12.5px] font-bold px-3 py-1.5 rounded-xl text-white bg-[#0808f8]"><BookOpen size={13} /> Open PDF</a>}
                  <button type="button" onClick={() => openTab('guidelines')} className="text-[12.5px] font-semibold px-3 py-1.5 rounded-xl border border-gray-200 hover:border-gray-400">Guidelines</button>
                </div>
              </section>
            </div>

            {/* Sections with a peek inside */}
            <div>
              <SectionTitle eyebrow="Inside the kit" title="Browse by type" />
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                {['logos', 'products', 'motion', 'backgrounds', 'fonts'].map(t => {
                  const rank = (f) => (t === 'motion' ? (previewKind(f) === 'video' ? 0 : 1) : (['thumb', 'svg'].includes(previewKind(f)) ? 0 : 1));
                  const peek = files.filter(f => f._tab === t && f.ready && previewKind(f) && previewKind(f) !== 'font').sort((x, y) => rank(x) - rank(y)).slice(0, 4);
                  const Icon = TAB_ICON[t];
                  return (
                    <button key={t} type="button" onClick={() => openTab(t)} className="group text-left rounded-3xl border border-gray-200 bg-white overflow-hidden hover:shadow-md transition-shadow">
                      <div className="grid grid-cols-2 grid-rows-2 h-36 gap-px bg-gray-100">
                        {t === 'fonts'
                          ? <div className="col-span-2 row-span-2 bg-[#030b2e] text-white flex items-center justify-center text-[64px]" style={{ fontFamily: '"Sofia Sans", sans-serif', fontWeight: 300 }}>Aa<span style={{ fontWeight: 900 }}>Aa</span></div>
                          : [0, 1, 2, 3].map(k => <div key={k} className="relative bg-[#f4f5f8] overflow-hidden">{peek[k] && <Preview f={peek[k]} assets={a} bg="light" />}</div>)}
                      </div>
                      <div className="p-3.5 flex items-center gap-2">
                        <Icon size={16} className="text-[#0808f8]" />
                        <span className="font-bold text-[14px] text-[#030b2e] dark:text-white flex-1">{TABS.find(x => x.key === t).label}</span>
                        <span className="text-[12px] font-semibold text-gray-400">{(t === 'fonts' ? families.length : counts[t]).toLocaleString()}</span>
                        <ArrowRight size={15} className="text-gray-300 group-hover:text-[#0808f8] group-hover:translate-x-0.5 transition-transform" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {recent.length > 0 && (
              <div>
                <SectionTitle eyebrow="Fresh" title="Recently added" right={<button type="button" onClick={() => { setSort('new'); openTab('all'); }} className="text-[12.5px] font-semibold text-[#0808f8] hover:underline">See all →</button>} />
                <AssetGrid files={recent} assets={a} grouped={false} selected={selected} onToggle={toggle} onToggleMany={toggleMany} onOpen={(f) => setViewing({ f, list: recent })} onZip={zip} bgMode={bgMode} size="s" productColors={productColors} />
              </div>
            )}
            <Taglines taglines={guide.taglines} />
            {!a.sources.length && (
              <div className="rounded-3xl border border-dashed border-gray-300 p-8 text-center text-gray-500">
                <FolderOpen className="inline mb-2 text-gray-400" />
                <div className="text-[14px]">The kit has no Dropbox folders yet.</div>
                {canEdit && <button type="button" onClick={() => setManage(true)} className="mt-3 text-[13px] font-bold px-4 py-2 rounded-xl text-white bg-[#0808f8]">Add the folders</button>}
              </div>
            )}
          </div>
        )}

        {/* ── File tabs ── */}
        {d && a && FILE_TABS.has(tab) && tab !== 'fonts' && (
          <div>
            <div className="flex flex-col gap-2.5 mb-5">
              {tab === 'products' ? (
                productChips.length > 1 && (
                  <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                    <Chip on={!product} onClick={() => setParam({ product: '' })} count={scoped.length}>All products</Chip>
                    {productChips.map(([p, n]) => <Chip key={p} on={product === p} onClick={() => setParam({ product: product === p ? '' : p })} count={n} dot={productColors.get(p) || '#b7b7b7'}>{p}</Chip>)}
                  </div>
                )
              ) : groupChips.length > 1 && (
                <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  <Chip on={!group} onClick={() => setParam({ group: '' })} count={scoped.length}>Everything</Chip>
                  {groupChips.map(([g, n]) => <Chip key={g} on={group === g} onClick={() => setParam({ group: group === g ? '' : g })} count={n}>{g}</Chip>)}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex flex-wrap gap-1">
                  {extChips.map(([e, n]) => (
                    <button key={e} type="button" aria-pressed={exts.includes(e)} onClick={() => setExts(x => (x.includes(e) ? x.filter(y => y !== e) : [...x, e]))}
                      className={`text-[11.5px] font-bold uppercase px-2 py-1 rounded-lg border ${exts.includes(e) ? 'text-white border-transparent' : 'bg-white border-gray-200 text-gray-500 hover:border-gray-400'}`} style={exts.includes(e) ? { background: EXT_TONE[e] || '#030b2e' } : undefined}>
                      {e || 'file'} <span className="opacity-60 font-semibold">{n}</span>
                    </button>
                  ))}
                </div>
                <span className="flex-1" />
                <Seg label="Which files" value={scope} onChange={setScope} options={[['ready', 'Ready to use'], ['all', hiddenWorking > 0 && scope === 'ready' ? `Everything (+${hiddenWorking})` : 'Everything']]} />
                <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort" className="text-[12.5px] font-semibold px-2.5 py-1.5 rounded-xl border border-gray-200 bg-white">
                  <option value="folder">By folder</option><option value="name">Name</option><option value="new">Newest</option><option value="size">Largest</option>
                </select>
                <Seg label="Preview background" value={bgMode} onChange={setBg} options={[['auto', 'Auto', Sparkles], ['light', 'Light', SunMedium], ['dark', 'Dark', Moon], ['checker', 'Transparent', Grid2x2]]} />
                <Seg label="Card size" value={size} onChange={setSize} options={[['s', 'Small', Grid3x3], ['m', 'Medium', LayoutGrid], ['l', 'Large', Square]]} />
                {visible.length > 0 && <button type="button" onClick={() => toggleMany(visible, !visible.every(f => selected.has(f.id)))} className="text-[12.5px] font-semibold px-3 py-1.5 rounded-xl border border-gray-200 bg-white hover:border-gray-400">{visible.every(f => selected.has(f.id)) ? 'Unselect all' : `Select all ${visible.length}`}</button>}
              </div>
            </div>
            {tab === 'products' && product && <ProductNotes e={d.kit.products?.[product]} />}
            {visible.length ? (
              <AssetGrid files={visible} assets={a} grouped={sort === 'folder'} groupOf={groupOf} selected={selected} onToggle={toggle} onToggleMany={toggleMany} onOpen={(f) => setViewing({ f, list: visible })} onZip={zip} bgMode={bgMode} size={size} productColors={productColors} />
            ) : (
              <div className="rounded-3xl border border-dashed border-gray-200 py-16 text-center text-gray-500">
                <div className="text-[14px]">{a.indexing ? 'Reading the Dropbox folders — files appear here in a moment.' : q ? `Nothing here matches “${q}”.` : scope === 'ready' && hiddenWorking ? 'No ready-to-use files here — switch to “Everything” to see the working files.' : 'Nothing here yet.'}</div>
                {otherTabHits.length > 0 && <div className="mt-3 flex flex-wrap justify-center gap-1.5">{otherTabHits.map(t => <Chip key={t} onClick={() => openTab(t, { q })} count={counts[t]}>{TABS.find(x => x.key === t).label}</Chip>)}</div>}
              </div>
            )}
          </div>
        )}

        {d && a && tab === 'fonts' && (
          <FontsPanel families={q ? families.filter(f => f.styles.some(s => match(s.file))) : families} typefaces={guide.typefaces} assets={a} onZip={zip} onOpen={(f) => setViewing({ f, list: families.flatMap(x => x.styles.map(s => s.file)) })} />
        )}

        {d && a && tab === 'guidelines' && (
          <div className="flex flex-col gap-10">
            <LogoRules rules={guide.rules} logoFor={logoFor} assets={a} />
            <Palette palette={guide.palette} />
            <Typefaces typefaces={guide.typefaces} families={families} assets={a} onZip={zip} />
            <div><SectionTitle eyebrow="Voice" title="Taglines" /><Taglines taglines={guide.taglines} /></div>
            <BrandBook guide={guide} assets={a} />
            {d.guide_default && canEdit && <div className="text-[12px] text-gray-400">These guidelines come from the brand book (Sep 2025). Change them in “Manage the kit”.</div>}
          </div>
        )}

        {d && tab === 'copy' && <CopyRules copy={copy} q={q} />}
      </div>

      {d?.updated_at && <div className="mt-10 text-[11.5px] text-gray-400 px-1">Kit last updated {new Date(d.updated_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}{d.updated_by ? ` by ${d.updated_by}` : ''}</div>}

      {selectedFiles.length > 0 && !viewing && (
        <SelectionBar files={selectedFiles} busy={zipBusy} onZip={() => zip(selectedFiles)} onClear={clear} onSelectAll={() => toggleMany(visible, true)} shownCount={FILE_TABS.has(tab) ? visible.length : 0} />
      )}
      {viewing && (
        <AssetViewer f={viewing.f} list={viewing.list || [viewing.f]} assets={a} onClose={() => setViewing(null)} onMove={(f) => setViewing(v => ({ ...v, f }))}
          selected={selected.has(viewing.f.id)} onToggle={toggle} sourceOf={sourceOf} />
      )}
      {manage && d && (
        <Manage initial={d.kit} products={d.products || []} assets={a} onClose={() => setManage(false)} onSave={saveKit} onReindex={reindex}
          onUploadPages={async (fl) => { const r = await studioApi.uploadBrandPages(fl); loadAssets(); return r; }} />
      )}
      {toast && <div role="status" className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[90] text-[13px] font-semibold px-4 py-2.5 rounded-xl bg-[#030b2e] text-white shadow-xl max-w-[90vw]">{toast}</div>}
    </div>
  );
}
