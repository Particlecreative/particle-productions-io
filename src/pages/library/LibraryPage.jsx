import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, RefreshCw, Loader2, AlertTriangle, Check, Sheet, Plus, X, Clock, Radio, Tag, Settings2, ChevronDown, Smartphone } from 'lucide-react';
import { useBrand } from '../../context/BrandContext';
import { libraryApi, PROMPT_BOXES } from '../../lib/libraryService';
import { buildCatalog, CatalogRow, onAir, lengthBucket, hasDigital } from '../../components/library/Catalog';
import CommercialDrawer from '../../components/library/CommercialDrawer';
import ProductionDrawer from '../../components/library/ProductionDrawer';
import AddFiles from '../../components/library/AddFiles';
import { CountUp } from '../../components/tracker/parts';
import AdsLibrary from '../../components/growth/AdsLibrary';
import '../../components/tracker/tracker.css';

const ERAS = [['all', 'All commercials'], ['cp', '2026 productions'], ['before', 'Before 2026 (sheet only)']];
const LENGTHS = ['15s', '30s', '60s', '90s+'];
const SALES = '__sales';
const shortDate = (d) => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '');
const relTime = (iso) => {
  if (!iso) return 'never';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 90) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
};
const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const isDone = (stage) => /^(completed|wrap)/i.test(stage || '');   // Wrap-up = post finished (only payments left) — its finals exist

/**
 * The Library, split in two (Tomer, 17 Nov 2026): the TV Library (below) and the Ads Library — AfterLife's
 * "Fresh to test", live (components/growth/AdsLibrary.jsx). ?lib=ads opens the Ads Library.
 */
export default function LibraryPage() {
  const [params, setParams] = useSearchParams();
  const lib = params.get('lib') === 'ads' ? 'ads' : 'tv';
  const pick = (v) => setParams((prev) => { const n = new URLSearchParams(prev); if (v === 'ads') n.set('lib', 'ads'); else n.delete('lib'); n.delete('p'); return n; });
  return (
    <div className="max-w-[2400px] mx-auto">
      <LibrarySwitch lib={lib} onPick={pick} />
      {lib === 'ads' ? <div className="pb-16"><AdsLibrary /></div> : <TvLibrary />}
    </div>
  );
}

export function LibrarySwitch({ lib, onPick }) {
  return (
    <div className="flex items-center gap-1 p-1 mb-3 rounded-2xl w-fit" style={{ background: '#030b2e' }} role="tablist" aria-label="Library">
      {[['tv', '📺 TV Library'], ['ads', '📱 Ads Library']].map(([k, label]) => (
        <button key={k} type="button" role="tab" aria-selected={lib === k} onClick={() => onPick(k)}
          className={`text-sm font-semibold px-4 py-2 rounded-xl transition-colors ${lib === k ? 'bg-white text-[#030b2e]' : 'text-white/70 hover:text-white'}`}>{label}</button>
      ))}
    </div>
  );
}

/**
 * The TV Library — every TV commercial in one list. Pick a product (or search), click a commercial: its page plays it and
 * has every file with a labelled button — TV versions per market, digital versions (from the Monday "Digital Versions"
 * tickets), sound stems. Rebuilt 16 Dec 2026 (Tomer: "too many buttons — where do I click to do what?").
 */
export function TvLibrary() {
  const { brandId, brand } = useBrand();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);
  const [q, setQ] = useState('');
  const [era, setEra] = useState(() => (params.get('view') === 'before' ? 'before' : 'all'));
  const [product, setProduct] = useState('');
  const [market, setMarket] = useState('');
  const [length, setLength] = useState('');
  const [digitalF, setDigitalF] = useState('');
  const [liveOnly, setLiveOnly] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [manage, setManage] = useState(false);
  const [connect, setConnect] = useState(false);
  const [sheetUrl, setSheetUrl] = useState('');
  const [missingOpen, setMissingOpen] = useState(false);
  const [unlinkedOpen, setUnlinkedOpen] = useState(false);
  const [adding, setAdding] = useState(null);

  const load = useCallback(async () => {
    setError(null);
    try { setData(await libraryApi.list(brandId)); } catch (e) { setError(e.message); }
  }, [brandId]);
  useEffect(() => { setData(null); load(); }, [load]);
  useEffect(() => { if (!toast) return undefined; const t = setTimeout(() => setToast(null), 4500); return () => clearTimeout(t); }, [toast]);
  const fail = (m) => setToast({ text: m, error: true });

  const productions = useMemo(() => data?.productions || [], [data]);
  const before = useMemo(() => data?.before || [], [data]);
  const tickets = useMemo(() => data?.digital?.tickets || [], [data]);
  const canEdit = !!data?.can_edit;
  const all = data?.all_productions || productions;
  const source = data?.sources?.[0] || null;
  const missing = productions.filter(p => isDone(p.stage) && !p.items.some(i => i.category === 'tv_master' || i.category === 'digital'));
  const unlinked = tickets.filter(t => !(t.match?.groups || []).length && !t.match?.production_id);

  const catalog = useMemo(() => buildCatalog(productions, before, tickets), [productions, before, tickets]);
  const openEntry = catalog.find(e => e.key === params.get('c')) || null;
  const openProduction = productions.find(p => p.id === params.get('p')) || null;
  // Every commercial, for "Move these digital versions to…" / "Link to commercial…"
  const commercials = useMemo(() => catalog.filter(e => e.gid)
    .map(e => ({ key: e.key, gid: e.gid, productKey: e.productKey, label: `${e.title} · ${e.product || 'All products'}${e.production ? ` · ${e.production.id}` : ''}` }))
    .sort((a, b) => String(a.productKey).localeCompare(String(b.productKey)) || a.label.localeCompare(b.label)), [catalog]);

  const inEra = useMemo(() => catalog.filter(e => era === 'all' || (era === 'cp' ? !!e.production : !e.production)), [catalog, era]);
  const productChips = useMemo(() => {
    const m = new Map();
    for (const e of inEra) if (e.productKey) { const c = m.get(e.productKey) || { key: e.productKey, label: e.product, n: 0 }; c.n++; m.set(e.productKey, c); }
    return [...m.values()].sort((a, b) => b.n - a.n);
  }, [inEra]);
  const salesCount = inEra.filter(e => e.sale).length;
  const markets = useMemo(() => [...new Set(inEra.flatMap(e => e.items.map(i => i.market)).filter(Boolean))], [inEra]);

  const needle = q.trim().toLowerCase();
  const shown = inEra.filter(e =>
    (!product || (product === SALES ? e.sale : e.productKey === product)) &&
    (!market || e.items.some(i => i.market === market)) &&
    (!length || lengthBucket(e.duration) === length) &&
    (!digitalF || (digitalF === 'has' ? hasDigital(e) : !hasDigital(e))) &&
    (!liveOnly || onAir(e)) &&
    (!needle || [e.title, e.product, e.notes, e.production?.id, e.production?.name, ...e.items.flatMap(i => [i.code, i.vanity, i.file_name]), ...e.tickets.map(t => t.name)]
      .filter(Boolean).some(v => String(v).toLowerCase().includes(needle))))
    .sort((a, b) => (onAir(b) - onAir(a)) || String(b.date || '').localeCompare(String(a.date || '')) || a.title.localeCompare(b.title));
  const filtered = !!(product || market || length || digitalF || liveOnly || needle || era !== 'all');
  // Grouped by product while no product is picked
  const sections = useMemo(() => {
    if (product) return [[null, shown]];
    const m = new Map();
    for (const e of shown) {
      const k = e.product || 'Sales & all products';
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(e);
    }
    return [...m.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [shown, product]);
  const liveCount = inEra.filter(onAir).length;

  const openCommercial = (e) => setParams((prev) => { const n = new URLSearchParams(prev); n.set('c', e.key); n.delete('p'); return n; });
  const closeAll = () => setParams((prev) => { const n = new URLSearchParams(prev); n.delete('c'); n.delete('p'); return n; }, { replace: true });
  const showProduction = (p) => setParams((prev) => { const n = new URLSearchParams(prev); n.set('p', p.id); n.delete('c'); return n; });

  const moveEntry = async (e, productionId) => {
    try {
      for (const it of e.items) await libraryApi.updateItem(it.id, { production_id: productionId });
      const to = all.find(x => x.id === productionId);
      setToast({ text: `“${e.title}” is now in ${to ? `${to.id} ${to.name}` : productionId}` });
      closeAll();
      load();
    } catch (err) { fail(err.message); }
  };
  const moveGroup = (group, productionId) => moveEntry({ title: group.title, items: group.items }, productionId);
  const removeItem = async (it) => {
    if (!window.confirm(`Remove “${it.title}” from the Library? The file stays in Dropbox.`)) return;
    try { await libraryApi.removeItem(it.id); setToast({ text: 'Removed from the Library' }); load(); } catch (e) { fail(e.message); }
  };
  const linkTicket = async (t, body) => {
    try {
      await libraryApi.linkDigital(t.id, body);
      const to = body.groups?.length ? commercials.find(c => c.gid === body.groups[0]) : null;
      setToast({ text: body.auto ? 'Back to automatic — the next sync decides' : to ? `Digital versions linked to ${to.label.split(' · ')[0]}` : 'Digital versions unlinked' });
      load();
    } catch (err) { fail(err.message); }
  };
  const sync = async () => {
    setManage(false);
    setSyncing(true);
    try {
      const [sh, dg] = await Promise.allSettled([source ? libraryApi.syncSheet(source.id) : Promise.resolve(null), libraryApi.syncDigital(brandId)]);
      const parts = [];
      const r1 = sh.status === 'fulfilled' ? sh.value?.result : { ok: false, error: sh.reason?.message };
      const r2 = dg.status === 'fulfilled' ? dg.value?.result : { ok: false, error: dg.reason?.message };
      if (r1) parts.push(r1.ok ? `Sheet: ${r1.added} new, ${r1.updated} updated` : `Sheet failed: ${r1.error}`);
      if (r2) parts.push(r2.ok ? `Digital: ${r2.tickets} tickets, ${r2.files} files` : `Digital failed: ${r2.error}`);
      setToast({ text: parts.join(' · ') || 'Synced', error: !!(r1 && !r1.ok) || !!(r2 && !r2.ok) });
      await load();
    } catch (e) { fail(e.message); } finally { setSyncing(false); }
  };
  const connectSheet = async () => {
    setSyncing(true);
    try {
      const r = await libraryApi.connectSheet(brandId, sheetUrl);
      setToast(r.ok ? { text: `Connected · ${r.result.files} files read` } : { text: `Connected, but the first sync failed: ${r.result?.error}`, error: true });
      setConnect(false); setSheetUrl('');
      await load();
    } catch (e) { fail(e.message); } finally { setSyncing(false); }
  };
  const clear = () => { setProduct(''); setMarket(''); setLength(''); setDigitalF(''); setLiveOnly(false); setQ(''); setEra('all'); };
  const chip = (on) => `trk-chip !py-1.5 !px-3 !text-[12px] cursor-pointer ${on ? '!bg-white !text-[#030b2e]' : 'hover:!bg-white/15'}`;
  const sel = 'trk-input !w-auto !py-1 !pl-2 !pr-7 !text-[12px] !rounded-full';
  const updated = [source?.last_synced_at, data?.digital?.last_synced_at].filter(Boolean).sort()[0] || null;
  const todo = (canEdit ? missing.length + unlinked.length : 0);

  return (
    <div className="trk max-w-[2400px] mx-auto pb-16">
      <div className="trk-canvas p-5 sm:p-8 md:p-10">
        {/* Header: what this is, what to do — and (editors) one Manage menu for the rest */}
        <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
          <div className="min-w-0 flex-1">
            <div className="trk-eyebrow">TV Library · {brand?.name || brandId}</div>
            <h1 className="trk-title text-[44px] sm:text-[60px] md:text-[72px] mt-2">
              {data ? <><CountUp value={catalog.filter(e => !e.productionOnly).length} /> commercials</> : 'The Library'}
            </h1>
            <p className="mt-2 text-[15px] trk-muted max-w-[760px]">Click a commercial to watch it and get its files — the TV version for each market, and the digital versions for Meta &amp; YouTube.</p>
          </div>
          {data && (
            <div className="relative flex items-center gap-3">
              {updated && <span className="text-[12px] trk-dim hidden sm:inline">Updated {relTime(updated)}</span>}
              {canEdit && (
                <>
                  <button type="button" className="trk-btn" onClick={() => setManage(v => !v)} aria-expanded={manage}>
                    {syncing ? <Loader2 size={14} className="animate-spin" /> : <Settings2 size={14} />} Manage
                    {todo > 0 && <span className="min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold flex items-center justify-center" style={{ background: '#ffb547', color: '#030b2e' }}>{todo}</span>}
                    <ChevronDown size={13} />
                  </button>
                  {manage && (
                    <>
                      <div className="fixed inset-0 z-[60]" onClick={() => setManage(false)} />
                      <div className="absolute right-0 top-full mt-2 z-[61] w-[320px] trk-glass p-2 flex flex-col shadow-2xl" style={{ background: '#0b1546' }} role="menu">
                        <MenuItem icon={RefreshCw} onClick={sync} disabled={syncing} hint={`Sheet ${relTime(source?.last_synced_at)} · Monday ${relTime(data?.digital?.last_synced_at)}`}>Sync now</MenuItem>
                        {source
                          ? <MenuItem icon={Sheet} href={`https://docs.google.com/spreadsheets/d/${source.sheet_id}`} hint={source.last_result && !source.last_result.ok ? `Last sync failed: ${source.last_result.error}` : 'Where the TV versions come from'}>Open the {source.title || 'TV Commercials'} sheet</MenuItem>
                          : <MenuItem icon={Sheet} onClick={() => { setManage(false); setConnect(true); }}>Sync from a Google Sheet</MenuItem>}
                        <div className="my-1 border-t" style={{ borderColor: 'var(--trk-line)' }} />
                        <MenuItem icon={Smartphone} onClick={() => { setManage(false); setUnlinkedOpen(true); }} badge={unlinked.length}
                          hint="Monday “Digital Versions” tickets no commercial claimed">Digital versions to link</MenuItem>
                        <MenuItem icon={Clock} onClick={() => { setManage(false); setMissingOpen(true); }} badge={missing.length}
                          hint="Completed productions with no files here">Productions missing their finals</MenuItem>
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {connect && (
          <div className="mt-6 trk-glass p-4 flex flex-wrap items-center gap-2">
            <Sheet size={15} className="trk-muted" />
            <span className="text-[13px] font-semibold">Google Sheet of TV commercials</span>
            <input className="trk-input flex-1 min-w-[240px]" placeholder="https://docs.google.com/spreadsheets/d/…" value={sheetUrl} onChange={(e) => setSheetUrl(e.target.value)} />
            <button type="button" className="trk-btn primary" disabled={!sheetUrl.trim() || syncing} onClick={connectSheet}>{syncing ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Connect &amp; sync</button>
            <button type="button" className="trk-btn !p-2" onClick={() => setConnect(false)} aria-label="Cancel"><X size={14} /></button>
          </div>
        )}

        {error && (
          <div className="mt-6 px-4 py-3 rounded-2xl text-sm flex items-center gap-2" style={{ background: 'rgba(255,92,122,.12)', border: '1px solid rgba(255,92,122,.35)' }}>
            <AlertTriangle size={16} /> {error}
            <button type="button" onClick={() => load()} className="ml-auto font-semibold underline">Try again</button>
          </div>
        )}

        {!data ? (
          <div className="py-28 text-center trk-muted flex flex-col items-center gap-3">{!error && <><Loader2 className="animate-spin" /><span className="text-sm">Opening the Library…</span></>}</div>
        ) : (
          <>
            {/* Find: search, product, then the small filters on one quiet line */}
            <div className="mt-7 flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[220px] max-w-[560px]">
                  <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 trk-dim" />
                  <input className="trk-input !pl-10 !rounded-full !py-2.5" placeholder="Search a commercial, promo code or landing page…" value={q} onChange={(e) => setQ(e.target.value)} />
                </div>
                <button type="button" className="trk-btn" onClick={() => setLiveOnly(v => !v)} aria-pressed={liveOnly} style={liveOnly ? { background: 'rgba(47,211,138,.2)', borderColor: 'rgba(47,211,138,.6)' } : undefined}>
                  <Radio size={14} style={{ color: '#2fd38a' }} /> On air now · {liveCount}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button type="button" className={chip(!product)} onClick={() => setProduct('')}>All products · {inEra.length}</button>
                {productChips.map(c => <button key={c.key} type="button" className={chip(product === c.key)} onClick={() => setProduct(product === c.key ? '' : c.key)}>{c.label} · {c.n}</button>)}
                {salesCount > 0 && <button type="button" className={chip(product === SALES)} onClick={() => setProduct(product === SALES ? '' : SALES)}><Tag size={11} /> Sales · {salesCount}</button>}
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[12px] trk-muted">
                <label className="flex items-center gap-1.5">Show
                  <select className={sel} value={era} onChange={(e) => { setEra(e.target.value); setProduct(''); }}>{ERAS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                </label>
                {markets.length > 1 && (
                  <label className="flex items-center gap-1.5">Market
                    <select className={sel} value={market} onChange={(e) => setMarket(e.target.value)}><option value="">Any</option>{markets.map(m => <option key={m} value={m}>{m}</option>)}</select>
                  </label>
                )}
                <label className="flex items-center gap-1.5">Length
                  <select className={sel} value={length} onChange={(e) => setLength(e.target.value)}><option value="">Any</option>{LENGTHS.map(l => <option key={l} value={l}>{l}</option>)}</select>
                </label>
                <label className="flex items-center gap-1.5">Digital versions
                  <select className={sel} value={digitalF} onChange={(e) => setDigitalF(e.target.value)}><option value="">Any</option><option value="has">Has them</option><option value="missing">Missing</option></select>
                </label>
                <span className="ml-auto">{shown.length} shown{filtered && <> · <button type="button" className="trk-link" onClick={clear}>clear filters</button></>}</span>
              </div>
            </div>

            {/* The list — click a commercial */}
            <div className="mt-6 flex flex-col gap-6">
              {sections.map(([title, list]) => (
                <section key={title || 'all'}>
                  {title && <div className="trk-label mb-2">{title} · {list.length}</div>}
                  <div className="flex flex-col gap-2">{list.map(e => <CatalogRow key={e.key} e={e} onOpen={openCommercial} />)}</div>
                </section>
              ))}
              {!shown.length && (
                <div className="py-16 text-center trk-muted text-sm">
                  {filtered ? <>Nothing matches. <button type="button" className="trk-link" onClick={clear}>Clear filters</button></> : 'Nothing here yet — files arrive when a production is completed, or from the TV Commercials sheet.'}
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {openEntry && (
        <CommercialDrawer e={openEntry} commercials={commercials} productions={all} canEdit={canEdit} onClose={closeAll}
          onOpenProduction={showProduction} onMove={moveEntry} onLink={linkTicket} onError={fail} />
      )}
      {openProduction && !openEntry && (
        <ProductionDrawer p={openProduction} productions={all} canEdit={canEdit} onClose={closeAll}
          onSaved={() => { setToast({ text: 'Added to the Library' }); load(); }} onMove={moveGroup} onRemove={removeItem} onError={fail} />
      )}

      {unlinkedOpen && (
        <Modal onClose={() => setUnlinkedOpen(false)} wide>
          <div className="trk-eyebrow">The Library · digital versions</div>
          <h2 className="trk-title text-[40px] md:text-[52px] mt-2">To link · {unlinked.length}</h2>
          <p className="mt-1 text-[14px] trk-muted">“Digital Versions” tickets on the Video Projects board whose commercial the sync couldn’t tell for sure. Pick it once — the sync keeps your choice.</p>
          <div className="mt-5 flex flex-col gap-2">
            {unlinked.map(t => (
              <div key={t.id} className="trk-glass px-4 py-3 flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-[14px] font-semibold">{t.name}</div>
                    <div className="text-[11px] trk-muted">{[t.product, t.files ? `${t.files} file${t.files > 1 ? 's' : ''}` : (t.error || 'no files yet'), t.ticket_updated_at && shortDate(t.ticket_updated_at)].filter(Boolean).join(' · ')}</div>
                  </div>
                  {t.folder_url && <a className="trk-btn !py-1 !text-[12px]" href={t.folder_url} target="_blank" rel="noopener noreferrer">Dropbox</a>}
                  {t.monday_url && <a className="trk-btn !py-1 !text-[12px]" href={t.monday_url} target="_blank" rel="noopener noreferrer">Monday</a>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {(t.match?.suggestions || []).map(sg => (
                    <button key={sg.title} type="button" className="trk-chip !py-1.5 hover:!bg-white/20" onClick={() => linkTicket(t, { groups: sg.groups })}><span className="trk-muted">→</span>{sg.title}</button>
                  ))}
                  <select value="" className="trk-input !w-auto max-w-full !py-1 !text-[12px]" onChange={(ev) => ev.target.value && linkTicket(t, { groups: [ev.target.value] })}>
                    <option value="">{t.match?.suggestions?.length ? 'Another commercial…' : 'Link to a commercial…'}</option>
                    {commercials.filter(c => !t.product || !c.productKey || fold(t.product).replace(/[^a-z]/g, '') === String(c.productKey).replace(/[^a-z]/g, '') || /multiple|all/i.test(t.product))
                      .map(c => <option key={c.key} value={c.gid}>{c.label}</option>)}
                  </select>
                </div>
              </div>
            ))}
            {!unlinked.length && <div className="text-[13px] trk-muted">Every digital-versions ticket is linked.</div>}
          </div>
        </Modal>
      )}

      {missingOpen && (
        <Modal onClose={() => setMissingOpen(false)} wide>
          <div className="trk-eyebrow">The Library</div>
          <h2 className="trk-title text-[44px] md:text-[56px] mt-2">Missing their finals · {missing.length}</h2>
          <p className="mt-1 text-[14px] trk-muted">Completed productions with no TV master or digital versions in the Library yet.</p>
          <div className="mt-5 flex flex-col gap-2">
            {missing.map(p => (
              <div key={p.id} className="trk-glass px-4 py-3 flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-semibold">{p.name}</div>
                  <div className="text-[11px] trk-muted">{[p.id, p.product_type?.join(' · '), p.completed_at && `completed ${shortDate(p.completed_at)}`].filter(Boolean).join(' · ')}</div>
                </div>
                {canEdit && <button type="button" className="trk-btn primary !py-1.5" onClick={() => { setMissingOpen(false); setAdding(p); }}><Plus size={13} /> Add files</button>}
              </div>
            ))}
            {!missing.length && <div className="text-[13px] trk-muted">None — every completed production has its finals here.</div>}
          </div>
        </Modal>
      )}
      {adding && (
        <Modal onClose={() => setAdding(null)}>
          <div className="trk-eyebrow">{adding.id} · add the finals</div>
          <h2 className="trk-title text-5xl mt-2 mb-5">{adding.name}</h2>
          <AddFiles productionId={adding.id} boxes={PROMPT_BOXES} onCancel={() => setAdding(null)}
            onSaved={() => { setAdding(null); setToast({ text: `Added to the Library — ${adding.name}` }); load(); }} />
        </Modal>
      )}
      {toast && (
        <div className="trk fixed bottom-6 left-1/2 -translate-x-1/2 z-[90] flex items-center gap-3 px-5 py-3 rounded-full text-sm shadow-2xl max-w-[92vw]"
          style={{ background: toast.error ? '#5a1024' : '#0b1546', border: '1px solid rgba(232,236,255,.15)' }}>
          {toast.error ? <AlertTriangle size={15} /> : <Check size={15} style={{ color: '#2fd38a' }} />}<span className="truncate">{toast.text}</span>
        </div>
      )}
    </div>
  );
}

function MenuItem({ icon: Icon, children, hint, onClick, href, disabled, badge }) {
  const inner = (
    <>
      <Icon size={15} className="trk-muted mt-0.5 flex-none" />
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-semibold">{children}</span>
        {hint && <span className="block text-[11px] trk-dim truncate">{hint}</span>}
      </span>
      {badge > 0 && <span className="min-w-[20px] h-[20px] px-1.5 rounded-full text-[11px] font-bold flex items-center justify-center flex-none" style={{ background: '#ffb547', color: '#030b2e' }}>{badge}</span>}
    </>
  );
  const cls = 'flex items-start gap-2.5 text-left px-3 py-2 rounded-xl hover:bg-white/10 disabled:opacity-50';
  return href
    ? <a href={href} target="_blank" rel="noopener noreferrer" className={cls} role="menuitem">{inner}</a>
    : <button type="button" onClick={onClick} disabled={disabled} className={cls} role="menuitem">{inner}</button>;
}

function Modal({ children, onClose, wide }) {
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center p-4" style={{ background: 'rgba(3,11,46,.7)' }} onClick={onClose}>
      <div className={`trk trk-canvas w-full ${wide ? 'max-w-[860px]' : 'max-w-[720px]'} max-h-[92vh] overflow-y-auto trk-scroll p-6 md:p-8 relative`} onClick={e => e.stopPropagation()} role="dialog">
        <button type="button" onClick={onClose} className="trk-btn !p-2 absolute right-5 top-5" aria-label="Close"><X size={16} /></button>
        {children}
      </div>
    </div>
  );
}
