// Brand partners → Requests (Tomer, 2 Dec 2026): every ticket of their brands, whoever asked ("Roei sees all of Efi's
// requests") — by brand, open / delivered, who asked, video / design, search; grouped by where it is.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, X, Loader2, Plus } from 'lucide-react';
import { useStudio } from '../../components/studio/writes';
import { meApi } from '../../lib/meService';
import PartnerShell, { usePartner, touchedOf, dueOf } from '../../components/partner/PartnerShell';
import { BrandChips, RequestRow, askedBy } from '../../components/partner/Requests';
import { Seg, CATEGORY } from '../../components/studio/Bits';

const GROUPS = [
  ['stuck', 'Stuck'], ['fixes', 'Fixes'], ['review', 'In review'], ['in_progress', 'Working'], ['queued', 'Pending'], ['paused', 'Paused'], ['other', 'Other'], ['delivered', 'Delivered'],
];

export default function PartnerRequests() {
  useEffect(() => { meApi.pageView('Brand · Requests'); }, []);
  return (
    <PartnerShell eyebrow="Particle Studio" title="Requests" sub="Every ticket for your brands — whoever asked for it.">
      <List />
    </PartnerShell>
  );
}

function List() {
  const nav = useNavigate();
  const { openTask } = useStudio();
  const { data } = usePartner();
  const [brand, setBrand] = useState('all');
  const [show, setShow] = useState('open');
  const [board, setBoard] = useState('all');
  const [who, setWho] = useState('all');
  const [q, setQ] = useState('');
  const today = data?.today || new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
  const brands = data?.brands || [];

  // who asked: everyone, each teammate, the Particle studio
  const askers = useMemo(() => {
    const m = new Map();
    for (const it of data?.items || []) { const a = askedBy(it, data); if (!m.has(a.key)) m.set(a.key, a.key === 'studio' || a.key.startsWith('studio') ? 'Particle studio' : a.label); }
    return [['all', 'Everyone'], ...[...m.entries()].filter(([k]) => k !== 'studio').sort((a, b) => (a[0] === 'me' ? -1 : b[0] === 'me' ? 1 : a[1].localeCompare(b[1]))), ...(m.has('studio') ? [['studio', 'Particle studio']] : [])];
  }, [data]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data?.items || []).filter(it => (brand === 'all' || it.brand?.label === brand)
      && (show === 'all' || (show === 'open' ? it.open : !it.open))
      && (board === 'all' || it.board === board)
      && (who === 'all' || askedBy(it, data).key === who)
      && (!needle || `${it.name} ${it.product?.label || ''}`.toLowerCase().includes(needle)));
  }, [data, brand, show, board, who, q]);
  const groups = useMemo(() => GROUPS.map(([k, label]) => {
    const list = rows.filter(it => (k === 'delivered' ? !it.open : it.open && (it.status?.category === k || (k === 'other' && !GROUPS.some(([g]) => g === it.status?.category)))));
    list.sort((a, b) => (k === 'delivered' ? String(touchedOf(b)).localeCompare(String(touchedOf(a))) : String(dueOf(a) || '9999').localeCompare(String(dueOf(b) || '9999'))));
    return { k, label, list };
  }).filter(g => g.list.length), [rows]);
  const counts = useMemo(() => ({ all: (data?.items || []).length, ...Object.fromEntries(brands.map(b => [b, (data?.items || []).filter(it => it.brand?.label === b).length])) }), [data, brands]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <BrandChips brands={brands} value={brand} onChange={setBrand} counts={counts} />
        <button type="button" onClick={() => nav('/new-ticket')} className="ml-auto flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-semibold text-white shadow-sm" style={{ background: '#0808f8' }}><Plus size={15} /> New ticket</button>
      </div>
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-gray-200 bg-white p-2">
        <label className="relative min-w-[180px] max-w-[320px] flex-1">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search tickets" className="w-full rounded-xl border border-transparent bg-gray-50 py-2 pl-9 pr-8 text-sm outline-none focus:border-gray-300 focus:bg-white" />
          {q && <button type="button" onClick={() => setQ('')} className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-400" aria-label="Clear search"><X size={14} /></button>}
        </label>
        <Seg value={show} onChange={setShow} options={[['open', 'Open'], ['done', 'Delivered'], ['all', 'All']]} />
        <Seg value={board} onChange={setBoard} options={[['all', 'Video + Design'], ['video', 'Video'], ['design', 'Design']]} />
        {askers.length > 2 && (
          <select value={who} onChange={e => setWho(e.target.value)} aria-label="Asked by" className="rounded-xl border border-gray-200 bg-white px-2.5 py-2 text-xs font-semibold text-gray-700">
            {askers.map(([k, label]) => <option key={k} value={k}>{k === 'all' ? 'Asked by: everyone' : `Asked by: ${label}`}</option>)}
          </select>
        )}
      </div>

      {!data && <div className="py-20 text-center text-gray-400"><Loader2 className="inline animate-spin" /></div>}
      {data && !groups.length && <div className="rounded-2xl border border-gray-200 bg-white py-12 text-center text-sm text-gray-500">No tickets here.</div>}
      {groups.map(g => (
        <section key={g.k}>
          <div className="mb-1.5 mt-2 flex items-center gap-2 px-1">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: g.k === 'queued' ? '#9aa1c7' : CATEGORY[g.k]?.color || '#c4c4c4' }} />
            <span className="text-[13px] font-bold text-[#030b2e]">{g.label}</span>
            <span className="text-xs tabular-nums text-gray-400">{g.list.length}</span>
          </div>
          <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
            {g.list.slice(0, g.k === 'delivered' ? 40 : 200).map(it => <RequestRow key={`${it.board}:${it.id}`} it={it} data={data} today={today} onOpen={openTask} />)}
          </div>
        </section>
      ))}
    </div>
  );
}
