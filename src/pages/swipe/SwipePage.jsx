import { useCallback, useEffect, useState } from 'react';
import { NavLink, Route, Routes } from 'react-router-dom';
import { Clapperboard } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useBrand } from '../../context/BrandContext';
import { swipeApi } from '../../lib/swipeService';
import { shown } from '../../lib/archived';
import Tickets from '../../components/swipe/Tickets';
import Ticket from '../../components/swipe/Ticket';
import RunRoute from '../../components/swipe/Drafts';
import Library from '../../components/swipe/Library';
import Admin from '../../components/swipe/Admin';
import '../../components/swipe/swipe.css';

/**
 * SWIPE 🃏 — Meta ad design generator: a design ticket from Monday → a finished first draft in Figma, in the right
 * file, page and spot, named the team's way. Admin only in the pilot (swipe.access). Spec: Tomer, 30 Nov 2026.
 */
export default function SwipePage() {
  const { isAdmin } = useAuth();
  const { brandId } = useBrand();
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);
  const notify = useCallback((text, bad = false) => setToast({ text, bad }), []);

  const load = useCallback(() => swipeApi.overview().then((o) => { setOverview(o); setError(null); }).catch(e => setError(e)), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!toast) return undefined; const t = setTimeout(() => setToast(null), 5000); return () => clearTimeout(t); }, [toast]);

  if (brandId && brandId !== 'particle') return <div className="p-10 text-center text-sm text-gray-500">Swipe works on Particle’s MEDIA files — switch to the Particle brand to use it.</div>;
  if (error?.status === 403) return <div className="p-10 text-center text-sm text-gray-500">{error.message}</div>;

  const onAir = overview?.mode === 'on_air';
  const kill = async () => {
    try { await swipeApi.kill(); await load(); notify('Back in Rehearsal. Runs on air stop at their next step.'); } catch (e) { notify(e.message, true); }
  };

  return (
    <div className="sw max-w-[2000px] mx-auto pb-10">
      <div className="sw-shell">
        {overview && !onAir && (
          <div className="sw-ribbon" role="status">
            <Clapperboard size={14} /> {shown('swipe-on-air') ? <><b>Rehearsal</b> — builds go to</> : 'Drafts go to'} the Captain Caption test file. Nothing is written to Monday.
          </div>
        )}
        <header className="sw-head">
          <h1 className="sw-display sw-title">Swipe</h1>
          <nav className="sw-nav" aria-label="Swipe">
            <NavLink end to="/swipe" className={({ isActive }) => (isActive ? 'on' : '')}>Tickets</NavLink>
            <NavLink to="/swipe/library" className={({ isActive }) => (isActive ? 'on' : '')}>Library</NavLink>
            {isAdmin && <NavLink to="/swipe/admin" className={({ isActive }) => (isActive ? 'on' : '')}>Backpanel</NavLink>}
          </nav>
          <span className="ml-auto flex items-center gap-2">
            {overview && (shown('swipe-on-air') || onAir) && (
              <span className="sw-modechip" title={onAir ? 'Writes to the real MEDIA files and Monday' : 'Writes only to the test file'}>
                <span className={`sw-lamp ${onAir ? 'on-air' : ''}`} /> {onAir ? 'On Air' : 'Rehearsal'}
              </span>
            )}
            {isAdmin && overview && (shown('swipe-on-air') || onAir) && (
              <button type="button" className="sw-kill" onClick={kill} disabled={!onAir} title={onAir ? 'Back to Rehearsal now — runs on air pause at their next step' : 'Already in Rehearsal'}>Kill</button>
            )}
          </span>
        </header>
        <div className="sw-body">
          {error && error.status !== 403 && <div className="sw-panel p-4 text-sm" style={{ color: 'var(--sw-kill)' }}>{error.message}</div>}
          <Routes>
            <Route index element={<Tickets overview={overview} notify={notify} />} />
            <Route path="t/:id" element={<Ticket overview={overview} notify={notify} isAdmin={isAdmin} />} />
            <Route path="t/:id/run/:runId" element={<RunRoute overview={overview} notify={notify} />} />
            <Route path="library" element={<Library notify={notify} />} />
            <Route path="admin/*" element={isAdmin ? <Admin overview={overview} reload={load} notify={notify} /> : <div className="sw-note">The backpanel is for Admins.</div>} />
          </Routes>
        </div>
      </div>
      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[80] px-4 py-2.5 rounded-full text-sm font-semibold shadow-lg text-white" style={{ background: toast.bad ? '#e2483d' : 'var(--brand-secondary, #0808f8)' }} role="status">{toast.text}</div>
      )}
    </div>
  );
}
