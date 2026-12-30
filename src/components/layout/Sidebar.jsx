import { useState, useEffect } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, DollarSign, BookOpen, Settings, Users, ChevronLeft, ChevronRight,
  History, FileText, FileSignature, Clapperboard, Users2, GripVertical,
  GanttChartSquare, Check, Star, Sun, Moon, Grid3x3, X as XIcon, Scroll, CheckSquare, Presentation, Radar, Library, Landmark, SpellCheck, Sparkles,
  EyeOff, Plus, Rocket, Activity, Megaphone, Smartphone, Tv, Radio, Home, KanbanSquare, Gauge,
 KeyRound, Timer, Hourglass, Film, Palette, GalleryHorizontalEnd, Inbox } from 'lucide-react';
import {
  DndContext, closestCenter, PointerSensor, KeyboardSensor, useSensor, useSensors,
} from '@dnd-kit/core';
import {
  arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useBrand } from '../../context/BrandContext';
import { useAuth } from '../../context/AuthContext';
import { useDarkMode } from '../../context/DarkModeContext';
import BrandLogo from './BrandLogo';
import BrandSwitcher from './BrandSwitcher';
import { saveViewOrder, getViewOrder, getAllCasting } from '../../lib/dataService';
import { useNotifications } from '../../context/NotificationsContext';
import clsx from 'clsx';
import { notArchived } from '../../lib/archived';

const DEFAULT_NAV_ITEMS = [
  // Growth team (17 Nov 2026): each page its own entry — only they see these (growthOnly)
  { to: '/creative-studio', icon: Rocket,           label: 'Creative Studio', growth: true, growthOnly: true },
  { to: '/medium',          icon: Sparkles,         label: 'Briefs Creator',  sub: 'Medium',              growth: true, growthOnly: true },
  { to: '/new-ticket',      icon: Plus,             label: 'New ticket',                                  growth: true, growthOnly: true },
  { to: '/campaigns',       icon: Megaphone,        label: 'Campaign Tracker',                            growth: true, growthOnly: true },
  { to: '/ads-library',     icon: Smartphone,       label: 'Ads Library',     sub: 'powered by AfterLife', growth: true, growthOnly: true },
  { to: '/tv-productions',  icon: Clapperboard,     label: 'TV Productions',                              growth: true, growthOnly: true },
  { to: '/tv-library',      icon: Tv,               label: 'TV Library',                                  growth: true, growthOnly: true },
  // Brand partners (2 Dec 2026): other brands ordering work from the studio — only they see these (brandOnly)
  { to: '/partner',          icon: Home,         label: 'Home',          sub: 'where everything is', exact: true, brandOnly: true },
  { to: '/partner/requests', icon: Inbox,        label: 'Requests',      sub: 'every ticket',        brandOnly: true },
  { to: '/new-ticket',       icon: Plus,         label: 'New ticket',                                brandOnly: true },
  { to: '/partner/ads',      icon: Smartphone,   label: 'Ads Library',   sub: 'ready to launch',     brandOnly: true },
  // Creative team — editors & designers (25 Nov 2026): their own CP — only they see these (creativeOnly)
  { to: '/home',             icon: Home,         label: 'Home',          sub: 'my day',              creative: true, creativeOnly: true },
  { to: '/my-studio',        icon: KanbanSquare, label: 'My Studio',     sub: 'board · tasks',       creative: true, creativeOnly: true },
  { to: '/my-reel',          icon: Film,         label: 'My reel',       sub: 'what I delivered',    creative: true, creativeOnly: true },
  { to: '/new-ticket',       icon: Plus,         label: 'New ticket',                                creative: true, creativeOnly: true },
  { to: '/medium',           icon: Sparkles,     label: 'Briefs Creator', sub: 'Medium',             creative: true, creativeOnly: true },
  { to: '/productions-view', icon: Clapperboard, label: 'Productions',                               creative: true, creativeOnly: true },
  { to: '/tv-library',       icon: Tv,           label: 'TV Library',                                creative: true, creativeOnly: true },
  { to: '/ads-library',      icon: Smartphone,   label: 'Ads Library',   sub: 'powered by AfterLife', creative: true, creativeOnly: true },
  { to: '/on-air',           icon: Radio,        label: 'On Air',        sub: 'what runs when',      creative: true, creativeOnly: true },
  { to: '/my-afterlife',     icon: Gauge,        label: 'My AfterLife',                              creative: true, creativeOnly: true },
  { to: '/team-weekly',      icon: Presentation, label: 'Team Weekly',                               creative: true, creativeOnly: true },
  { to: '/brand-kit',        icon: Palette,      label: 'Brand kit',     sub: 'logos · fonts · colours', creative: true, creativeOnly: true },
  { to: '/passwords',        icon: KeyRound,     label: 'Studio passwords', sub: 'logins',          creative: true, creativeOnly: true },
  { to: '/',               icon: LayoutDashboard,  label: 'Productions', exact: true, accountingHide: true },
  { to: '/tracker',        icon: Radar,            label: 'Tracker',     accountingHide: true, studioHide: true, editorOnly: true },
  { to: '/tasks',          icon: CheckSquare,      label: 'Tasks',       accountingHide: true },
  { to: '/library',        icon: Library,          label: 'Library',     accountingHide: true },
  // On Air (17 Nov 2026): what's running now — TV (the agency's reports) for everyone incl. Growth; Meta (AfterLife) not for Growth
  { to: '/on-air',         icon: Radio,            label: 'On Air',      sub: 'live now', growth: true, accountingHide: true, studioHide: true, particleOnly: true },
  { to: '/contracts',      icon: FileSignature,    label: 'Contracts',   accountingHide: true, studioHide: true },
  { to: '/suppliers',      icon: Users2,           label: 'Suppliers',   accountingHide: true, studioHide: true },
  { to: '/studio',         icon: Clapperboard,     label: 'Studio',      accountingHide: true, studioHide: true, particleOnly: true, editorOnly: true },
  { to: '/time-tracking',  icon: Hourglass,        label: 'Time tracking', sub: 'request → delivery', accountingHide: true, studioHide: true, particleOnly: true, editorOnly: true },
  { to: '/studio-tickets', icon: Clapperboard,     label: 'Studio',      accountingHide: true, particleOnly: true, nonEditorOnly: true },
  { to: '/creative-reports', icon: Presentation,   label: 'Creative Weekly', accountingHide: true, studioHide: true, particleOnly: true, editorOnly: true },
  { to: '/captain',        icon: SpellCheck,       label: 'Captain Caption', accountingHide: true, studioHide: true, particleOnly: true, editorOnly: true },
  { to: '/medium',         icon: Sparkles,         label: 'Medium',      accountingHide: true, studioHide: true, particleOnly: true, editorOnly: true },
  // Swipe (30 Nov 2026): Meta ad first drafts in Figma — Admins only in the pilot (swipe.access)
  { to: '/swipe',          icon: GalleryHorizontalEnd, label: 'Swipe',   sub: 'ad drafts in Figma', accountingHide: true, studioHide: true, particleOnly: true, adminOnly: true },
  { to: '/gantts',         icon: GanttChartSquare, label: 'Gantts',      accountingHide: true, studioHide: true },
  { to: '/call-sheets',    icon: FileText,         label: 'Call Sheets', accountingHide: true, studioHide: true },
  { to: '/financial',      icon: DollarSign,       label: 'Budget Overview', studioHide: true },
  { to: '/accounting',     icon: BookOpen,         label: 'Payments',    studioHide: true },
  { to: '/invoices',       icon: FileText,         label: 'Invoices',    studioHide: true },
  { to: '/history',        icon: History,          label: 'History',     studioHide: true },
  { to: '/casting-rights', icon: Star,             label: 'Casting',     accountingHide: true, studioHide: true },
  { to: '/scripts',        icon: Scroll,           label: 'Scripts',     accountingHide: true },
  // Studio passwords (25 Nov 2026): the Access Passwords board — producers, the studio and admins (+ the creative team above)
  { to: '/passwords',      icon: KeyRound,         label: 'Studio passwords', accountingHide: true, particleOnly: true, editorOrStudio: true },
  // Brand kit (29 Nov 2026): the studio keeps it here; the creative team reads it in their own CP
  { to: '/brand-kit',      icon: Palette,          label: 'Brand kit',   accountingHide: true, studioHide: true, particleOnly: true, editorOnly: true },
  // My HR (25 Nov 2026): each person's own BambooHR — clock in / out, time off — for everyone, every role
  { to: '/my-hr',          icon: Timer,            label: 'My HR',       sub: 'clock · time off', growth: true, creative: true, everyone: true },
  { to: '/manual',         icon: BookOpen,         label: 'Manual',      accountingHide: true },
].filter(notArchived);

const ADMIN_ITEMS = [
  { to: '/finance',  icon: Landmark, label: 'Finance' },
  { to: '/settings', icon: Settings, label: 'Settings' },
  { to: '/users',    icon: Users,    label: 'Users' },
  { to: '/activity', icon: Activity, label: 'Team activity' },
  { to: '/hr',       icon: Timer,    label: 'Team HR' },
];

function applySavedOrder(items, order) {
  if (!order?.length) return items;
  return [...items].sort((a, b) => {
    const ai = order.indexOf(a.to);
    const bi = order.indexOf(b.to);
    if (ai === -1) return 1;
    if (bi === -1) return -1;
    return ai - bi;
  });
}

export default function Sidebar({ open, onToggle }) {
  const { brand } = useBrand();
  const { isAdmin, isEditor, isAccounting, user } = useAuth();
  const { dark, toggle: toggleDark } = useDarkMode();
  const navigate = useNavigate();
  const userId = user?.id ?? 'guest';
  const [showMoreMenu, setShowMoreMenu] = useState(false);

  const [navItems, setNavItems] = useState(() => {
    const saved = getViewOrder('sidebar', userId);
    return applySavedOrder(DEFAULT_NAV_ITEMS, Array.isArray(saved) ? saved : null);   // dev returns the order; live returns a promise (loaded below)
  });
  const [pendingOrder, setPendingOrder] = useState(null);
  const [savedFlash, setSavedFlash] = useState(false);

  // Pages this person hid from their own menu (personal; never the Admin section). Cached locally so the menu
  // doesn't flicker on load, and saved on the server so it follows them to another computer.
  const hiddenKey = `cp_sidebar_hidden_${userId}`;
  const [hidden, setHidden] = useState(() => { try { return JSON.parse(localStorage.getItem(hiddenKey) || '[]'); } catch { return []; } });
  const [showAdd, setShowAdd] = useState(false);
  const [hiddenFlash, setHiddenFlash] = useState(null);   // { label, to } → "Hidden · Undo"

  // Load the saved order and hidden pages (the live API answers asynchronously)
  useEffect(() => {
    let alive = true;
    (async () => {
      const [order, hid] = await Promise.all([
        Promise.resolve(getViewOrder('sidebar', userId)).catch(() => null),
        Promise.resolve(getViewOrder('sidebar_hidden', userId)).catch(() => null),
      ]);
      if (!alive) return;
      if (Array.isArray(order) && order.length) setNavItems(applySavedOrder(DEFAULT_NAV_ITEMS, order));
      if (Array.isArray(hid)) { setHidden(hid); try { localStorage.setItem(hiddenKey, JSON.stringify(hid)); } catch { /* private mode */ } }
    })();
    return () => { alive = false; };
  }, [userId]); // eslint-disable-line react-hooks/exhaustive-deps

  function saveHidden(next) {
    setHidden(next);
    try { localStorage.setItem(hiddenKey, JSON.stringify(next)); } catch { /* private mode */ }
    Promise.resolve(saveViewOrder('sidebar_hidden', userId, next, false)).catch(e => console.warn('[sidebar] could not save hidden pages:', e?.message));
  }
  function hidePage(item) {
    saveHidden([...new Set([...hidden, item.to])]);
    setHiddenFlash({ label: item.label, to: item.to });
    setTimeout(() => setHiddenFlash(f => (f?.to === item.to ? null : f)), 5000);
  }
  function showPage(to) { saveHidden(hidden.filter(x => x !== to)); setHiddenFlash(null); }

  // Casting risk badge
  const [castingRiskCount, setCastingRiskCount] = useState(0);
  const [castingBadgeColor, setCastingBadgeColor] = useState('bg-red-500');
  const { addNotification } = useNotifications();

  useEffect(() => {
    async function checkCasting() {
      if (user?.role === 'Growth' || user?.role === 'Creative') return;   // casting isn't theirs (the API refuses it — 25 Nov 2026)
      try {
        const allCast = await Promise.resolve(getAllCasting());
        const brandCast = (Array.isArray(allCast) ? allCast : []).filter(c => c.brand_id === brand.id);
        const atRisk = brandCast.filter(
          c => c.contract_status === 'Overdue' || c.contract_status === 'Close to Overdue'
        );
        const overdueCount = atRisk.filter(c => c.contract_status === 'Overdue').length;
        const total = atRisk.length;
        setCastingRiskCount(total);
        setCastingBadgeColor(overdueCount > 0 ? 'bg-red-500' : 'bg-orange-500');

        // Only raise a notification when the at-risk *set* actually changes — never
        // on plain mount / window-focus. The signature is persisted in localStorage,
        // so re-opening or tabbing back won't recreate an alert for an unchanged
        // situation (this was the source of the duplicate casting alerts).
        const sigKey = `cp_casting_risk_sig_${brand.id}_${userId}`;
        const signature = atRisk.map(c => c.id).sort().join(',');
        if (signature !== localStorage.getItem(sigKey)) {
          localStorage.setItem(sigKey, signature);
          // Announce only when there's actually something at risk. Going back to
          // zero updates the badge but doesn't need a notification.
          if (total > 0) {
            addNotification(
              'casting_risk',
              `⚠️ ${total} cast member${total > 1 ? 's have' : ' has'} expiring or overdue rights — review Casting`,
              null, null, null
            );
          }
        }
      } catch {}
    }
    checkCasting();
    window.addEventListener('focus', checkCasting);
    return () => window.removeEventListener('focus', checkCasting);
  }, [brand.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // page_access: if non-null array from user's group, restrict to those paths only
  const pageAccess = user?.page_access ?? null;

  const isStudio = user?.role === 'Studio';
  const isGrowth = user?.role === 'Growth';
  const isBrand = user?.role === 'Brand';
  const isCreative = user?.role === 'Creative';
  // Pages this person is allowed to see (role, brand, group access)…
  const allowedItems = navItems
    // Growth team: their own entries (+ Manual); nobody else sees those entries
    .filter(i => (isGrowth ? (i.growth && !i.creativeOnly) || i.to === '/manual' || i.everyone : !i.growthOnly))
    // Creative team: their own entries (+ Manual); nobody else sees those
    .filter(i => (isCreative ? i.creativeOnly || i.to === '/manual' || i.everyone : !i.creativeOnly))
    // Brand partners: their own entries (+ Manual) — nothing of Particle's
    .filter(i => (isBrand ? i.brandOnly || i.to === '/manual' : !i.brandOnly))
    .filter(i => !isAccounting || !i.accountingHide)
    .filter(i => !isStudio || !i.studioHide)
    .filter(i => !i.particleOnly || brand.id === 'particle')
    .filter(i => !i.editorOnly || isEditor)
    .filter(i => !i.adminOnly || isAdmin)
    .filter(i => !i.editorOrStudio || isEditor || isStudio)
    .filter(i => !i.nonEditorOnly || !isEditor)
    .filter(i => !(user?.hr_off && i.to === '/my-hr'))   // no BambooHR for them (2 Dec 2026, growth managers)
    // The Library replaced Links: groups that had Links get the Library
    .filter(i => !pageAccess || isAdmin || (isGrowth && i.growth) || (isCreative && i.creative) || i.everyone || pageAccess.includes(i.to) || (i.to === '/library' && pageAccess.includes('/links')));
  // …minus the ones they hid from their own menu
  const visibleItems = allowedItems.filter(i => !hidden.includes(i.to));
  const hiddenItems = allowedItems.filter(i => hidden.includes(i.to));

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function handleDragEnd({ active, over }) {
    if (!over || active.id === over.id) return;
    const oldIdx = visibleItems.findIndex(i => i.to === active.id);
    const newIdx = visibleItems.findIndex(i => i.to === over.id);
    const newVisible = arrayMove(visibleItems, oldIdx, newIdx);

    // Rebuild full navItems preserving positions of hidden items
    const visibleTos = new Set(visibleItems.map(i => i.to));
    const newFull = [...navItems];
    const slots = newFull
      .map((item, idx) => (visibleTos.has(item.to) ? idx : -1))
      .filter(idx => idx !== -1);
    newVisible.forEach((item, i) => { newFull[slots[i]] = item; });

    setNavItems(newFull);
    setPendingOrder(newFull.map(i => i.to));
  }

  function handleSave(forAll) {
    saveViewOrder('sidebar', userId, navItems.map(i => i.to), forAll);
    setPendingOrder(null);
    setSavedFlash(true);
    setTimeout(() => setSavedFlash(false), 2000);
  }

  function handleReset() {
    setNavItems(DEFAULT_NAV_ITEMS);
    setPendingOrder(null);
    localStorage.removeItem(`cp_view_order_sidebar_${userId}`);
    localStorage.removeItem('cp_view_order_sidebar_global');
  }

  return (
    <>
      {/* Desktop Sidebar */}
      <div className={clsx(
        'sidebar hidden md:flex flex-col h-full transition-all duration-300 flex-shrink-0',
        open ? 'w-56' : 'w-[60px]',
      )}>
        {/* Logo */}
        <div className="flex items-center px-3 py-4 border-b border-white/10 min-h-[64px]">
          <button onClick={() => navigate('/')} className="flex items-center gap-2 flex-1 min-w-0">
            <BrandLogo compact={!open} />
          </button>
          <button onClick={onToggle} className="ml-auto text-white/50 hover:text-white p-1 rounded flex-shrink-0">
            {open ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
          </button>
        </div>

        {/* Brand Switcher — not for brand partners (they only see their own brands' tickets) */}
        {!isBrand && (
          <div className={clsx('px-2 py-3 border-b border-white/10', !open && 'px-1')}>
            <BrandSwitcher compact={!open} />
          </div>
        )}

        {/* Nav */}
        <nav className="flex-1 px-2 py-3 space-y-1 overflow-y-auto">
          {open ? (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
              <SortableContext items={visibleItems.map(i => i.to)} strategy={verticalListSortingStrategy}>
                {visibleItems.map(item => (
                  <SortableNavItem
                    key={item.to}
                    {...item}
                    onHide={() => hidePage(item)}
                    badge={item.to === '/casting-rights' ? castingRiskCount : 0}
                    badgeColor={item.to === '/casting-rights' ? castingBadgeColor : undefined}
                  />
                ))}
              </SortableContext>
            </DndContext>
          ) : (
            visibleItems.map(item => (
              <SidebarLink
                key={item.to}
                {...item}
                collapsed
                badge={item.to === '/casting-rights' ? castingRiskCount : 0}
                badgeColor={item.to === '/casting-rights' ? castingBadgeColor : undefined}
              />
            ))
          )}

          {/* Pages hidden from this person's menu — add them back */}
          {hiddenItems.length > 0 && (open ? (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setShowAdd(s => !s)}
                aria-expanded={showAdd}
                className="sidebar-link w-full text-white/45 hover:text-white"
              >
                <Plus size={16} className="flex-shrink-0" />
                <span className="truncate">Add pages</span>
                <span className="ml-auto text-[10px] rounded-full bg-white/10 px-1.5 py-0.5 leading-none">{hiddenItems.length}</span>
              </button>
              {showAdd && (
                <div className="mt-1 mx-1 rounded-lg bg-white/5 border border-white/10 py-1" role="group" aria-label="Hidden pages">
                  {hiddenItems.map(({ to, icon: Icon, label }) => (
                    <button
                      key={to}
                      type="button"
                      onClick={() => showPage(to)}
                      className="w-full flex items-center gap-2 px-2.5 py-1.5 text-[13px] text-white/70 hover:text-white hover:bg-white/10 rounded-md"
                      title={`Add ${label} back to my menu`}
                    >
                      <Icon size={14} className="flex-shrink-0" />
                      <span className="truncate flex-1 text-left">{label}</span>
                      <Plus size={13} className="flex-shrink-0 text-white/50" />
                    </button>
                  ))}
                  {hiddenItems.length > 1 && (
                    <button type="button" onClick={() => { saveHidden(hidden.filter(x => !hiddenItems.some(i => i.to === x))); setShowAdd(false); }}
                      className="w-full px-2.5 pt-1.5 pb-1 text-[11px] text-white/40 hover:text-white text-left border-t border-white/10 mt-1">
                      Show all
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
            <button type="button" onClick={() => { onToggle?.(); setShowAdd(true); }} className="sidebar-link text-white/45 hover:text-white" title={`Add pages (${hiddenItems.length} hidden)`} aria-label={`Add pages, ${hiddenItems.length} hidden`}>
              <Plus size={16} />
            </button>
          ))}

          {isAdmin && (
            <>
              <div className={clsx(
                'text-white/30 text-[10px] uppercase tracking-widest mt-4 mb-1 px-2',
                !open && 'hidden',
              )}>
                Admin
              </div>
              {ADMIN_ITEMS.map(item => (
                <SidebarLink key={item.to} {...item} collapsed={!open} />
              ))}
            </>
          )}
        </nav>

        {/* Save banner */}
        {pendingOrder && (
          <div className="px-2 py-2 border-t border-white/10 bg-white/5 text-white/80 text-xs">
            {open ? (
              <div className="space-y-1.5">
                <p className="text-white/50 leading-none">Order changed — Save for:</p>
                <div className="flex gap-1">
                  <button
                    onClick={() => handleSave(false)}
                    className="flex-1 rounded bg-white/10 hover:bg-white/20 px-2 py-1"
                  >Me</button>
                  <button
                    onClick={() => handleSave(true)}
                    className="flex-1 rounded bg-white/10 hover:bg-white/20 px-2 py-1"
                  >Everyone</button>
                  <button
                    onClick={handleReset}
                    className="rounded bg-white/5 hover:bg-white/15 px-2 py-1 text-white/40"
                  >↺</button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-1 items-center">
                <button onClick={() => handleSave(false)} className="w-full rounded bg-white/10 hover:bg-white/20 py-1 text-center">✓</button>
                <button onClick={handleReset} className="w-full rounded bg-white/5 hover:bg-white/15 py-1 text-center text-white/40">↺</button>
              </div>
            )}
          </div>
        )}

        {savedFlash && (
          <div className="px-3 py-2 border-t border-white/10 text-green-400 text-xs flex items-center gap-1.5">
            <Check size={12} />
            {open && 'Order saved'}
          </div>
        )}

        {hiddenFlash && !pendingOrder && !savedFlash && (
          <div className="px-3 py-2 border-t border-white/10 text-white/70 text-xs flex items-center gap-2" role="status">
            <EyeOff size={12} className="flex-shrink-0" />
            {open && <span className="truncate flex-1">{hiddenFlash.label} hidden — “Add pages” brings it back</span>}
            <button type="button" onClick={() => showPage(hiddenFlash.to)} className="rounded bg-white/10 hover:bg-white/20 px-2 py-0.5 text-white">Undo</button>
          </div>
        )}

        {/* Dark mode toggle + Version */}
        {!pendingOrder && !savedFlash && !hiddenFlash && (
          <div className={clsx(
            'border-t border-white/10 flex items-center',
            open ? 'px-4 py-3 justify-between' : 'px-2 py-3 justify-center'
          )}>
            {open && <span className="text-white/20 text-[10px]">CP Panel v2.1 · {brand.name}</span>}
            <button
              onClick={toggleDark}
              title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="text-white/40 hover:text-white/80 transition-colors p-1 rounded"
            >
              {dark ? <Sun size={14} /> : <Moon size={14} />}
            </button>
          </div>
        )}
      </div>

      {/* Mobile Bottom Nav — the Growth team (17 Nov 2026) and the Creative team (25 Nov 2026) get their own pages */}
      {isBrand ? (
        <div className="mobile-nav">
          {[['/partner', Home, 'Home'], ['/partner/requests', Inbox, 'Requests'], ['/new-ticket', Plus, 'Ticket'], ['/partner/ads', Smartphone, 'Ads']].map(([to, Icon, label]) => (
            <NavLink key={to} to={to} end={to === '/partner'} className={({ isActive }) => clsx('sidebar-link flex-col', isActive && 'active')}>
              <Icon size={18} />
              <span>{label}</span>
            </NavLink>
          ))}
          <button onClick={() => setShowMoreMenu(true)} className="sidebar-link flex-col">
            <Grid3x3 size={18} />
            <span>More</span>
          </button>
        </div>
      ) : isCreative ? (
        <div className="mobile-nav">
          {[['/home', Home, 'Home'], ['/my-studio', KanbanSquare, 'Board'], ['/new-ticket', Plus, 'Ticket'], ['/on-air', Radio, 'On Air']].map(([to, Icon, label]) => (
            <NavLink key={to} to={to} className={({ isActive }) => clsx('sidebar-link flex-col', isActive && 'active')}>
              <Icon size={18} />
              <span>{label}</span>
            </NavLink>
          ))}
          <button onClick={() => setShowMoreMenu(true)} className="sidebar-link flex-col">
            <Grid3x3 size={18} />
            <span>More</span>
          </button>
        </div>
      ) : isGrowth ? (
        <div className="mobile-nav">
          {[['/creative-studio', Rocket, 'Studio'], ['/medium', Sparkles, 'Briefs'], ['/new-ticket', Plus, 'Ticket'], ['/campaigns', Megaphone, 'Campaigns']].map(([to, Icon, label]) => (
            <NavLink key={to} to={to} className={({ isActive }) => clsx('sidebar-link flex-col', isActive && 'active')}>
              <Icon size={18} />
              <span>{label}</span>
            </NavLink>
          ))}
          <button onClick={() => setShowMoreMenu(true)} className="sidebar-link flex-col">
            <Grid3x3 size={18} />
            <span>More</span>
          </button>
        </div>
      ) : (
      <div className="mobile-nav">
        {!isAccounting && (
          <button onClick={() => navigate('/')} className="sidebar-link flex-col">
            <LayoutDashboard size={18} />
            <span>Productions</span>
          </button>
        )}
        <button onClick={() => navigate('/financial')} className="sidebar-link flex-col">
          <DollarSign size={18} />
          <span>Financial</span>
        </button>
        <button onClick={() => navigate('/accounting')} className="sidebar-link flex-col">
          <BookOpen size={18} />
          <span>Payments</span>
        </button>
        <button onClick={() => navigate('/history')} className="sidebar-link flex-col">
          <History size={18} />
          <span>History</span>
        </button>
        {/* More button — shows overlay with secondary pages */}
        <button onClick={() => setShowMoreMenu(true)} className="sidebar-link flex-col">
          <Grid3x3 size={18} />
          <span>More</span>
        </button>
      </div>
      )}

      {/* Mobile "More" overlay */}
      {showMoreMenu && (
        <>
          <div
            className="fixed inset-0 bg-black/40 z-40"
            onClick={() => setShowMoreMenu(false)}
          />
          <div className="fixed inset-x-0 bottom-16 bg-white dark:bg-gray-900 rounded-t-2xl shadow-2xl p-4 z-50 animate-slide-in-right"
            style={{ animation: 'none', transform: 'none' }}
          >
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">More pages</span>
              <button onClick={() => setShowMoreMenu(false)} className="text-gray-400 hover:text-gray-600 p-1">
                <XIcon size={16} />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-3">
              {(isBrand ? [
                { to: '/welcome',          icon: CheckSquare,  label: 'My Monday' },
                { to: '/manual',           icon: BookOpen,     label: 'Manual' },
              ] : isCreative ? [
                { to: '/medium',           icon: Sparkles,     label: 'Briefs' },
                { to: '/productions-view', icon: Clapperboard, label: 'Productions' },
                { to: '/tv-library',       icon: Tv,           label: 'TV Library' },
                { to: '/ads-library',      icon: Smartphone,   label: 'Ads Library' },
                { to: '/my-afterlife',     icon: Gauge,        label: 'My AfterLife' },
                { to: '/team-weekly',      icon: Presentation, label: 'Team Weekly' },
                { to: '/passwords',        icon: KeyRound,     label: 'Passwords' },
                { to: '/my-hr',            icon: Timer,        label: 'My HR' },
                { to: '/welcome',          icon: CheckSquare,  label: 'My Monday' },
                { to: '/manual',           icon: BookOpen,     label: 'Manual' },
              ] : isGrowth ? [
                { to: '/on-air',         icon: Radio,        label: 'On Air' },
                { to: '/ads-library',    icon: Smartphone,   label: 'Ads Library' },
                { to: '/tv-productions', icon: Clapperboard, label: 'TV Productions' },
                { to: '/tv-library',     icon: Tv,           label: 'TV Library' },
                { to: '/my-hr',          icon: Timer,        label: 'My HR' },
                { to: '/welcome',        icon: CheckSquare,  label: 'My Monday' },
                { to: '/manual',         icon: BookOpen,     label: 'Manual' },
              ] : [
                ...(isEditor && !isAccounting ? [{ to: '/tracker', icon: Radar, label: 'Tracker' }] : []),
                { to: '/tasks',          icon: CheckSquare,      label: 'Tasks' },
                { to: '/library',        icon: Library,          label: 'Library' },
                { to: '/gantts',         icon: GanttChartSquare, label: 'Gantts' },
                { to: '/call-sheets',    icon: FileText,         label: 'Call Sheets' },
                { to: '/suppliers',      icon: Users2,           label: 'Suppliers' },
                { to: '/casting-rights', icon: Star,             label: 'Casting' },
                { to: '/contracts',      icon: FileSignature,    label: 'Contracts' },
                { to: '/invoices',       icon: FileText,         label: 'Invoices' },
                { to: '/my-hr',          icon: Timer,            label: 'My HR' },
                { to: '/manual',         icon: BookOpen,         label: 'Manual' },
                ...(brand?.id === 'particle' && !isAccounting ? [{ to: '/on-air', icon: Radio, label: 'On Air' }] : []),
                ...(brand?.id === 'particle' && !isAccounting ? [{ to: '/creative-reports', icon: Presentation, label: 'Creative' }] : []),
                ...(isAdmin ? [
                  { to: '/settings', icon: Settings, label: 'Settings' },
                  { to: '/users',    icon: Users,    label: 'Users' },
                  { to: '/activity', icon: Activity, label: 'Activity' },
                  { to: '/hr',       icon: Timer,    label: 'Team HR' },
                ] : []),
              ]).filter(notArchived).filter(({ to }) => !hidden.includes(to) && !(user?.hr_off && to === '/my-hr')).map(({ to, icon: Icon, label }) => (
                <button
                  key={to}
                  onClick={() => { navigate(to); setShowMoreMenu(false); }}
                  className="flex flex-col items-center gap-1.5 p-3 rounded-xl bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
                >
                  <Icon size={20} className="text-gray-600 dark:text-gray-300" />
                  <span className="text-[11px] font-medium text-gray-600 dark:text-gray-300">{label}</span>
                </button>
              ))}
            </div>
            {/* Dark mode toggle in more menu */}
            <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-800">
              <button
                onClick={() => { toggleDark(); setShowMoreMenu(false); }}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
              >
                {dark ? <Sun size={16} className="text-amber-500" /> : <Moon size={16} className="text-indigo-500" />}
                <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
                  {dark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                </span>
              </button>
            </div>
          </div>
        </>
      )}
    </>
  );
}

function SortableNavItem({ to, icon: Icon, label, sub, badge, badgeColor, onHide }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: to });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.4 : 1 }}
      className="flex items-center group gap-0.5"
    >
      <button
        {...attributes}
        {...listeners}
        className="text-white/20 hover:text-white/60 cursor-grab active:cursor-grabbing p-1 flex-shrink-0 rounded sm:opacity-0 opacity-60 sm:group-hover:opacity-100 transition-opacity"
        tabIndex={-1}
        aria-label="Drag to reorder"
      >
        <GripVertical size={12} />
      </button>
      <NavLink
        to={to}
        end={to === '/' || to === '/financial' || to === '/partner'}
        className={({ isActive }) => clsx('sidebar-link flex-1', isActive && 'active')}
      >
        <div className="relative flex-shrink-0">
          <Icon size={16} />
          {badge > 0 && (
            <span className={clsx(
              'absolute -top-1.5 -right-1.5 min-w-[14px] h-[14px] px-0.5 rounded-full text-white text-[9px] font-bold flex items-center justify-center leading-none',
              badgeColor || 'bg-red-500'
            )}>
              {badge > 9 ? '9+' : badge}
            </span>
          )}
        </div>
        {sub
          ? <span className="min-w-0 flex flex-col leading-tight"><span className="truncate">{label}</span><span className="truncate text-[10px] font-normal opacity-55">{sub}</span></span>
          : <span className="truncate">{label}</span>}
      </NavLink>
      {onHide && (
        <button
          type="button"
          onClick={onHide}
          className="text-white/45 hover:text-white p-1 flex-shrink-0 rounded sm:opacity-0 opacity-60 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity"
          title="Hide from my menu"
          aria-label={`Hide ${label} from my menu`}
        >
          <EyeOff size={12} />
        </button>
      )}
    </div>
  );
}

function SidebarLink({ to, icon: Icon, label, collapsed, badge, badgeColor }) {
  return (
    <NavLink
      to={to}
      end={to === '/' || to === '/financial' || to === '/partner'}
      className={({ isActive }) => clsx('sidebar-link', isActive && 'active')}
    >
      <div className="relative flex-shrink-0">
        <Icon size={16} />
        {badge > 0 && (
          <span className={clsx(
            'absolute -top-1.5 -right-1.5 min-w-[14px] h-[14px] px-0.5 rounded-full text-white text-[9px] font-bold flex items-center justify-center leading-none',
            badgeColor || 'bg-red-500'
          )}>
            {badge > 9 ? '9+' : badge}
          </span>
        )}
      </div>
      {!collapsed && <span className="truncate">{label}</span>}
    </NavLink>
  );
}
