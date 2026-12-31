import { lazy, Suspense, useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { BrandProvider } from './context/BrandContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { CurrencyProvider } from './context/CurrencyContext';
import { NotificationsProvider } from './context/NotificationsContext';
import { ListsProvider } from './context/ListsContext';
import { DarkModeProvider, useDarkMode } from './context/DarkModeContext';
import { initializeData } from './lib/dataService';
import ErrorBoundary from './components/ui/ErrorBoundary';
import GlobalSearch from './components/ui/GlobalSearch';
import UpdateBanner from './components/ui/UpdateBanner';

import Login from './pages/Login';
import AppShell from './components/layout/AppShell';
import Dashboard from './pages/Dashboard';
import ProductionBoard from './pages/ProductionBoard';
import Financial from './pages/Financial';
import Accounting from './pages/Accounting';
import Invoices from './pages/Invoices';
import Settings from './pages/Settings';
import Users from './pages/Users';
import OnboardingGate from './components/OnboardingGate';
import History from './pages/History';
import Contracts from './pages/Contracts';
import Suppliers from './pages/Suppliers';
import StudioTickets from './pages/StudioTickets';
import SupplierForm from './pages/SupplierForm';
import CCPaymentForm from './pages/CCPaymentForm';
import CastingRights from './pages/CastingRights';
import Gantts from './pages/Gantts';
import CallSheets from './pages/CallSheets';
import FormClosed from './pages/FormClosed';
import { ARCHIVED_PAGES, ARCHIVED_FORMS } from './lib/archived';
import Manual from './pages/Manual';
import ContractSign from './pages/ContractSign';
import WeeklySharePage from './pages/WeeklySharePage';
import Scripts from './pages/Scripts';
import ScriptSharePage from './pages/ScriptSharePage';
import Tasks from './pages/Tasks';

// Creative Weekly is code-split: its deck engine + `motion` never touch the main bundle.
// After a deploy an open tab may request chunk hashes that no longer exist — reload once.
function lazyPage(loader) {
  const key = 'cp_chunk_reload';
  return lazy(() => loader().then((mod) => { sessionStorage.removeItem(key); return mod; }).catch((err) => {
    if (!sessionStorage.getItem(key)) {
      sessionStorage.setItem(key, '1');
      window.location.reload();
      return new Promise(() => {});
    }
    sessionStorage.removeItem(key);
    throw err;
  }));
}
const StudioPage = lazyPage(() => import('./pages/studio/StudioPage'));
const TrackerPage = lazyPage(() => import('./pages/tracker/TrackerPage'));
const LibraryPage = lazyPage(() => import('./pages/library/LibraryPage'));
const CreativeReportsPage = lazyPage(() => import('./pages/creative/CreativeReportsPage'));
const TicketRequestPage = lazyPage(() => import('./pages/studio/TicketRequestPage'));
const CreativeReportEditorPage = lazyPage(() => import('./pages/creative/CreativeReportEditorPage'));
const CreativeReportPresentPage = lazyPage(() => import('./pages/creative/CreativeReportPresentPage'));
const CreativeReportSharePage = lazyPage(() => import('./pages/creative/CreativeReportSharePage'));
const FinancePage = lazyPage(() => import('./pages/finance/FinancePage'));
const CaptainPage = lazyPage(() => import('./pages/captain/CaptainPage'));
const MediumPage = lazyPage(() => import('./pages/medium/MediumPage'));
const SwipePage = lazyPage(() => import('./pages/swipe/SwipePage'));
const FinanceViewPage = lazyPage(() => import('./pages/finance/FinanceViewPage'));
const CreativeStudioPage = lazyPage(() => import('./pages/growth/CreativeStudio'));
const NewTicketPage = lazyPage(() => import('./pages/growth/NewTicketPage'));
const CampaignTrackerPage = lazyPage(() => import('./pages/growth/CampaignTrackerPage'));
const AdsLibraryPage = lazyPage(() => import('./pages/growth/AdsLibraryPage'));
const PartnerHome = lazyPage(() => import('./pages/partner/PartnerHome'));
const PartnerRequests = lazyPage(() => import('./pages/partner/PartnerRequests'));
const PartnerAds = lazyPage(() => import('./pages/partner/PartnerAds'));
const TvProductionsPage = lazyPage(() => import('./pages/growth/TvProductionsPage'));
const TvLibraryPage = lazyPage(() => import('./pages/growth/TvLibraryPage'));
const OnAirPage = lazyPage(() => import('./pages/onair/OnAirPage'));
const GrowthWelcome = lazyPage(() => import('./pages/growth/Welcome'));
const JoinPage = lazyPage(() => import('./pages/Join'));   // a personal invite link (29 Nov 2026)
const TeamActivityPage = lazyPage(() => import('./pages/growth/TeamActivity'));
// Creative team (25 Nov 2026)
const CreativeHomePage = lazyPage(() => import('./pages/creative-team/CreativeHome'));
const MyStudioPage = lazyPage(() => import('./pages/creative-team/MyStudio'));
const MyAfterlifePage = lazyPage(() => import('./pages/creative-team/MyAfterlife'));
const TeamWeeklyPage = lazyPage(() => import('./pages/creative-team/TeamWeekly'));
const MyReelPage = lazyPage(() => import('./pages/creative-team/MyReel'));
const BrandKitPage = lazyPage(() => import('./pages/creative-team/BrandKit'));
const PasswordsPage = lazyPage(() => import('./pages/studio/Passwords'));
const MyHRPage = lazyPage(() => import('./pages/hr/MyHR'));
const HRPanelPage = lazyPage(() => import('./pages/hr/HRPanel'));
const TimeTrackingPage = lazyPage(() => import('./pages/timetrack/TimeTracking'));
const ProductionsViewPage = lazyPage(() => import('./pages/creative-team/ProductionsView'));
const ScriptSetPage = lazyPage(() => import('./pages/ScriptSetPage'));   // on set: the shot list on a phone (1 Dec 2026)

function DeckSplash() {
  return (
    <div style={{ position: 'fixed', inset: 0, background: '#030b2e', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ width: 44, height: 44, borderRadius: 99, border: '3px solid rgba(140,147,255,.25)', borderTopColor: '#8c93ff', animation: 'spin 0.9s linear infinite' }} />
    </div>
  );
}
const lazyEl = (el, fallback = null) => <Suspense fallback={fallback}>{el}</Suspense>;

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (e) => {
    if (!sessionStorage.getItem('cp_chunk_reload')) {
      e.preventDefault();
      sessionStorage.setItem('cp_chunk_reload', '1');
      window.location.reload();
    }
  });
}

// Growth team (17 Nov 2026): one place — every other page sends them to the Growth Studio (the API refuses the rest anyway)
const GROWTH_PATHS = ['/creative-studio', '/medium', '/new-ticket', '/campaigns', '/on-air', '/ads-library', '/tv-productions', '/tv-library', '/growth', '/my-hr', '/welcome', '/manual'];

// Creative team — video editors & designers (25 Nov 2026): their own CP. Home, their Studio, briefs, tickets, productions
// and libraries without money, On Air without money, My AFTERLIFE, the team's weekly (viewer only), Monday, Manual.
const CREATIVE_PATHS = ['/home', '/my-studio', '/my-reel', '/medium', '/new-ticket', '/productions-view', '/tv-library', '/ads-library', '/on-air', '/my-afterlife', '/team-weekly', '/brand-kit', '/passwords', '/my-hr', '/welcome', '/manual'];
const CREATIVE_RE = [/^\/creative-reports\/[0-9a-f-]{36}\/present$/];   // the team deck, presented

// Brand partners (2 Dec 2026): other brands ordering work from the studio — their Home, Requests, Ads Library, New ticket
const BRAND_PATHS = ['/partner', '/new-ticket', '/welcome', '/manual'];

function ProtectedRoute({ children, adminOnly = false, blockForAccounting = false, blockForStudio = false }) {
  const { user, loading, isAdmin, isAccounting, isStudio, isGrowth, isCreative, isBrand } = useAuth();
  const location = useLocation();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  if (isGrowth && !GROWTH_PATHS.some(p => location.pathname === p || location.pathname.startsWith(`${p}/`))) return <Navigate to="/creative-studio" replace />;
  if (isBrand && !BRAND_PATHS.some(p => location.pathname === p || location.pathname.startsWith(`${p}/`))) return <Navigate to="/partner" replace />;
  if (isCreative && !CREATIVE_PATHS.some(p => location.pathname === p || location.pathname.startsWith(`${p}/`)) && !CREATIVE_RE.some(re => re.test(location.pathname))) return <Navigate to="/home" replace />;
  if (adminOnly && !isAdmin) return <Navigate to="/" replace />;
  if (blockForAccounting && isAccounting) return <Navigate to="/financial" replace />;
  if (blockForStudio && isStudio) return <Navigate to="/" replace />;
  // People who joined from an invite / the creative team: Monday + BambooHR first (29 Nov 2026)
  return isAdmin ? children : <OnboardingGate>{children}</OnboardingGate>;
}

function AppRoutes() {
  const { user, loading } = useAuth();
  const { toggle: toggleDark } = useDarkMode();
  const navigate = useNavigate();
  const location = useLocation();
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);

  // Global keyboard shortcuts
  useEffect(() => {
    function handleKey(e) {
      const tag = document.activeElement?.tagName?.toLowerCase();
      const isEditing = ['input', 'textarea', 'select'].includes(tag) ||
        document.activeElement?.isContentEditable;

      // Ctrl+K / ⌘K — global search (always works)
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        setGlobalSearchOpen(true);
        return;
      }

      if (isEditing) return;

      // D — toggle dark mode
      if (e.key === 'd' || e.key === 'D') { toggleDark(); return; }

      // N — new production (dashboard only)
      if ((e.key === 'n' || e.key === 'N') && location.pathname === '/') {
        window.dispatchEvent(new CustomEvent('open-new-production'));
        return;
      }

      // / — open global search
      if (e.key === '/') { e.preventDefault(); setGlobalSearchOpen(true); return; }
    }
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [toggleDark, location.pathname]);

  // Header button fires this event to open the same command palette
  useEffect(() => {
    function handleOpen() { setGlobalSearchOpen(true); }
    window.addEventListener('open-global-search', handleOpen);
    return () => window.removeEventListener('open-global-search', handleOpen);
  }, []);

  return (
    <>
      <GlobalSearch open={globalSearchOpen} onClose={() => setGlobalSearchOpen(false)} />
      <UpdateBanner />
      <Routes>
        <Route path="/login" element={loading ? null : (user ? <Navigate to="/" replace /> : <Login />)} />
        <Route path="/join/:token" element={<ErrorBoundary>{lazyEl(<JoinPage />)}</ErrorBoundary>} />
        <Route path="/" element={<ProtectedRoute blockForAccounting><AppShell><ErrorBoundary><Dashboard /></ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/production/:id" element={<ProtectedRoute><AppShell><ErrorBoundary><ProductionBoard /></ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/financial" element={<ProtectedRoute blockForStudio><AppShell><ErrorBoundary><Financial /></ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/accounting" element={<ProtectedRoute blockForStudio><AppShell><ErrorBoundary><Accounting /></ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/invoices" element={<ProtectedRoute blockForStudio><AppShell><ErrorBoundary><Invoices /></ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/settings" element={<ProtectedRoute adminOnly><AppShell><ErrorBoundary><Settings /></ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/users" element={<ProtectedRoute adminOnly><AppShell><ErrorBoundary><Users /></ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/history" element={<ProtectedRoute blockForStudio><AppShell><ErrorBoundary><History /></ErrorBoundary></AppShell></ProtectedRoute>} />
        {/* The Library replaced Links */}
        <Route path="/links" element={<Navigate to="/library" replace />} />
        <Route path="/contracts" element={<ProtectedRoute blockForStudio><AppShell><ErrorBoundary><Contracts /></ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/suppliers" element={ARCHIVED_PAGES.has('/suppliers') ? <Navigate to="/" replace /> : <ProtectedRoute blockForStudio><AppShell><ErrorBoundary><Suppliers /></ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/studio-tickets" element={ARCHIVED_PAGES.has('/studio-tickets') ? <Navigate to="/studio" replace /> : <ProtectedRoute><AppShell><ErrorBoundary><StudioTickets /></ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/library" element={<ProtectedRoute blockForAccounting><AppShell><ErrorBoundary>{lazyEl(<LibraryPage />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        {/* Growth team (17 Nov 2026): each page is its own entry in the left panel */}
        <Route path="/growth" element={<Navigate to="/creative-studio" replace />} />
        <Route path="/creative-studio" element={<ProtectedRoute blockForAccounting><AppShell><ErrorBoundary>{lazyEl(<CreativeStudioPage />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/new-ticket" element={<ProtectedRoute blockForAccounting><AppShell><ErrorBoundary>{lazyEl(<NewTicketPage />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/campaigns" element={<ProtectedRoute blockForAccounting><AppShell><ErrorBoundary>{lazyEl(<CampaignTrackerPage />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/ads-library" element={<ProtectedRoute blockForAccounting><AppShell><ErrorBoundary>{lazyEl(<AdsLibraryPage />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        {/* Brand partners (2 Dec 2026) — admins / editors can open these too, to see what a brand sees */}
        <Route path="/partner" element={<ProtectedRoute blockForAccounting><AppShell><ErrorBoundary>{lazyEl(<PartnerHome />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/partner/requests" element={<ProtectedRoute blockForAccounting><AppShell><ErrorBoundary>{lazyEl(<PartnerRequests />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/partner/ads" element={<ProtectedRoute blockForAccounting><AppShell><ErrorBoundary>{lazyEl(<PartnerAds />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/tv-productions" element={<ProtectedRoute blockForAccounting><AppShell><ErrorBoundary>{lazyEl(<TvProductionsPage />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/tv-library" element={<ProtectedRoute blockForAccounting><AppShell><ErrorBoundary>{lazyEl(<TvLibraryPage />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/on-air" element={<ProtectedRoute blockForAccounting><AppShell><ErrorBoundary>{lazyEl(<OnAirPage />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/welcome" element={<ProtectedRoute><AppShell><ErrorBoundary>{lazyEl(<GrowthWelcome />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        {/* Creative team (25 Nov 2026) */}
        <Route path="/home" element={<ProtectedRoute blockForAccounting><AppShell><ErrorBoundary>{lazyEl(<CreativeHomePage />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/my-studio" element={<ProtectedRoute blockForAccounting><AppShell><ErrorBoundary>{lazyEl(<MyStudioPage />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/my-afterlife" element={<ProtectedRoute blockForAccounting><AppShell><ErrorBoundary>{lazyEl(<MyAfterlifePage />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/team-weekly" element={<ProtectedRoute blockForAccounting><AppShell><ErrorBoundary>{lazyEl(<TeamWeeklyPage />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/my-reel" element={<ProtectedRoute blockForAccounting><AppShell><ErrorBoundary>{lazyEl(<MyReelPage />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/brand-kit" element={<ProtectedRoute blockForAccounting><AppShell><ErrorBoundary>{lazyEl(<BrandKitPage />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/passwords" element={<ProtectedRoute blockForAccounting><AppShell><ErrorBoundary>{lazyEl(<PasswordsPage />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/my-hr" element={<ProtectedRoute><AppShell><ErrorBoundary>{lazyEl(<MyHRPage />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/hr" element={<ProtectedRoute adminOnly><AppShell><ErrorBoundary>{lazyEl(<HRPanelPage />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/time-tracking" element={<ProtectedRoute blockForAccounting blockForStudio><AppShell><ErrorBoundary>{lazyEl(<TimeTrackingPage />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/productions-view" element={<ProtectedRoute blockForAccounting><AppShell><ErrorBoundary>{lazyEl(<ProductionsViewPage />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/activity" element={<ProtectedRoute adminOnly><AppShell><ErrorBoundary>{lazyEl(<TeamActivityPage />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/tracker" element={<ProtectedRoute blockForAccounting blockForStudio><AppShell><ErrorBoundary>{lazyEl(<TrackerPage />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/studio" element={<ProtectedRoute blockForAccounting blockForStudio><AppShell><ErrorBoundary>{lazyEl(<StudioPage />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/captain" element={<ProtectedRoute blockForAccounting blockForStudio><AppShell><ErrorBoundary>{lazyEl(<CaptainPage />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/medium" element={<ProtectedRoute blockForAccounting blockForStudio><AppShell><ErrorBoundary>{lazyEl(<MediumPage />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/swipe/*" element={<ProtectedRoute blockForAccounting blockForStudio><AppShell><ErrorBoundary>{lazyEl(<SwipePage />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/gantts" element={<ProtectedRoute blockForAccounting blockForStudio><AppShell><ErrorBoundary><Gantts /></ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/casting-rights" element={<ProtectedRoute blockForStudio><AppShell><ErrorBoundary><CastingRights /></ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/call-sheets" element={ARCHIVED_PAGES.has('/call-sheets') ? <Navigate to="/" replace /> : <ProtectedRoute blockForAccounting blockForStudio><AppShell><ErrorBoundary><CallSheets /></ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/manual" element={<ProtectedRoute><AppShell><ErrorBoundary><Manual /></ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/tasks" element={<ProtectedRoute><AppShell><ErrorBoundary><Tasks /></ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/creative-reports" element={<ProtectedRoute blockForAccounting blockForStudio><AppShell><ErrorBoundary>{lazyEl(<CreativeReportsPage />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/creative-reports/:id" element={<ProtectedRoute blockForAccounting blockForStudio><AppShell><ErrorBoundary>{lazyEl(<CreativeReportEditorPage />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/creative-reports/:id/present" element={<ProtectedRoute blockForAccounting blockForStudio><ErrorBoundary>{lazyEl(<CreativeReportPresentPage />, <DeckSplash />)}</ErrorBoundary></ProtectedRoute>} />
        <Route path="/creative-report/:token" element={<ErrorBoundary>{lazyEl(<CreativeReportSharePage />, <DeckSplash />)}</ErrorBoundary>} />
        <Route path="/finance" element={<ProtectedRoute adminOnly><AppShell><ErrorBoundary>{lazyEl(<FinancePage />)}</ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/finance-view" element={<ErrorBoundary>{lazyEl(<FinanceViewPage />)}</ErrorBoundary>} />
        {/* Public forms — no auth required */}
        <Route path="/supplier-form/:productionId" element={ARCHIVED_FORMS.has('supplier-form') ? <FormClosed /> : <SupplierForm />} />
        <Route path="/cc-payment/:productionId" element={ARCHIVED_FORMS.has('card-form') ? <FormClosed /> : <CCPaymentForm />} />
        <Route path="/sign/:contractId/:token" element={<ErrorBoundary><ContractSign /></ErrorBoundary>} />
        <Route path="/weekly/:token" element={<WeeklySharePage />} />
        <Route path="/request/:token" element={<ErrorBoundary>{lazyEl(<TicketRequestPage />, <div className="min-h-screen" style={{ background: '#f5f6fb' }} />)}</ErrorBoundary>} />
        <Route path="/script/:token" element={<ScriptSharePage />} />
        <Route path="/scripts" element={<ProtectedRoute blockForAccounting><AppShell><ErrorBoundary><Scripts /></ErrorBoundary></AppShell></ProtectedRoute>} />
        <Route path="/scripts/:id/set" element={<ProtectedRoute blockForAccounting><ErrorBoundary>{lazyEl(<ScriptSetPage />)}</ErrorBoundary></ProtectedRoute>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}

export default function App() {
  useEffect(() => { initializeData(); }, []);

  return (
    <DarkModeProvider>
      <BrandProvider>
        <AuthProvider>
          <ListsProvider>
            <CurrencyProvider>
              <BrowserRouter>
                <NotificationsWrapper />
              </BrowserRouter>
            </CurrencyProvider>
          </ListsProvider>
        </AuthProvider>
      </BrandProvider>
    </DarkModeProvider>
  );
}

function NotificationsWrapper() {
  return (
    <NotificationsProvider>
      <AppRoutes />
    </NotificationsProvider>
  );
}
