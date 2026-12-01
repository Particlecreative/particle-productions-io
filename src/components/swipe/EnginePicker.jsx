import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Loader2, RefreshCw, Search, Zap } from 'lucide-react';
import { swipeApi } from '../../lib/swipeService';
import './enginePicker.css';

// Tomer, 1 Dec 2026: "choose which engine and how many credits it will cost, with Higgsfield's UX/UI — embedded live".
// The engines and their prices come from Higgsfield (read daily); the price of the exact settings is asked live.

// one engine list per API for every picker on the page (Swipe's, or Scripts' — Tomer, 1 Dec 2026)
const shared = new Map();   // api → { at, promise }
export function loadEngines(force = false, api = swipeApi) {
  const hit = shared.get(api);
  if (!force && hit && Date.now() - hit.at < 60000) return hit.promise;
  const promise = api.engines();
  shared.set(api, { at: Date.now(), promise });
  promise.catch(() => shared.delete(api));
  return promise;
}

const TINT = { Google: ['#4f8cff', '#7b5cff'], OpenAI: ['#0fb58e', '#0a7a68'], Bytedance: ['#ff5c7a', '#ff9f43'], Higgsfield: ['#c8f53a', '#5ad17a'], 'Black Forest Labs': ['#9aa0b4', '#4b5068'], Kling: ['#ffb43a', '#ff6a3a'], xAI: ['#e6e6e6', '#7d7d7d'], Ideogram: ['#a46bff', '#ff6bd6'], MiniMax: ['#ff6b6b', '#ffb36b'] };
const tile = (p) => { const [a, b] = TINT[p] || ['#5c6177', '#2b2f42']; return { background: `linear-gradient(135deg, ${a}, ${b})` }; };
const credits = (n) => (n == null ? '—' : Number.isInteger(n) ? String(n) : n.toFixed(1));
const LABEL = { resolution: 'Resolution', quality: 'Quality', variant: 'Variant', mode: 'Mode' };
const ago = (iso) => { if (!iso) return 'never'; const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000); return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };

/** A setting as Higgsfield shows it: a little segmented control (or a menu when there are many options). */
function Setting({ p, value, onChange }) {
  if (p.options.length <= 4) {
    return (
      <div className="hf-seg" role="radiogroup" aria-label={LABEL[p.name] || p.name}>
        {p.options.map(o => <button key={o} type="button" role="radio" aria-checked={value === o} className={value === o ? 'on' : ''} onClick={() => onChange(o)}>{o}</button>)}
      </div>
    );
  }
  return (
    <label className="hf-select">
      <span>{LABEL[p.name] || p.name}</span>
      <select value={value} onChange={e => onChange(e.target.value)}>{p.options.map(o => <option key={o} value={o}>{o}</option>)}</select>
    </label>
  );
}

/**
 * The generation bar. value: { model, params } · count: how many pictures the button makes · onGo(choice, quote).
 * compact: the small version (regenerate one variation). admin: shows "Refresh from Higgsfield".
 */
export default function EnginePicker({ value, onChange, count = 1, goLabel = 'Generate', onGo, busy = false, disabled = false, compact = false, admin = false, notify, api = swipeApi, sizeNote = 'Prices are per 9:16 picture at default settings; the bar shows the price for yours.' }) {
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('ads');
  const [quote, setQuote] = useState(null);
  const [quoting, setQuoting] = useState(false);
  const box = useRef(null);

  useEffect(() => { let gone = false; loadEngines(false, api).then(d => { if (!gone) setData(d); }).catch(e => notify?.(e.message, true)); return () => { gone = true; }; }, [notify, api]);
  useEffect(() => {
    if (!data?.refreshing) return undefined;
    const t = setInterval(() => loadEngines(true, api).then(setData).catch(() => null), 8000);
    return () => clearInterval(t);
  }, [data?.refreshing]);
  const engines = useMemo(() => data?.engines || [], [data]);
  const choice = value?.model ? value : data?.choice;
  const engine = engines.find(e => e.id === choice?.model) || engines.find(e => e.id === 'nano_banana_pro') || engines[0];
  const params = useMemo(() => {
    const out = {};
    for (const p of engine?.params || []) {
      const want = choice?.params?.[p.name];
      out[p.name] = want != null && p.options.includes(String(want)) ? String(want) : p.name === 'resolution' && p.options.includes('2k') ? '2k' : p.default;
    }
    return out;
  }, [engine, choice]);
  const set = (model, nextParams) => onChange?.({ model, params: nextParams });

  // the live price for these exact settings
  const pkey = engine ? JSON.stringify([engine.id, params]) : '';
  useEffect(() => {
    if (!engine) return undefined;
    let gone = false;
    setQuoting(true);
    const t = setTimeout(() => api.quote(engine.id, params).then(r => { if (!gone) setQuote(r.credits); }).catch(() => { if (!gone) setQuote(engine.credits); }).finally(() => { if (!gone) setQuoting(false); }), 250);
    return () => { gone = true; clearTimeout(t); };
  }, [pkey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  const shown = engines.filter((e) => {
    if (q && !`${e.name} ${e.provider} ${e.description} ${(e.tags || []).join(' ')}`.toLowerCase().includes(q.toLowerCase())) return false;
    if (filter === 'ads') return e.good_text || e.elements;
    if (filter === 'new') return e.new;
    if (filter === 'elements') return e.elements;
    return true;
  });
  const each = quote ?? engine?.credits ?? null;
  const total = each != null && count > 0 ? Math.round(each * count * 10) / 10 : null;
  const refresh = async () => { try { const r = await api.refreshEngines(); notify?.(r.note); setData(d => ({ ...d, refreshing: true })); } catch (e) { notify?.(e.message, true); } };

  if (!data) return <div className={`hf-bar ${compact ? 'compact' : ''}`}><Loader2 size={14} className="animate-spin" /> <span className="hf-dim">Reading Higgsfield’s engines…</span></div>;
  if (!engines.length) return <div className={`hf-bar ${compact ? 'compact' : ''}`}><Loader2 size={14} className="animate-spin" /> <span className="hf-dim">{data.refreshing ? 'Reading Higgsfield’s engines for the first time — about a minute…' : 'No engines yet — refresh from the backpanel.'}</span></div>;

  return (
    <div className={`hf-bar ${compact ? 'compact' : ''}`} ref={box}>
      <button type="button" className="hf-engine" onClick={() => setOpen(o => !o)} aria-expanded={open} aria-haspopup="listbox">
        <span className="hf-tile" style={tile(engine?.provider)}>{(engine?.provider || '?')[0]}</span>
        <span className="min-w-0 text-left">
          <span className="hf-engine-name">{engine?.name}</span>
          {!compact && <span className="hf-dim block text-[11px] leading-tight truncate">{engine?.provider}</span>}
        </span>
        <ChevronDown size={14} className="hf-dim" />
      </button>
      {(engine?.params || []).map(p => <Setting key={p.name} p={p} value={params[p.name]} onChange={(v) => set(engine.id, { ...params, [p.name]: v })} />)}
      <div className="hf-spacer" />
      {!compact && count > 1 && <span className="hf-dim text-[12px] whitespace-nowrap">{count} × {quoting ? '…' : credits(each)}</span>}
      {onGo && (
        <button type="button" className="hf-go" disabled={disabled || busy || !engine} onClick={() => onGo({ model: engine.id, params }, { each, total })}>
          {busy ? <Loader2 size={15} className="animate-spin" /> : null}
          {goLabel}
          <span className="hf-cost"><Zap size={12} fill="currentColor" /> {quoting ? '…' : credits(total)}</span>
        </button>
      )}

      {open && (
        <div className="hf-pop" role="listbox" aria-label="Picture engines">
          <div className="hf-pop-head">
            <div>
              <div className="hf-pop-title">Picture engines</div>
              <div className="hf-dim text-[11px]">Live from Higgsfield · updated {ago(data.meta?.refreshed_at)}{data.refreshing ? ' · refreshing…' : ''}</div>
            </div>
            <span className="ml-auto flex items-center gap-2">
              {data.meta?.balance?.credits != null && <span className="hf-balance"><Zap size={11} fill="currentColor" /> {Math.round(data.meta.balance.credits).toLocaleString()} left</span>}
              {admin && <button type="button" className="hf-icon" title="Refresh from Higgsfield now" onClick={refresh} disabled={data.refreshing}><RefreshCw size={13} className={data.refreshing ? 'animate-spin' : ''} /></button>}
            </span>
          </div>
          <div className="hf-search"><Search size={13} /><input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Search engines" /></div>
          <div className="hf-filters">
            {[['ads', 'Good for ads'], ['all', `All ${engines.length}`], ['new', `New${engines.some(e => e.new) ? ` ${engines.filter(e => e.new).length}` : ''}`], ['elements', 'Takes elements']].map(([k, l]) => (
              <button key={k} type="button" className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{l}</button>
            ))}
          </div>
          <div className="hf-list">
            {shown.map(e => (
              <button key={e.id} type="button" role="option" aria-selected={e.id === engine?.id} className={`hf-row ${e.id === engine?.id ? 'on' : ''}`}
                onClick={() => { set(e.id, {}); setOpen(false); }}>
                <span className="hf-tile big" style={tile(e.provider)}>{(e.provider || '?')[0]}</span>
                <span className="min-w-0 flex-1 text-left">
                  <span className="flex items-center gap-1.5">
                    <span className="hf-row-name">{e.name}</span>
                    {e.new && <span className="hf-badge new">NEW</span>}
                    {e.elements && <span className="hf-badge">Elements</span>}
                  </span>
                  <span className="hf-dim block text-[12px] leading-snug line-clamp-2">{e.description || e.purpose || e.provider}</span>
                </span>
                <span className="hf-price"><Zap size={11} fill="currentColor" /> {credits(e.credits)}</span>
                {e.id === engine?.id && <Check size={14} className="hf-lime" />}
              </button>
            ))}
            {!shown.length && <div className="hf-dim text-[12px] p-4 text-center">Nothing matches.</div>}
          </div>
          <div className="hf-pop-foot hf-dim">{sizeNote}</div>
        </div>
      )}
    </div>
  );
}
