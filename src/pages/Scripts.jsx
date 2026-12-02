// Scripts (1 Dec 2026, Tomer: the module "looks a bit old" · "do all"):
//  - no script open → the Scripts home: every script as a card (first frame, status, product, production, owner,
//    comments, length, Shoot Mode progress, results) with filters, sort, search and "by production"
//  - a script open → the compact list (for switching) + the editor, with On set / Results / Hand off in the bar
// Cards come from /api/scripts-home (light — no scenes); the old /api/scripts list is the fallback.
import { useState, useEffect, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  Plus, Search, X, ChevronDown, ChevronRight, ChevronLeft, PanelLeftClose, PanelLeftOpen, MessageSquare,
  LayoutGrid, ListChecks, Send, TrendingUp, Scroll,
} from 'lucide-react';
import clsx from 'clsx';
import StoryboardEditor from '../components/scripts/StoryboardEditor';
import NewScriptModal from '../components/scripts/NewScriptModal';
import ScriptCommentsInbox from '../components/scripts/ScriptCommentsInbox';
import ScriptsHome from '../components/scripts/home/ScriptsHome';
import ScriptListRow, { ListRowSkeleton } from '../components/scripts/home/ScriptListRow';
import StatusPill, { StatusSteps } from '../components/scripts/home/StatusPill';
import HandoffPanel from '../components/scripts/home/HandoffPanel';
import ResultsPanel from '../components/scripts/home/ResultsPanel';
import { homeApi } from '../components/scripts/home/homeApi';
import { groupCards } from '../components/scripts/home/homeFilters';
import { useBrand } from '../context/BrandContext';

const API = import.meta.env.VITE_API_URL || '';
function jwt() { return localStorage.getItem('cp_auth_token'); }

// A script's open-comment count — API returns `open_comments`; tolerate older field name.
const openCount = (s) => s.open_comments ?? s.open_comment_count ?? 0;
const firstImage = (scenes) => (Array.isArray(scenes) ? scenes : []).flatMap(s => s?.images || []).map(i => i?.url).find(u => u && /^(https?:\/\/|\/[^/])/.test(u)) || null;

/** A script row from /api/scripts, a new script or the editor's update → a card (the light fields only). */
function toCard(row, productions = []) {
  return {
    id: row.id,
    title: row.title || 'Untitled Script',
    status: row.status || 'draft',
    production_id: row.production_id || null,
    project_name: row.project_name || productions.find(p => p.id === row.production_id)?.project_name || null,
    product: null,
    owner: row.created_by_name || null,
    owner_id: row.created_by || null,
    mine: false,
    created_at: row.created_at || null,
    updated_at: row.updated_at || row.created_at || null,
    open_comments: openCount(row),
    scene_count: row.scene_count ?? (Array.isArray(row.scenes) ? row.scenes.length : 0),
    seconds: 0,
    frame: firstImage(row.scenes),
    shoot: null,
    handed_off_at: null,
    results: null,
  };
}

/** The editor's update merged into a card — never the scenes themselves. */
function mergeCard(card, row, productions) {
  const next = { ...card };
  for (const k of ['title', 'status', 'updated_at']) if (row[k] !== undefined && row[k] !== null) next[k] = row[k];
  if (row.production_id !== undefined) {
    next.production_id = row.production_id || null;
    next.project_name = row.project_name || productions.find(p => p.id === row.production_id)?.project_name || null;
  }
  if (Array.isArray(row.scenes)) { next.scene_count = row.scenes.length; next.frame = firstImage(row.scenes) || next.frame; }
  else if (row.scene_count != null) next.scene_count = Number(row.scene_count);
  if (row.open_comments != null) next.open_comments = row.open_comments;
  return next;
}

export default function Scripts() {
  const [cards, setCards] = useState([]);
  const [productions, setProductions] = useState([]);
  const [selectedId, setSelectedId] = useState(() => new URLSearchParams(window.location.search).get('script_id'));
  const [showModal, setShowModal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState({});
  const [sidebarOpen, setSidebarOpen] = useState(() => {
    try { return JSON.parse(localStorage.getItem('cp_scripts_sidebar') ?? 'true'); } catch { return true; }
  });
  const [showInbox, setShowInbox] = useState(false);
  // notification links: /scripts?script_id=…&comments=1&comment=… open the comments on that comment
  const [openCommentsSignal, setOpenCommentsSignal] = useState(() => (new URLSearchParams(window.location.search).get('comments') ? 1 : 0)); // bump → editor opens its comments panel
  const [focusCommentId, setFocusCommentId] = useState(() => new URLSearchParams(window.location.search).get('comment'));
  const [panel, setPanel] = useState(null);          // { kind: 'handoff' | 'results', id }
  const [editorEpoch, setEditorEpoch] = useState(0); // bump → the editor reloads (status / production changed outside it)
  const panelDirty = useRef(false);
  const { brandId } = useBrand();

  // Re-fetch whenever the selected brand changes so Scripts only shows this brand.
  useEffect(() => {
    fetchAll();
  }, [brandId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const url = new URL(window.location.href);
    if (selectedId) url.searchParams.set('script_id', selectedId);
    else url.searchParams.delete('script_id');
    window.history.replaceState(null, '', url);
  }, [selectedId]);

  function toggleSidebar() {
    setSidebarOpen(v => {
      const next = !v;
      try { localStorage.setItem('cp_scripts_sidebar', JSON.stringify(next)); } catch { /* storage off */ }
      return next;
    });
  }

  async function fetchAll({ quiet = false } = {}) {
    if (!quiet) setLoading(true);
    setError('');
    const qs = `?brand_id=${encodeURIComponent(brandId)}`;
    const prodsP = fetch(`${API}/api/productions${qs}`, { headers: { Authorization: `Bearer ${jwt()}` } })
      .then(r => r.json()).then(d => (Array.isArray(d) ? d : [])).catch(() => []);
    let list = null;
    try {
      list = await homeApi.cards(brandId);
    } catch (e) {
      // the light list isn't there (an older API) → the full list, shaped the same way
      try {
        const r = await fetch(`${API}/api/scripts${qs}`, { headers: { Authorization: `Bearer ${jwt()}` } });
        const rows = await r.json();
        if (!Array.isArray(rows)) throw new Error(rows?.error || e.message);
        const prods = await prodsP;
        list = rows.map(row => toCard(row, prods));
      } catch (e2) { if (!quiet) setError(e2.message || 'Server error'); }
    }
    const prods = await prodsP;
    setProductions(prods);
    if (list) setCards(Array.isArray(list) ? list : []);
    setLoading(false);
  }

  function goHome() {
    setSelectedId(null);
    fetchAll({ quiet: true });   // the cards pick up what changed in the editor
  }

  function handleScriptCreated(script) {
    setCards(prev => [{ ...toCard(script, productions), mine: true }, ...prev]);
    setSelectedId(script.id);
    setShowModal(false);
  }

  function handleScriptDeleted(id) {
    setCards(prev => prev.filter(s => s.id !== id));
    if (selectedId === id) setSelectedId(null);
  }

  function handleScriptUpdated(updated) {
    setCards(prev => {
      const exists = prev.some(s => s.id === updated.id);
      if (!exists) { setSelectedId(updated.id); return [toCard(updated, productions), ...prev]; }
      return prev.map(s => (s.id === updated.id ? mergeCard(s, updated, productions) : s));
    });
  }

  // A panel changed the script (hand-off: production / status; results: the numbers)
  function handleCardChanged(card) {
    if (!card?.id) return;
    setCards(prev => prev.map(c => (c.id === card.id ? { ...c, ...card } : c)));
    if (card.id === selectedId) panelDirty.current = true;
  }
  function handleResultsChanged(id, summary) {
    setCards(prev => prev.map(c => (c.id === id ? { ...c, results: summary || null } : c)));
  }
  function closePanel() {
    setPanel(null);
    if (panelDirty.current) { panelDirty.current = false; setEditorEpoch(n => n + 1); }
  }

  const current = cards.find(c => c.id === selectedId) || null;
  const totalOpenComments = cards.reduce((n, s) => n + openCount(s), 0);

  const listGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const shown = q ? cards.filter(s => `${s.title} ${s.project_name || ''} ${s.product || ''}`.toLowerCase().includes(q)) : cards;
    return groupCards(shown);
  }, [cards, search]);

  function toggleCollapse(key) {
    setCollapsed(c => ({ ...c, [key]: !c[key] }));
  }

  // From the inbox: jump to a script and auto-open its comments panel.
  function openScriptFromInbox(scriptId, commentId = null) {
    setShowInbox(false);
    setSelectedId(scriptId);
    setFocusCommentId(commentId || null);
    setOpenCommentsSignal(n => n + 1);
    fetchAll({ quiet: true }); // refresh list badges after any resolves done in the inbox
  }

  const panelCard = panel ? cards.find(c => c.id === panel.id) : null;
  const canHandOff = (c) => c && (c.status === 'approved' || c.status === 'production');
  const barBtn = 'inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-gray-600 transition hover:bg-gray-100 hover:text-gray-900';

  return (
    <div className="flex h-full flex-col md:flex-row">
      {!selectedId ? (
        <div className="h-full min-h-0 flex-1 overflow-auto">
          <ScriptsHome
            cards={cards}
            loading={loading}
            error={error}
            onOpen={setSelectedId}
            onNew={() => setShowModal(true)}
            onInbox={() => setShowInbox(true)}
            totalOpenComments={totalOpenComments}
            onAction={(kind, card) => setPanel({ kind, id: card.id })}
            onRefresh={() => fetchAll()}
          />
        </div>
      ) : (
        <>
          {/* ── Left — the compact list (collapsible) ── */}
          <aside className={clsx(
            'hidden shrink-0 flex-col border-r border-gray-200/70 bg-gray-50 transition-all duration-200 md:flex md:h-full dark:border-white/10',
            sidebarOpen ? 'md:w-72' : 'md:w-0 md:overflow-hidden md:border-0',
          )}>
            <div className="space-y-2.5 border-b border-gray-200/70 p-3 dark:border-white/10">
              <div className="flex items-center gap-1.5">
                <button onClick={goHome} className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1 py-0.5 text-left text-sm font-semibold text-gray-900 hover:text-indigo-600" title="All scripts">
                  <Scroll size={15} className="text-indigo-600" /> Scripts
                  <span className="text-[11px] font-normal tabular-nums text-gray-400">{cards.length}</span>
                </button>
                <button onClick={() => setShowInbox(true)}
                  className={clsx('inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition',
                    totalOpenComments > 0 ? 'border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100' : 'border-gray-200 bg-white text-gray-500 hover:bg-gray-100')}
                  title="See and resolve all open comments across scripts" aria-label="Open comments inbox">
                  <MessageSquare size={12} />{totalOpenComments > 0 && <span>{totalOpenComments}</span>}
                </button>
                <button onClick={() => setShowModal(true)} className="inline-flex h-7 items-center gap-1 rounded-lg bg-indigo-600 px-2.5 text-[11px] font-semibold text-white shadow-sm hover:bg-indigo-700" aria-label="Create new script">
                  <Plus size={12} /> New
                </button>
              </div>
              <div className="relative">
                <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search scripts…"
                  className="h-8 w-full rounded-lg border border-gray-200 bg-white pl-8 pr-7 text-xs outline-none transition focus:border-indigo-300 focus:ring-2 focus:ring-indigo-100"
                  aria-label="Search scripts" />
                {search && <button onClick={() => setSearch('')} className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-gray-400 hover:text-gray-600" aria-label="Clear search"><X size={12} /></button>}
              </div>
            </div>
            <div className="flex-1 overflow-y-auto px-1.5 py-2">
              {loading ? (
                <div className="space-y-1">{Array.from({ length: 7 }, (_, i) => <ListRowSkeleton key={i} />)}</div>
              ) : listGroups.length === 0 ? (
                <div className="px-4 py-8 text-center">
                  <Search size={18} className="mx-auto mb-2 text-gray-300" />
                  <p className="text-xs text-gray-400">{search ? `No results for “${search}”` : 'No scripts yet'}</p>
                </div>
              ) : listGroups.map(g => {
                const key = g.id || '_none';
                const isOpen = !collapsed[key];
                const oc = g.cards.reduce((n, s) => n + openCount(s), 0);
                return (
                  <div key={key} className="mb-1.5">
                    <button onClick={() => toggleCollapse(key)} aria-expanded={isOpen}
                      className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-gray-400 transition hover:bg-gray-100 hover:text-gray-600">
                      {isOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                      <span className="truncate">{g.name}</span>
                      {oc > 0 && <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 text-[9.5px] font-bold normal-case text-amber-700"><MessageSquare size={9} /> {oc}</span>}
                      <span className="ml-auto font-normal tabular-nums">{g.cards.length}</span>
                    </button>
                    {isOpen && <div className="space-y-0.5">{g.cards.map(c => <ScriptListRow key={c.id} card={c} selected={c.id === selectedId} onSelect={setSelectedId} />)}</div>}
                  </div>
                );
              })}
            </div>
          </aside>

          {/* ── Right — the editor ── */}
          <div className="flex h-full min-w-0 flex-1 flex-col overflow-auto">
            <div className="flex shrink-0 items-center gap-1 border-b border-gray-200/70 bg-white px-2 py-1.5 sm:px-3 dark:border-white/10">
              <button onClick={goHome} className="inline-flex h-8 items-center gap-1 rounded-lg px-1.5 text-xs font-semibold text-indigo-600 md:hidden" aria-label="Back to all scripts">
                <ChevronLeft size={16} /> Scripts
              </button>
              <button onClick={toggleSidebar} className="hidden h-8 w-8 items-center justify-center rounded-lg text-gray-400 transition hover:bg-gray-100 hover:text-gray-700 md:flex"
                title={sidebarOpen ? 'Collapse the list' : 'Show the list'} aria-label={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}>
                {sidebarOpen ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
              </button>
              <button onClick={goHome} className={clsx(barBtn, 'hidden md:inline-flex')} title="All scripts as cards">
                <LayoutGrid size={14} /> All scripts
              </button>
              {current && (
                <div className="ml-1 hidden items-center gap-2 lg:flex">
                  <span className="h-4 w-px bg-gray-200" />
                  <StatusPill status={current.status} />
                  <StatusSteps status={current.status} />
                </div>
              )}
              <div className="ml-auto flex items-center gap-0.5">
                {current?.shoot?.shots > 0 && (
                  <Link to={`/scripts/${selectedId}/set`} className={barBtn} title="The shot list for the shoot day (phone-friendly)">
                    <ListChecks size={14} /> <span className="hidden sm:inline">On set</span>
                  </Link>
                )}
                <button onClick={() => setPanel({ kind: 'results', id: selectedId })} className={barBtn} title="How the ads made from this script did">
                  <TrendingUp size={14} /> <span className="hidden sm:inline">Results</span>
                  {current?.results?.live && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />}
                </button>
                {canHandOff(current) && (
                  <button onClick={() => setPanel({ kind: 'handoff', id: selectedId })}
                    className={clsx(barBtn, current.status === 'approved' && 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100 hover:text-indigo-800')}
                    title="Production, the crew’s note, Monday, frames — then In production">
                    <Send size={14} /> <span className="hidden sm:inline">{current.status === 'production' ? 'Hand-off' : 'Hand off'}</span>
                  </button>
                )}
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              <StoryboardEditor
                key={`${selectedId}:${editorEpoch}`}
                scriptId={selectedId}
                onDeleted={handleScriptDeleted}
                onUpdated={handleScriptUpdated}
                productions={productions}
                openCommentsSignal={openCommentsSignal}
                focusCommentId={focusCommentId}
              />
            </div>
          </div>
        </>
      )}

      {/* New Script Modal */}
      {showModal && (
        <NewScriptModal
          onCreated={handleScriptCreated}
          onClose={() => setShowModal(false)}
        />
      )}

      {/* Cross-script comments inbox */}
      <ScriptCommentsInbox
        isOpen={showInbox}
        brandId={brandId}
        onClose={() => { setShowInbox(false); fetchAll({ quiet: true }); }}
        onOpenScript={openScriptFromInbox}
      />

      <HandoffPanel
        scriptId={panel?.kind === 'handoff' ? panel.id : null}
        open={panel?.kind === 'handoff'}
        onClose={closePanel}
        productions={productions}
        onChanged={handleCardChanged}
      />
      <ResultsPanel
        scriptId={panel?.kind === 'results' ? panel.id : null}
        open={panel?.kind === 'results'}
        onClose={closePanel}
        title={panelCard?.title}
        onChanged={(summary) => panel && handleResultsChanged(panel.id, summary)}
      />
    </div>
  );
}
