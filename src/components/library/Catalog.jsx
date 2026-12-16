import { useEffect, useRef, useState } from 'react';
import { Film, Music, ChevronRight, Tv, Smartphone } from 'lucide-react';
import { libraryApi } from '../../lib/libraryService';
import { groupCommercials, posterOf, Poster } from './parts';

// ── The catalog: one entry per commercial (sheet row or CP TV master), plus productions that only have other files ──
const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const SALE = /(\bsale\b|black friday|cyber|new year|memorial|july 4|4th of july|independence|labor day|father|mother|valentine|holiday|prime day|\bbfcm\b)/i;
const forGroups = (i) => i.specs?.for_groups || [];

/**
 * Each commercial with everything that belongs to it: its TV files (one per market), its digital versions — from the
 * production, or from a Monday "Digital Versions" ticket linked to it (Tomer, 16 Dec 2026) — and its sound stems.
 */
export function buildCatalog(productions, before, tickets = []) {
  const entries = [];
  const add = (e) => entries.push({ ...e, sale: SALE.test(e.title) || (!e.product && !e.production), productKey: fold(e.product) || null });
  const allDigital = [...productions.flatMap(p => p.items), ...before].filter(i => i.category === 'digital');
  const gidOf = (g) => g.key.slice(2); // 'g:<sheet group>' / 'i:<item id>' — what a ticket's match names
  const digitalFor = (gid, p) => allDigital.filter(i => forGroups(i).includes(gid) || (p && i.production_id === p.id && !forGroups(i).length));
  const ticketsFor = (gid, p) => tickets.filter(t => (t.match?.groups || []).includes(gid) || (p && t.match?.production_id === p.id && !(t.match?.groups || []).length));

  for (const p of productions) {
    const masters = p.items.filter(i => i.category === 'tv_master');
    const sound = p.items.filter(i => i.category === 'sound');
    const product = p.product_type?.[0] || null;
    for (const g of groupCommercials(masters)) {
      const gid = gidOf(g);
      add({ key: `${p.id}|${g.key}`, gid, title: g.title, duration: g.duration, notes: g.notes, product: g.product || product, production: p, items: g.items,
        digital: digitalFor(gid, p), sound, tickets: ticketsFor(gid, p), date: latest(g.items) || p.air_date || p.completed_at });
    }
    const digital = allDigital.filter(i => i.production_id === p.id);
    const own = tickets.filter(t => t.match?.production_id === p.id);
    if (!masters.length && (p.items.length || own.length)) {
      add({ key: p.id, gid: null, title: p.name, duration: null, notes: null, product, production: p, items: [], digital, sound, tickets: own,
        date: p.air_date || p.completed_at, productionOnly: true });
    }
  }
  for (const g of groupCommercials(before.filter(i => i.category === 'tv_master'))) {
    const gid = gidOf(g);
    add({ key: `before|${g.key}`, gid, title: g.title, duration: g.duration, notes: g.notes, product: g.product, production: null, items: g.items,
      digital: digitalFor(gid, null), sound: [], tickets: ticketsFor(gid, null), date: latest(g.items), suggestions: g.items[0].suggestions || [] });
  }
  return entries;
}
const latest = (items) => items.map(i => i.file_modified).filter(Boolean).sort().pop() || null;
export const onAir = (e) => e.items.some(i => i.on_air);
export const lengthBucket = (d) => (!d ? null : d <= 20 ? '15s' : d <= 45 ? '30s' : d <= 75 ? '60s' : '90s+');
const ASPECT_ORDER = ['9:16', '4:5', '1:1', '16:9'];
export const aspectsOf = (files) => [...new Set(files.map(i => i.specs?.aspect).filter(Boolean))].sort((a, b) => ASPECT_ORDER.indexOf(a) - ASPECT_ORDER.indexOf(b));
/** Digital versions only in a Dropbox folder CP can't list (an old ticket's /home/… path) still count. */
export const hasDigital = (e) => e.digital.length > 0 || e.tickets.some(t => t.folder_url);

/**
 * The browser-playable cut of a commercial, smallest first: TV masters are usually ProRes / multi-GB, so a digital
 * version stands in (16:9 first — it's the same picture as the TV spot).
 */
const PLAYABLE = new Set(['mp4', 'm4v', 'webm', 'mov']);
export function previewOf(e) {
  const ok = (i) => i.file_kind === 'video' && PLAYABLE.has(String(i.ext || '').toLowerCase()) && (Number(i.size_bytes) || 0) < 6e8;
  const rank = (i) => (i.specs?.aspect === '16:9' ? 0 : 1) * 10 + (String(i.ext).toLowerCase() === 'mp4' ? 0 : 1);
  return [...(e.items || []).filter(ok)].sort((a, b) => (Number(a.size_bytes) || 0) - (Number(b.size_bytes) || 0))[0]
    || [...(e.digital || []).filter(ok)].sort((a, b) => rank(a) - rank(b) || (Number(a.size_bytes) || 0) - (Number(b.size_bytes) || 0))[0]
    || null;
}

/** The poster, alive: rest on it and the commercial plays muted in place (the click opens the commercial). */
function HoverPoster({ e }) {
  const poster = posterOf([...e.items, ...e.digital]) || e.items[0] || { file_kind: 'video' };
  const clip = previewOf(e);
  const [src, setSrc] = useState(null);
  const [bad, setBad] = useState(false);
  const timer = useRef(null);
  const url = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const enter = () => {
    if (!clip || bad) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try {
        if (!url.current) url.current = (await libraryApi.downloadUrl(clip.id))?.url || null;
        if (url.current) setSrc(url.current);
      } catch { setBad(true); }
    }, 350);
  };
  const leave = () => { clearTimeout(timer.current); setSrc(null); };
  return (
    <span className="relative block w-[120px] h-[68px] rounded-xl overflow-hidden flex-none" onMouseEnter={enter} onMouseLeave={leave}>
      <Poster item={poster} className="w-full h-full" icon={Film} />
      {src && <video src={src} muted autoPlay playsInline loop className="absolute inset-0 w-full h-full object-cover" onError={() => { setBad(true); setSrc(null); }} />}
      {e.duration && <span className="absolute right-1 bottom-1 text-[10px] font-bold px-1.5 rounded" style={{ background: 'rgba(3,11,46,.8)' }}>{e.duration}s</span>}
    </span>
  );
}

/** What a commercial has, as plain labels (they aren't buttons — the whole row is). */
function Has({ icon: Icon, children, off, title }) {
  return (
    <span title={title} className={`inline-flex items-center gap-1.5 text-[12px] px-2.5 py-1 rounded-full whitespace-nowrap ${off ? 'trk-dim' : ''}`}
      style={{ background: off ? 'transparent' : 'rgba(255,255,255,.06)', border: `1px ${off ? 'dashed' : 'solid'} var(--trk-line)` }}>
      <Icon size={12} className={off ? '' : 'trk-muted'} />{children}
    </span>
  );
}

/**
 * One commercial in the list. One thing to do here: click it. Its page has the player and every file, labelled
 * (Tomer, 16 Dec 2026: "too many buttons — where do I click to do what?").
 */
export function CatalogRow({ e, onOpen }) {
  const live = onAir(e);
  const markets = [...new Map(e.items.filter(i => i.market).map(i => [i.market, i])).values()];
  const aspects = aspectsOf(e.digital);
  return (
    <button type="button" onClick={() => onOpen(e)} aria-label={`Open ${e.title}`}
      className="trk-glass w-full text-left p-3 md:p-3.5 flex items-center gap-4 transition-colors hover:!bg-white/[.07] focus-visible:outline focus-visible:outline-2 focus-visible:outline-white/60 group/row">
      <HoverPoster e={e} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 min-w-0">
          <span className="trk-title text-[22px] md:text-[24px] truncate">{e.title}</span>
          {live && <span className="trk-chip green !py-0.5 flex-none"><span className="w-1.5 h-1.5 rounded-full bg-current" />On air</span>}
        </span>
        <span className="block text-[12px] trk-muted truncate mt-0.5">
          {[e.product || (e.sale ? 'Sale' : 'All products'), e.production ? `${e.production.id} · ${e.production.name}` : 'Before 2026', e.notes].filter(Boolean).join(' · ')}
        </span>
        {/* Narrower screens: what it has, under the name */}
        <span className="flex xl:hidden flex-wrap gap-1.5 mt-2">
          {markets.length > 0 ? <Has icon={Tv}>TV {markets.map(m => m.market).join(' ')}</Has> : e.items.length > 0 && <Has icon={Tv}>TV master</Has>}
          <Has icon={Smartphone} off={!hasDigital(e)}>{hasDigital(e) ? `Digital${aspects.length ? ` ${aspects.join(' · ')}` : ''}` : 'No digital yet'}</Has>
          {e.sound.length > 0 && <Has icon={Music}>Sound</Has>}
        </span>
      </span>
      <span className="hidden xl:flex items-center gap-1.5 flex-none">
        {markets.length > 0 && (
          <Has icon={Tv} title="TV versions — one file per market (green = on air)">
            TV <span className="flex items-center gap-1.5 font-semibold">{markets.map(m => (
              <span key={m.market} className="inline-flex items-center gap-1">{m.on_air && <span className="w-1.5 h-1.5 rounded-full" style={{ background: '#2fd38a' }} />}{m.market}</span>
            ))}</span>
          </Has>
        )}
        {!markets.length && e.items.length > 0 && <Has icon={Tv} title="The TV master file">TV master</Has>}
        {e.productionOnly && !markets.length && <Has icon={Tv} off>No TV master yet</Has>}
        {hasDigital(e)
          ? <Has icon={Smartphone} title="Digital versions for Meta, YouTube & social">Digital{aspects.length ? <span className="font-semibold">{aspects.join(' · ')}</span> : null}</Has>
          : <Has icon={Smartphone} off title="No digital versions linked yet">No digital yet</Has>}
        {e.sound.length > 0 && <Has icon={Music} title="Sound stems">Sound</Has>}
      </span>
      <span className="flex items-center gap-0.5 text-[12px] font-semibold trk-muted group-hover/row:text-white flex-none">Open<ChevronRight size={15} /></span>
    </button>
  );
}
