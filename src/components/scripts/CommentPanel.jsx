import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  X, MessageSquare, MessageSquareDashed, Pencil, MapPin, WandSparkles, UserRoundPlus, Loader2, CornerDownRight, CalendarDays,
} from 'lucide-react';
import clsx from 'clsx';
import { toast } from '../../lib/toast';
import Avatar from './comments/Avatar';
import MentionTextarea from './comments/MentionTextarea';
import SuggestionDiff from './comments/SuggestionDiff';
import AssignPicker from './comments/AssignPicker';
import CommentThread from './comments/CommentThread';
import { commentApi, loadPeople } from './comments/commentApi';
import {
  threadify, pinNumbers, plainFromHtml, jwtUser, clientKey, sha256Hex, dueInfo, SUGGEST_FIELDS, FIELD_LABEL,
} from './comments/commentUtils';

/** Text sent with a suggested edit that has no note (the editor / share page refuse an empty text). Hidden in the UI. */
export const SUGGESTION_ONLY_TEXT = 'Suggested an edit';

// ── Name Modal ─────────────────────────────────────────────────────────────────
export function NameModal({ isOpen, onSave, initialName = '' }) {
  const [name, setName] = useState(initialName);
  const inputRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setName(initialName || '');
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [isOpen, initialName]);

  if (!isOpen) return null;

  function handleSave() {
    const trimmed = name.trim();
    if (!trimmed) return;
    try { localStorage.setItem('cp_commenter_name', trimmed); } catch { /* private mode */ }
    onSave(trimmed);
  }

  return (
    <div className="fixed inset-0 z-[70] bg-gray-900/30 backdrop-blur-[2px] flex items-center justify-center p-4 animate-fade-in" onClick={e => e.stopPropagation()}>
      <div className="bg-white rounded-2xl border border-gray-200/70 shadow-2xl w-full max-w-sm overflow-hidden">
        <div className="px-6 pt-6 pb-2">
          <h3 className="text-base font-semibold text-gray-900 mb-1">What’s your name?</h3>
          <p className="text-xs text-gray-500">It’s shown next to your comments.</p>
        </div>
        <div className="px-6 py-4">
          <input
            ref={inputRef}
            value={name}
            onChange={e => setName(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') handleSave(); }}
            placeholder="Your full name"
            className="w-full text-sm border border-gray-200 rounded-xl px-4 py-3 outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-500/10 transition-all"
          />
        </div>
        <div className="px-6 pb-6 flex gap-2">
          <button
            onClick={handleSave}
            disabled={!name.trim()}
            className="flex-1 py-2.5 bg-indigo-600 text-white rounded-xl font-semibold text-sm hover:bg-indigo-700 transition-colors disabled:opacity-40"
          >
            Save & continue
          </button>
        </div>
      </div>
    </div>
  );
}

const EMPTY_OVERLAY = { patched: {}, removed: [], added: [] };
const TABS = [
  { id: 'open', label: 'Open' },
  { id: 'assigned', label: 'Assigned to me', cpOnly: true },
  { id: 'suggestions', label: 'Suggestions' },
  { id: 'resolved', label: 'Resolved' },
];

// ── Comment Sidebar ────────────────────────────────────────────────────────────
/**
 * The comments panel (editor + share page). Original props are unchanged; everything below `onChangeName` is optional
 * and turns on the 2 Dec 2026 features:
 *   scriptId            signed-in mode → edit / delete own, Assign, Accept / Reject suggestions, @mention people
 *   shareToken          share-link mode → guests edit / delete their own comments (browser key)
 *   currentUser         { id, name } (signed-in mode falls back to the CP token)
 *   people              [{ id, name, email?, avatar_url? }] — else loaded from /api/users in signed-in mode
 *   onRefresh()         called after the panel changed something itself (reload the comments)
 *   onSuggestionApplied(scenes, comment)   an accepted suggestion changed the script — replace local scenes with
 *                       these (otherwise an autosave could write the old text back). Accept shows only when given
 *                       (or canDecideSuggestions is true)
 *   canDecideSuggestions  force Accept / Reject on or off
 *   focusCommentId      open / highlight a thread (e.g. a frame pin was clicked, or ?comment= in the URL)
 *   onFocusComment(comment)   the scene / pin chip on a thread was clicked → scroll the editor there
 *   shots               [{ id, code?, label? }] (Shoot Mode) so pins on shots get a readable label
 */
export function CommentSidebar({
  isOpen, comments = [], scenes = [], pendingComment, commenterName,
  onSubmitComment, onResolve, onReply, onClose, onChangeName,
  scriptId, shareToken, currentUser, people: peopleProp, onRefresh, onSuggestionApplied, beforeApply, canDecideSuggestions,
  focusCommentId, onFocusComment, shots,
}) {
  const api = useMemo(() => commentApi({ scriptId, shareToken }), [scriptId, shareToken]);
  const isCp = api?.mode === 'cp';
  const [tab, setTab] = useState('open');
  const [overlay, setOverlay] = useState(EMPTY_OVERLAY);
  const [loadedPeople, setLoadedPeople] = useState([]);
  const [keyHash, setKeyHash] = useState(null);
  const [activeId, setActiveId] = useState(null);
  const threadRefs = useRef({});

  // A fresh list from the parent replaces what the panel patched locally
  useEffect(() => { setOverlay(EMPTY_OVERLAY); }, [comments]);

  useEffect(() => {
    if (!isOpen || peopleProp || !isCp) return;
    let alive = true;
    loadPeople().then(list => { if (alive) setLoadedPeople(list); });
    return () => { alive = false; };
  }, [isOpen, peopleProp, isCp]);
  const people = peopleProp || (isCp ? loadedPeople : []);

  useEffect(() => {
    if (isCp || !isOpen) return;
    const k = clientKey();
    if (k) sha256Hex(k).then(setKeyHash);
  }, [isCp, isOpen]);

  const me = useMemo(() => {
    const u = currentUser || (isCp ? jwtUser() : null);
    if (u?.id) return { id: String(u.id), name: u.name || commenterName || '' };
    return { id: null, name: commenterName || '', keyHash };
  }, [currentUser, isCp, commenterName, keyHash]);

  // Comments with the panel's own changes on top
  const merged = useMemo(() => {
    const removed = new Set(overlay.removed);
    const base = (comments || []).filter(c => !removed.has(c.id)).map(c => (overlay.patched[c.id] ? { ...c, ...overlay.patched[c.id] } : c));
    const extra = overlay.added.filter(a => !removed.has(a.id) && !base.some(b => b.id === a.id));
    return [...base, ...extra];
  }, [comments, overlay]);

  const threads = useMemo(() => threadify(merged).filter(t => !(t.deleted_at && !t.replies.length)), [merged]);
  const pins = useMemo(() => pinNumbers(merged), [merged]);
  const counts = useMemo(() => ({
    open: threads.filter(t => t.status === 'open' || !t.status).length,
    assigned: me.id ? threads.filter(t => (t.status === 'open' || !t.status) && String(t.assignee_id || '') === me.id).length : 0,
    suggestions: threads.filter(t => t.suggestion && (!t.suggestion_status || t.suggestion_status === 'pending') && (t.status === 'open' || !t.status)).length,
    resolved: threads.filter(t => t.status && t.status !== 'open').length,
  }), [threads, me.id]);

  const visible = useMemo(() => {
    const isOpenT = (t) => t.status === 'open' || !t.status;
    if (tab === 'assigned') return threads.filter(t => isOpenT(t) && me.id && String(t.assignee_id || '') === me.id);
    if (tab === 'suggestions') return threads.filter(t => isOpenT(t) && t.suggestion && (!t.suggestion_status || t.suggestion_status === 'pending'));
    if (tab === 'resolved') return threads.filter(t => !isOpenT(t)).sort((a, b) => new Date(b.resolved_at || b.created_at) - new Date(a.resolved_at || a.created_at));
    return threads.filter(isOpenT);
  }, [threads, tab, me.id]);

  const sceneIndex = useMemo(() => new Map((scenes || []).map((s, i) => [String(s.id), i])), [scenes]);
  const shotLabel = useCallback((id) => {
    const s = (shots || []).find(x => String(x.id) === String(id));
    return s ? (s.label || (s.code ? `Shot ${s.code}` : 'Shot')) : 'Shot';
  }, [shots]);
  const sceneLabel = useCallback((sceneId) => {
    if (sceneId == null || sceneId === '') return null;
    const idx = sceneIndex.get(String(sceneId));
    if (idx == null) return 'Removed scene';
    const loc = plainFromHtml(scenes[idx]?.location || '').split('\n')[0];
    return `Scene ${idx + 1}${loc ? ` · ${loc.length > 28 ? `${loc.slice(0, 27)}…` : loc}` : ''}`;
  }, [sceneIndex, scenes]);
  const threadLabel = (t) => (t.anchor?.shot_id ? shotLabel(t.anchor.shot_id) : sceneLabel(t.scene_id));

  // Group by scene (script order); general comments last. Resolved: one flat list, newest first.
  const groups = useMemo(() => {
    if (tab === 'resolved') return [{ key: 'all', label: null, items: visible }];
    const map = new Map();
    for (const t of visible) {
      const key = t.scene_id != null && t.scene_id !== '' ? String(t.scene_id) : '_general';
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(t);
    }
    return [...map.entries()]
      .sort(([a], [b]) => (a === '_general' ? 1 : b === '_general' ? -1 : (sceneIndex.get(a) ?? 1e6) - (sceneIndex.get(b) ?? 1e6)))
      .map(([key, items]) => ({ key, label: key === '_general' ? 'Whole script' : sceneLabel(key), items: items.sort((x, y) => new Date(x.created_at) - new Date(y.created_at)) }));
  }, [visible, tab, sceneIndex, sceneLabel]);

  // Focus a thread from outside (pin click, deep link)
  useEffect(() => {
    if (!isOpen || !focusCommentId) return;
    const c = merged.find(x => String(x.id) === String(focusCommentId));
    if (!c) return;
    const top = c.parent_comment_id ? merged.find(x => x.id === c.parent_comment_id) || c : c;
    setActiveId(top.id);
    setTab(top.status && top.status !== 'open' ? 'resolved' : 'open');
    setTimeout(() => threadRefs.current[top.id]?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
  }, [focusCommentId, isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── actions ──
  const patch = (row) => row?.id && setOverlay(o => ({ ...o, patched: { ...o.patched, [row.id]: row } }));
  const fail = (e) => { if (!(e?.status === 409 && e?.data?.code)) toast.error(e?.message || 'Something went wrong'); throw e; };

  async function doReply(thread, text, mentions) {
    if (!me.id && !String(commenterName || '').trim() && onChangeName) { onChangeName(); throw new Error('name first'); }
    try {
      if (api) {
        const row = await api.create({ parent_comment_id: thread.id, scene_id: thread.scene_id || null, text, mentions, author_name: commenterName || me.name || undefined });
        if (row?.id) setOverlay(o => ({ ...o, added: [...o.added, row] }));
        onRefresh?.();
      } else {
        await onReply?.(thread.id, text);
      }
    } catch (e) { fail(e); }
  }
  async function doResolve(thread, status) {
    try {
      patch({ id: thread.id, status, resolved_by_name: status === 'open' ? null : (me.name || commenterName || null), resolved_at: status === 'open' ? null : new Date().toISOString() });
      if (onResolve) await onResolve(thread.id, status);
      else if (api) { patch(await api.setStatus(thread.id, status, commenterName)); onRefresh?.(); }
    } catch (e) { fail(e); }
  }
  async function doEdit(c, text, mentions) {
    try { patch(await api.edit(c.id, { text, mentions })); onRefresh?.(); } catch (e) { fail(e); }
  }
  async function doDelete(c) {
    try {
      const r = await api.remove(c.id);
      if (r?.soft && r.comment) patch(r.comment); else setOverlay(o => ({ ...o, removed: [...o.removed, c.id] }));
      onRefresh?.();
    } catch (e) { fail(e); }
  }
  async function doAssign(thread, assigneeId, due) {
    try {
      patch(await api.assign(thread.id, assigneeId, due));
      const p = people.find(x => String(x.id) === String(assigneeId));
      toast.success(assigneeId ? `Assigned to ${p?.name || 'them'}` : 'Unassigned');
      onRefresh?.();
    } catch (e) { fail(e); }
  }
  async function doDecide(thread, accept, { apply = true } = {}) {
    try {
      // the server puts the suggestion into the saved text, so what was typed a moment ago has to be saved first (30 Dec 2026)
      if (accept && apply && beforeApply && !(await beforeApply())) { toast.error('Your last changes aren’t saved yet. Save them first, then accept the suggestion'); return; }
      const r = await api.decide(thread.id, accept, { apply, name: commenterName || me.name });
      patch(r.comment);
      if (r.applied && Array.isArray(r.scenes)) onSuggestionApplied?.(r.scenes, r.comment, r.scenes_rev);
      toast.success(accept ? (r.applied ? 'Suggestion applied to the script' : 'Marked as applied') : 'Suggestion rejected');
      onRefresh?.();
    } catch (e) { fail(e); }
  }

  const canDecide = canDecideSuggestions ?? (!!api && isCp && !!onSuggestionApplied);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-y-0 right-0 z-40 w-full sm:w-[400px] bg-gray-50 border-l border-gray-200/70 shadow-2xl flex flex-col animate-slide-in scripts-no-print">
      {/* Header */}
      <div className="bg-white border-b border-gray-200/70 shrink-0">
        <div className="flex items-center justify-between px-4 sm:px-5 pt-4 pb-3">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-indigo-50 flex items-center justify-center shrink-0">
              <MessageSquare size={16} className="text-indigo-600" />
            </div>
            <div className="min-w-0">
              <h3 className="font-semibold text-gray-900 text-sm leading-tight">Comments</h3>
              <p className="text-[11px] text-gray-500 leading-tight">
                {counts.open} open{counts.suggestions ? ` · ${counts.suggestions} suggestion${counts.suggestions === 1 ? '' : 's'}` : ''}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 transition-colors" aria-label="Close comments">
            <X size={18} />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1 px-3 sm:px-4 pb-2 overflow-x-auto no-scrollbar">
          {TABS.filter(t => !t.cpOnly || me.id).map(t => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={clsx(
                'shrink-0 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors',
                tab === t.id ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100',
              )}
            >
              {t.label}
              {counts[t.id] > 0 && (
                <span className={clsx('rounded-full px-1.5 text-[10px] leading-4', tab === t.id ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-500')}>{counts[t.id]}</span>
              )}
            </button>
          ))}
        </div>

        {/* Guest name (share links / not signed in) */}
        {!me.id && (
          <div className="px-4 sm:px-5 py-2 border-t border-gray-100 flex items-center gap-2 text-xs text-gray-500">
            <Avatar name={commenterName || '?'} size="xs" className="ring-0" />
            <span className="font-medium text-gray-700 truncate">{commenterName || 'Anonymous'}</span>
            {onChangeName && (
              <button onClick={onChangeName} className="ml-auto inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 hover:text-indigo-700">
                <Pencil size={11} /> Change name
              </button>
            )}
          </div>
        )}
      </div>

      {/* New comment from a selection / a frame */}
      {pendingComment && (
        <PendingComposer
          key={`${pendingComment.scene_id || ''}|${pendingComment.cell || ''}|${pendingComment.selected_text || ''}|${pendingComment.anchor ? `${pendingComment.anchor.x},${pendingComment.anchor.y}` : ''}`}
          pending={pendingComment}
          scenes={scenes}
          sceneLabel={pendingComment.anchor?.shot_id ? shotLabel(pendingComment.anchor.shot_id) : sceneLabel(pendingComment.scene_id)}
          people={people}
          canAssign={isCp && people.length > 0}
          guest={!isCp}
          onSubmit={onSubmitComment}
          onCancel={onClose}
        />
      )}

      {/* Threads */}
      <div className="flex-1 overflow-y-auto px-3 sm:px-4 py-3 space-y-4">
        {visible.length === 0 && !pendingComment && (
          <div className="text-center py-14 px-6">
            <div className="w-12 h-12 mx-auto mb-3 rounded-2xl bg-white border border-gray-200/70 shadow-sm flex items-center justify-center">
              <MessageSquareDashed size={22} className="text-gray-300" />
            </div>
            <p className="text-sm font-medium text-gray-600">
              {tab === 'assigned' ? 'Nothing assigned to you' : tab === 'suggestions' ? 'No suggestions waiting' : tab === 'resolved' ? 'Nothing resolved yet' : 'No open comments'}
            </p>
            <p className="text-xs text-gray-400 mt-1">
              {tab === 'open' ? 'Select text in the script to comment or suggest an edit.' : 'You’re all caught up.'}
            </p>
          </div>
        )}

        {groups.map(g => (
          <section key={g.key}>
            {g.label && (
              <div className="sticky top-0 z-10 -mx-1 px-1 py-1 mb-1.5 bg-gray-50/95 backdrop-blur-sm flex items-center gap-2">
                <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wide truncate">{g.label}</span>
                <span className="text-[10px] text-gray-400">{g.items.length}</span>
              </div>
            )}
            <div className="space-y-2.5">
              {g.items.map(t => (
                <CommentThread
                  key={t.id}
                  ref={el => { threadRefs.current[t.id] = el; }}
                  thread={t.suggestion && t.text === SUGGESTION_ONLY_TEXT ? { ...t, text: '' } : t}
                  people={people}
                  me={me}
                  sceneLabel={g.label ? (t.anchor?.shot_id ? shotLabel(t.anchor.shot_id) : null) : threadLabel(t)}
                  pinNumber={pins.get(t.id) || null}
                  active={activeId === t.id}
                  onActivate={() => setActiveId(t.id)}
                  canEdit={!!api}
                  canDelete={!!api}
                  canAssign={isCp && people.length > 0}
                  canDecide={canDecide}
                  canResolve={!!onResolve || !!api}
                  canReply={!!onReply || !!api}
                  onReply={doReply}
                  onResolve={doResolve}
                  onEdit={doEdit}
                  onDelete={doDelete}
                  onAssign={doAssign}
                  onDecide={doDecide}
                  onFocus={onFocusComment ? (th) => onFocusComment(th) : undefined}
                />
              ))}
            </div>
          </section>
        ))}
      </div>

      {/* Whole-script comment */}
      {!pendingComment && onSubmitComment && tab !== 'resolved' && (
        <GeneralComposer
          people={people}
          onSubmit={(text, mentions) => {
            if (!me.id && !String(commenterName || '').trim() && onChangeName) { onChangeName(); return false; }   // guests: a name first
            return onSubmitComment({ text, mentions, ...(isCp ? {} : { client_key: clientKey() }) });
          }}
        />
      )}
    </div>
  );
}

/** The composer for a new comment on a selection, a scene, or a frame: Comment or Suggest edit, optional Assign. */
function PendingComposer({ pending, scenes, sceneLabel, people, canAssign, guest, onSubmit, onCancel }) {
  const scene = (scenes || []).find(s => String(s.id) === String(pending.scene_id));
  const fieldFromCell = SUGGEST_FIELDS.includes(pending.cell) ? pending.cell : null;
  const canSuggest = !!scene && !pending.anchor;
  const [mode, setMode] = useState('comment');
  const [text, setText] = useState('');
  const [field, setField] = useState(fieldFromCell || 'what_we_see');
  const original = useMemo(() => {
    if (!scene) return '';
    if (pending.selected_text && fieldFromCell === field) return String(pending.selected_text);
    return plainFromHtml(scene[field] || '');
  }, [scene, field, fieldFromCell, pending.selected_text]);
  const [to, setTo] = useState(original);
  const [assign, setAssign] = useState(null);   // { id, due }
  const [assignOpen, setAssignOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => { setTo(original); }, [original]);
  useEffect(() => { setTimeout(() => inputRef.current?.focus(), 80); }, [mode]);

  const changed = mode === 'suggest' && to.trim() !== original.trim();
  const ready = mode === 'suggest' ? changed : !!text.trim();
  const assignee = assign ? people.find(p => String(p.id) === String(assign.id)) : null;

  async function submit(t = text, mentions) {
    if (!ready || sending) return;
    const { rect, ...rest } = pending;   // eslint-disable-line no-unused-vars
    const note = String(t || '').trim();
    const payload = {
      ...rest,
      text: note || (mode === 'suggest' ? SUGGESTION_ONLY_TEXT : ''),
      mentions: mentions || [],
      ...(assign ? { assignee_id: assign.id, due_date: assign.due || null } : {}),
      ...(mode === 'suggest' ? { cell: field, selected_text: original, suggestion: { scene_id: String(scene.id), field, from: original, to } } : {}),
      ...(guest ? { client_key: clientKey() } : {}),
    };
    setSending(true);
    try { await onSubmit?.(payload); } catch (e) { toast.error(e?.message || 'Could not send'); }
    setSending(false);
  }

  return (
    <div className="bg-white border-b border-gray-200/70 px-4 sm:px-5 py-3 shrink-0 animate-fade-in max-h-[60vh] overflow-y-auto">
      <div className="flex flex-wrap items-center gap-1.5 mb-2">
        {sceneLabel && <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium bg-gray-100 text-gray-600">{sceneLabel}</span>}
        {pending.anchor && <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium bg-indigo-50 text-indigo-700"><MapPin size={11} /> New note on the frame</span>}
        {canSuggest && (
          <div className="ml-auto inline-flex rounded-full bg-gray-100 p-0.5">
            {[['comment', 'Comment', MessageSquare], ['suggest', 'Suggest edit', WandSparkles]].map(([id, label, Icon]) => (
              <button key={id} type="button" onClick={() => setMode(id)}
                className={clsx('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium transition-colors', mode === id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700')}>
                <Icon size={11} /> {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {mode === 'comment' && pending.selected_text && (
        <div className="mb-2 pl-2.5 border-l-2 border-indigo-300 text-xs text-gray-500 italic line-clamp-2">“{pending.selected_text}”</div>
      )}

      {mode === 'suggest' && (
        <div className="mb-2 space-y-2">
          {!fieldFromCell && (
            <div className="flex items-center gap-1">
              {SUGGEST_FIELDS.map(f => (
                <button key={f} type="button" onClick={() => setField(f)}
                  className={clsx('rounded-full px-2.5 py-0.5 text-xs font-medium border transition-colors', field === f ? 'border-indigo-300 bg-indigo-50 text-indigo-700' : 'border-gray-200 text-gray-500 hover:bg-gray-50')}>
                  {FIELD_LABEL[f]}
                </button>
              ))}
            </div>
          )}
          <label className="block text-[11px] font-medium text-gray-500">
            New wording{fieldFromCell && pending.selected_text ? ' for the selected text' : ` · ${FIELD_LABEL[field]}`}
            <textarea
              value={to}
              onChange={e => setTo(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit(); } if (e.key === 'Escape') onCancel?.(); }}
              rows={3}
              className="mt-1 w-full text-sm leading-relaxed text-gray-800 bg-white border border-gray-200 rounded-xl px-3 py-2 outline-none resize-y focus:border-indigo-400 focus:ring-4 focus:ring-indigo-500/10"
            />
          </label>
          {changed && <SuggestionDiff from={original} to={to} compact className="rounded-xl bg-gray-50 px-3 py-2" />}
        </div>
      )}

      <MentionTextarea
        ref={inputRef}
        value={text}
        onChange={setText}
        people={people}
        rows={mode === 'suggest' ? 1 : 3}
        placeholder={mode === 'suggest' ? 'Add a note (optional)…' : people.length ? 'Write your feedback… (@ to mention)' : 'Write your feedback…'}
        onSubmit={(t, m) => submit(t, m)}
        onCancel={onCancel}
        disabled={sending}
      />

      <div className="flex items-center gap-1.5 mt-2">
        {canAssign && (
          <span className="relative">
            {assignee ? (
              <button type="button" onClick={() => setAssignOpen(o => !o)} className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium bg-violet-50 text-violet-700">
                <CornerDownRight size={11} /> {assignee.name.split(' ')[0]}
                {assign.due && <span className="inline-flex items-center gap-0.5 opacity-80"><CalendarDays size={10} /> {dueInfo(assign.due)?.label}</span>}
              </button>
            ) : (
              <button type="button" onClick={() => setAssignOpen(o => !o)} className="inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-violet-700 hover:bg-violet-50 px-2 py-1 rounded-lg transition-colors">
                <UserRoundPlus size={13} /> Assign
              </button>
            )}
            {assignOpen && (
              <AssignPicker people={people} assigneeId={assign?.id} dueDate={assign?.due}
                onClose={() => setAssignOpen(false)}
                onSave={(id, due) => { setAssign(id ? { id, due } : null); setAssignOpen(false); }} />
            )}
          </span>
        )}
        <span className="hidden sm:inline text-[10px] text-gray-400">⌘↵ to send</span>
        <div className="ml-auto flex gap-1.5">
          <button type="button" onClick={onCancel} className="px-3 py-1.5 text-xs text-gray-500 hover:bg-gray-100 rounded-lg transition-colors">Cancel</button>
          <button type="button" onClick={() => submit()} disabled={!ready || sending}
            className="inline-flex items-center gap-1 px-3 py-1.5 bg-indigo-600 text-white text-xs font-semibold rounded-lg hover:bg-indigo-700 disabled:opacity-40 transition-colors">
            {sending ? <Loader2 size={12} className="animate-spin" /> : null}
            {mode === 'suggest' ? 'Suggest' : 'Comment'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** A comment on the whole script (no selection). */
function GeneralComposer({ people, onSubmit }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  async function send(t, mentions) {
    const body = String(t ?? text).trim();
    if (!body) return;
    setSending(true);
    try { if ((await onSubmit(body, mentions || [])) !== false) setText(''); } catch (e) { toast.error(e?.message || 'Could not send'); }
    setSending(false);
  }
  return (
    <div className="bg-white border-t border-gray-200/70 px-3 sm:px-4 py-2.5 shrink-0">
      <MentionTextarea value={text} onChange={setText} people={people} rows={1} placement="top" disabled={sending}
        placeholder="Comment on the whole script…" onSubmit={send} />
      {text.trim() && (
        <div className="flex items-center justify-end gap-1.5 mt-1.5">
          <span className="mr-auto text-[10px] text-gray-400">⌘↵ to send</span>
          <button type="button" onClick={() => send()} disabled={sending}
            className="inline-flex items-center gap-1 px-3 py-1 bg-indigo-600 text-white text-xs font-semibold rounded-lg hover:bg-indigo-700 disabled:opacity-40">
            {sending ? <Loader2 size={12} className="animate-spin" /> : 'Comment'}
          </button>
        </div>
      )}
    </div>
  );
}

// ── Comment Badge (for scene rows) ─────────────────────────────────────────────
export function CommentBadge({ count, onClick }) {
  if (!count || count <= 0) return null;
  return (
    <button onClick={onClick}
      className="inline-flex items-center gap-1 text-[10px] text-indigo-700 font-semibold bg-indigo-50 rounded-full px-2 py-0.5 hover:bg-indigo-100 transition-colors">
      <MessageSquare size={10} /> {count}
    </button>
  );
}
