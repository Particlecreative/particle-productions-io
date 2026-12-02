// Brand partners (Tomer, 2 Dec 2026): Efi & Roei run Clearstep, Levitas, Blurr and Biomella — "they are not Particle,
// they are other brands that ask tickets from the Particle studio". The frame every partner page shares: their brands'
// tickets (loaded once, refreshed every 2 minutes), a ticket panel where they read and comment (the server checks the
// ticket is one of their brands'), ?ticket=<id> from a notification, and — for admins / editors — a brand picker to see
// what a brand sees.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { studioApi } from '../../lib/studioService';
import { useMondayStatus, MondayChip } from '../studio/mondayMe';
import { StudioCtx, useMondayWrites } from '../studio/writes';
import TaskPanel from '../studio/TaskPanel';
import { BrandDots, StudioBrandPicker } from '../growth/BrandScope';

const PREVIEW_KEY = 'cp_partner_preview';
const PREVIEW_DEFAULT = ['Clearstep', 'Levitas', 'Biomella', 'Blurr'];
const CAN = { status: false, schedule: false, archive: false, comment: true, simple: false };
let cache = null;   // { key, data, at }

const Ctx = createContext({ data: null, error: null, loading: false, reload: () => {} });
export const usePartner = () => useContext(Ctx);
export const first = (n) => String(n || '').trim().split(/\s+/)[0];
export const dueOf = (it) => it.deadline || it.timeline?.to || null;
export const touchedOf = (it) => it.updated_at || it.status_since || it.created_at || '';
export const fmtDay = (d) => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '');

export default function PartnerShell({ eyebrow, title, sub, children }) {
  const { user, isBrand } = useAuth();
  const writes = useMondayWrites({ readOnly: true });
  useMondayStatus();
  const [params, setParams] = useSearchParams();
  const [preview, setPreviewState] = useState(() => {
    if (isBrand) return null;
    try { return JSON.parse(sessionStorage.getItem(PREVIEW_KEY) || 'null') || PREVIEW_DEFAULT; } catch { return PREVIEW_DEFAULT; }
  });
  const setPreview = (b) => { setPreviewState(b); try { sessionStorage.setItem(PREVIEW_KEY, JSON.stringify(b)); } catch { /* private window */ } };
  const key = isBrand ? `me:${user?.id}` : `preview:${(preview || []).join(',')}`;
  const [data, setData] = useState(() => (cache?.key === key ? cache.data : null));
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const reload = useCallback(async (force = false) => {
    if (!isBrand && !preview?.length) { setData({ brands: [], team: [], items: [], people: {}, boards: {} }); return; }
    setLoading(true); setError(null);
    try {
      const d = await studioApi.brandRequests({ force, brands: isBrand ? null : preview });
      cache = { key, data: d, at: Date.now() }; setData(d);
    } catch (e) { setError(e.message); } finally { setLoading(false); }
  }, [isBrand, preview, key]);
  useEffect(() => { if (!(cache?.key === key && Date.now() - cache.at < 120000)) reload(); else setData(cache.data); }, [key, reload]);
  useEffect(() => {   // live: every 2 minutes while the page is visible
    const t = setInterval(() => { if (document.visibilityState === 'visible') reload(); }, 120000);
    return () => clearInterval(t);
  }, [reload]);

  // the ticket panel — opened from a row, or from a notification (?ticket=<id>)
  const [panel, setPanel] = useState(null);
  const openTask = useCallback((it) => setPanel({ it }), []);
  const ticketParam = params.get('ticket');
  useEffect(() => {
    if (!ticketParam || !data?.items) return;
    const it = data.items.find(x => String(x.id) === ticketParam);
    if (it) setPanel({ it });
    const next = new URLSearchParams(params); next.delete('ticket'); setParams(next, { replace: true });
  }, [ticketParam, data]);   // eslint-disable-line react-hooks/exhaustive-deps
  const ctx = useMemo(() => ({ writes, openTask, readOnly: true }), [writes, openTask]);
  const panelCtx = useMemo(() => ({ ...ctx, can: CAN }), [ctx]);
  const value = useMemo(() => ({ data, error, loading, reload }), [data, error, loading, reload]);
  const brands = data?.brands || (isBrand ? user?.studio_brands : preview) || [];

  return (
    <Ctx.Provider value={value}>
      <StudioCtx.Provider value={ctx}>
        <div className="mx-auto max-w-[1500px] pb-16">
          {!isBrand && (
            <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-dashed border-[#0808f8]/40 bg-[#0808f8]/[0.04] px-3 py-2 text-xs text-gray-600">
              <span className="font-semibold text-[#0808f8]">What a brand partner sees —</span> pick the brands:
              <StudioBrandPicker compact value={preview || []} onChange={setPreview} />
            </div>
          )}
          <div className="mb-5 flex flex-wrap items-end gap-x-3 gap-y-2">
            <div className="min-w-0 flex-1 basis-[240px]">
              <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#0808f8]">{eyebrow || 'Particle Studio'}</div>
              <h1 className="mt-1 break-words font-black uppercase leading-none text-[34px] sm:text-[48px]" style={{ fontFamily: '"Sofia Sans Extra Condensed", sans-serif', color: '#030b2e' }}>{title}</h1>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                <BrandDots brands={brands} />
                {sub && <span className="text-sm text-gray-500">{sub}</span>}
              </div>
            </div>
            <MondayChip title="Connect your Monday — what you write here lands on Monday as you" />
          </div>
          {children}
        </div>
        {panel && (
          <StudioCtx.Provider value={panelCtx}>
            <TaskPanel it={panel.it} data={data} onClose={() => setPanel(null)} />
          </StudioCtx.Provider>
        )}
        {writes.toastEl}
      </StudioCtx.Provider>
    </Ctx.Provider>
  );
}
