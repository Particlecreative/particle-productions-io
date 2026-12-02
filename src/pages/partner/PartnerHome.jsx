// Brand partners → Home (Tomer, 2 Dec 2026: "give them a dashboard of statuses (pending, working, review…) and an
// option to choose by brand", "instead of my briefs in overview we can put my requests"). Every ticket of their brands —
// whoever asked (Roei sees all of Efi's) — as status tiles, then the latest movement. Click a tile to filter, a row to
// open the ticket: status, updates, links, files, comments.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, ArrowRight, Loader2, AlertTriangle, RefreshCw } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useStudio } from '../../components/studio/writes';
import { meApi } from '../../lib/meService';
import PartnerShell, { usePartner, first, touchedOf } from '../../components/partner/PartnerShell';
import { BrandChips, Tile, TILES, RequestRow } from '../../components/partner/Requests';
import { Seg } from '../../components/studio/Bits';

export default function PartnerHome() {
  const { user, isBrand } = useAuth();
  useEffect(() => { meApi.pageView('Brand · Home'); }, []);
  return (
    <PartnerShell eyebrow="Particle Studio · your requests" title={isBrand && user?.name ? `Hi ${first(user.name)}` : 'Brand Home'}>
      <Home />
    </PartnerShell>
  );
}

function Home() {
  const nav = useNavigate();
  const { openTask } = useStudio();
  const { data, error, loading, reload } = usePartner();
  const [brand, setBrand] = useState('all');
  const [tile, setTile] = useState(null);
  const [who, setWho] = useState('all');
  const today = data?.today || new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
  const brands = data?.brands || [];

  const byBrand = useMemo(() => (data?.items || []).filter(it => brand === 'all' || it.brand?.label === brand), [data, brand]);
  const mine = (it) => !!data?.me?.monday_id && (it.requested_by || []).map(String).includes(String(data.me.monday_id));
  const scoped = useMemo(() => byBrand.filter(it => who === 'all' || mine(it)), [byBrand, who, data]);   // eslint-disable-line react-hooks/exhaustive-deps
  const counts = useMemo(() => Object.fromEntries(TILES.map(t => [t.key, scoped.filter(it => t.match(it, today)).length])), [scoped, today]);
  const brandCounts = useMemo(() => {
    const open = (data?.items || []).filter(it => it.open);
    return { all: open.length, ...Object.fromEntries(brands.map(b => [b, open.filter(it => it.brand?.label === b).length])) };
  }, [data, brands]);
  const t = TILES.find(x => x.key === tile);
  const rows = useMemo(() => {
    const list = t ? scoped.filter(it => t.match(it, today)) : scoped.filter(it => it.open || TILES.at(-1).match(it, today));
    return [...list].sort((a, b) => String(touchedOf(b)).localeCompare(String(touchedOf(a))));
  }, [scoped, t, today]);
  const open = scoped.filter(it => it.open).length;
  const H2 = ({ children }) => <h2 className="font-black uppercase text-[22px] leading-none sm:text-[24px]" style={{ fontFamily: '"Sofia Sans Extra Condensed", sans-serif', color: '#030b2e' }}>{children}</h2>;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <BrandChips brands={brands} value={brand} onChange={(b) => { setBrand(b); }} counts={brandCounts} />
        <div className="ml-auto flex items-center gap-2">
          <button type="button" onClick={() => nav('/new-ticket')} className="flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-semibold text-white shadow-sm" style={{ background: '#0808f8' }}>
            <Plus size={15} /> New ticket
          </button>
        </div>
      </div>

      {error && <div className="flex items-center gap-2 rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-700"><AlertTriangle size={16} /> {error} <button type="button" onClick={() => reload(true)} className="ml-auto font-semibold underline">Try again</button></div>}
      {data?.warnings?.length > 0 && <div className="px-1 text-xs text-amber-700">{data.warnings.join(' · ')}</div>}

      <section>
        <div className="mb-2 flex flex-wrap items-baseline gap-2">
          <H2>{brand === 'all' ? 'Where everything is' : `${brand} right now`}</H2>
          <span className="text-xs text-gray-500">{open} open</span>
          {(data?.team?.length || 0) > 1 && (
            <span className="ml-auto"><Seg value={who} onChange={setWho} options={[['all', 'Everyone’s'], ['me', 'Mine']]} /></span>
          )}
        </div>
        {!data ? (
          <div className="py-16 text-center text-gray-400"><Loader2 className="inline animate-spin" /></div>
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            {TILES.map(x => <Tile key={x.key} label={x.label} sub={x.sub} value={counts[x.key]} color={x.color} on={tile === x.key} onClick={() => setTile(tile === x.key ? null : x.key)} />)}
          </div>
        )}
      </section>

      <section>
        <div className="mb-2 flex flex-wrap items-baseline gap-2">
          <H2>{t ? t.label : 'Latest on your requests'}</H2>
          {t && <button type="button" onClick={() => setTile(null)} className="text-xs font-semibold text-[#0808f8] hover:underline">Show all</button>}
          <button type="button" onClick={() => reload(true)} disabled={loading} className="ml-auto flex items-center gap-1 text-xs font-semibold text-gray-500 hover:text-gray-800 disabled:opacity-50">
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
          <button type="button" onClick={() => nav('/partner/requests')} className="flex items-center gap-1 text-xs font-semibold text-[#0808f8] hover:underline">All requests <ArrowRight size={12} /></button>
        </div>
        <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
          {data && !rows.length && (
            <div className="py-12 text-center text-sm text-gray-500">
              {t ? `Nothing ${t.label.toLowerCase()} right now.` : <>No requests yet — <button type="button" onClick={() => nav('/new-ticket')} className="font-semibold text-[#0808f8] underline">ask the studio for something</button>.</>}
            </div>
          )}
          {rows.slice(0, 15).map(it => <RequestRow key={`${it.board}:${it.id}`} it={it} data={data} today={today} onOpen={openTask} />)}
          {rows.length > 15 && (
            <button type="button" onClick={() => nav('/partner/requests')} className="w-full border-t border-gray-100 py-2.5 text-center text-xs font-semibold text-[#0808f8] hover:bg-[#f5f6ff]">See all {rows.length} →</button>
          )}
        </div>
        <p className="mt-2 px-1 text-[11px] text-gray-400">Click a ticket to see its updates, links and files — and to write to the studio. It posts on Monday as you.</p>
      </section>
    </div>
  );
}
