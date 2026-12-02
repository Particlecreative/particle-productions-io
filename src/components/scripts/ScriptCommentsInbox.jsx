import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  X, CircleCheck, ExternalLink, RefreshCw, Loader2, Inbox, Reply, RotateCcw, AtSign, CornerDownRight, MessageSquare, MapPin, CalendarDays,
} from 'lucide-react';
import clsx from 'clsx';
import { toast } from '../../lib/toast';
import Avatar from './comments/Avatar';
import MentionTextarea from './comments/MentionTextarea';
import SuggestionDiff from './comments/SuggestionDiff';
import { RichText, pill } from './comments/CommentThread';
import { inboxApi, loadPeople } from './comments/commentApi';
import { timeAgo, fullDate, dueInfo, FIELD_LABEL } from './comments/commentUtils';

const TABS = [
  { id: 'needs_reply', label: 'Needs my reply' },
  { id: 'assigned', label: 'Assigned to me' },
  { id: 'open', label: 'All open' },
  { id: 'resolved', label: 'Resolved' },
];
const REASON = {
  mention: { label: 'Mentioned you', icon: AtSign, cls: 'bg-indigo-50 text-indigo-700' },
  assigned: { label: 'Assigned to you', icon: CornerDownRight, cls: 'bg-violet-50 text-violet-700' },
  reply: { label: 'New reply', icon: Reply, cls: 'bg-sky-50 text-sky-700' },
};
const SUGGESTION_ONLY_TEXT = 'Suggested an edit';
const isOpenT = (t) => t.status === 'open' || !t.status;

function countsOf(threads) {
  const c = { needs_reply: 0, assigned: 0, open: 0, resolved: 0 };
  for (const t of threads) {
    if (isOpenT(t)) {
      c.open++;
      if (t.triage?.needs_reply) c.needs_reply++;
      if (t.triage?.assigned) c.assigned++;
    } else c.resolved++;
  }
  return c;
}

/**
 * Cross-script comments triage drawer (2 Dec 2026): "Needs my reply" (tagged / assigned / replies on my threads that I
 * haven't answered) · Assigned to me · All open · Resolved (30 days) — grouped by script, with quick reply and resolve.
 * onOpenScript(scriptId, commentId) — the second argument is new; older callers can ignore it.
 */
export default function ScriptCommentsInbox({ isOpen, onClose, brandId, onOpenScript }) {
  const [threads, setThreads] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [tab, setTab] = useState(null);
  const [people, setPeople] = useState([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await inboxApi.load(brandId);
      const list = Array.isArray(data?.threads) ? data.threads : [];
      setThreads(list);
      setTab(t => t || ((data?.counts?.needs_reply || 0) > 0 ? 'needs_reply' : 'open'));
    } catch (e) {
      setError(e?.message || 'Could not load comments');
      setThreads([]);
    }
    setLoading(false);
  }, [brandId]);

  useEffect(() => { if (isOpen) { load(); loadPeople().then(setPeople); } else setTab(null); }, [isOpen, load]);
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape' && !e.defaultPrevented) onClose?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const counts = useMemo(() => countsOf(threads), [threads]);
  const current = tab || 'open';
  const visible = useMemo(() => threads.filter(t => (
    current === 'needs_reply' ? isOpenT(t) && t.triage?.needs_reply
      : current === 'assigned' ? isOpenT(t) && t.triage?.assigned
        : current === 'resolved' ? !isOpenT(t)
          : isOpenT(t)
  )), [threads, current]);

  const groups = useMemo(() => {
    const map = new Map();
    for (const t of visible) {
      if (!map.has(t.script_id)) map.set(t.script_id, { scriptId: t.script_id, title: t.script_title || 'Untitled script', project: t.project_name || null, items: [] });
      map.get(t.script_id).items.push(t);
    }
    return [...map.values()];
  }, [visible]);

  const update = (id, fn) => setThreads(list => list.map(t => (t.id === id ? fn(t) : t)));

  async function reply(t, text, mentions) {
    const row = await inboxApi.reply(t.script_id, t.id, text, mentions);
    update(t.id, x => ({
      ...x,
      replies: [...(x.replies || []), row],
      triage: { ...(x.triage || {}), needs_reply: false, reasons: [], last_at: row?.created_at || new Date().toISOString() },
    }));
  }
  async function setStatus(t, status) {
    const row = await inboxApi.setStatus(t.script_id, t.id, status);
    update(t.id, x => ({ ...x, ...row, replies: x.replies, triage: { ...(x.triage || {}), needs_reply: status === 'open' ? x.triage?.needs_reply : false } }));
    toast.success(status === 'open' ? 'Reopened' : 'Resolved');
  }

  if (!isOpen) return null;
  let rowIdx = 0;

  return (
    <>
      <div className="fixed inset-0 z-40 bg-gray-900/20 animate-fade-in" onClick={onClose} />
      <div className="fixed inset-y-0 right-0 z-50 w-full sm:w-[460px] bg-gray-50 border-l border-gray-200/70 shadow-2xl flex flex-col animate-slide-in">
        {/* Header */}
        <div className="bg-white border-b border-gray-200/70 shrink-0">
          <div className="flex items-center justify-between px-4 sm:px-5 pt-4 pb-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-indigo-50 flex items-center justify-center shrink-0">
                <Inbox size={17} className="text-indigo-600" />
              </div>
              <div className="min-w-0">
                <h3 className="font-semibold text-gray-900 text-sm leading-tight">Comments inbox</h3>
                <p className="text-[11px] text-gray-500 leading-tight">
                  {counts.needs_reply > 0 ? `${counts.needs_reply} need${counts.needs_reply === 1 ? 's' : ''} your reply · ` : ''}{counts.open} open across {new Set(threads.filter(isOpenT).map(t => t.script_id)).size} script{new Set(threads.filter(isOpenT).map(t => t.script_id)).size === 1 ? '' : 's'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button onClick={load} disabled={loading} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 transition-colors disabled:opacity-50" title="Refresh" aria-label="Refresh">
                <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
              </button>
              <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 transition-colors" aria-label="Close inbox">
                <X size={18} />
              </button>
            </div>
          </div>
          <div className="flex items-center gap-1 px-3 sm:px-4 pb-2.5 overflow-x-auto no-scrollbar">
            {TABS.map(t => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={clsx(
                  'shrink-0 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors',
                  current === t.id ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100',
                )}
              >
                {t.label}
                {counts[t.id] > 0 && (
                  <span className={clsx('rounded-full px-1.5 text-[10px] leading-4',
                    current === t.id ? 'bg-white/20 text-white' : t.id === 'needs_reply' ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-500')}>
                    {counts[t.id]}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-3 sm:px-4 py-3">
          {loading && threads.length === 0 ? (
            <div className="space-y-2.5">
              {[0, 1, 2].map(i => <div key={i} className="skeleton h-28 rounded-2xl" />)}
            </div>
          ) : error ? (
            <div className="py-16 text-center px-6">
              <p className="text-sm font-medium text-gray-600">{error}</p>
              <button onClick={load} className="mt-3 text-xs font-semibold text-indigo-600 hover:text-indigo-700">Try again</button>
            </div>
          ) : groups.length === 0 ? (
            <div className="py-16 text-center px-6">
              <div className="w-14 h-14 mx-auto mb-3 rounded-2xl bg-white border border-gray-200/70 shadow-sm flex items-center justify-center">
                <CircleCheck size={26} className="text-emerald-500" />
              </div>
              <p className="text-sm font-semibold text-gray-700">
                {current === 'needs_reply' ? 'Nothing waiting on you' : current === 'assigned' ? 'Nothing assigned to you' : current === 'resolved' ? 'Nothing resolved in the last 30 days' : 'No open comments'}
              </p>
              <p className="text-xs text-gray-400 mt-0.5">
                {current === 'needs_reply' ? 'Mentions, assignments and replies to your threads land here.' : 'All caught up.'}
              </p>
            </div>
          ) : (
            groups.map(group => (
              <section key={group.scriptId} className="mb-5">
                <div className="sticky top-0 z-10 -mx-1 px-1 py-1.5 mb-1.5 bg-gray-50/95 backdrop-blur-sm flex items-center gap-2">
                  <button onClick={() => onOpenScript?.(group.scriptId)} className="flex items-center gap-1.5 min-w-0 group/hdr text-left" title="Open this script">
                    <span className="text-[13px] font-semibold text-gray-800 truncate group-hover/hdr:text-indigo-600 transition-colors">{group.title}</span>
                    <ExternalLink size={12} className="text-gray-300 group-hover/hdr:text-indigo-500 shrink-0" />
                  </button>
                  <span className="ml-auto shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold bg-white border border-gray-200/70 text-gray-600">{group.items.length}</span>
                </div>
                {group.project && <div className="px-1 -mt-1 mb-2 text-[11px] text-gray-400 truncate">{group.project}</div>}
                <div className="space-y-2.5">
                  {group.items.map(t => (
                    <InboxCard
                      key={t.id}
                      t={t}
                      people={people}
                      delay={Math.min(rowIdx++, 14) * 25}
                      onOpen={() => onOpenScript?.(t.script_id, t.id)}
                      onReply={reply}
                      onStatus={setStatus}
                    />
                  ))}
                </div>
              </section>
            ))
          )}
        </div>
      </div>
    </>
  );
}

function InboxCard({ t, people, delay, onOpen, onReply, onStatus }) {
  const [replying, setReplying] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(null);   // 'reply' | 'status'
  const open = isOpenT(t);
  const replies = (t.replies || []).filter(r => !r.deleted_at);
  const lastReplies = replies.slice(-2);
  const due = dueInfo(t.due_date);
  const sg = t.suggestion;
  const shownText = sg && t.text === SUGGESTION_ONLY_TEXT ? '' : t.text;

  async function send(body, mentions) {
    const v = String(body ?? text).trim();
    if (!v) return;
    setBusy('reply');
    try { await onReply(t, v, mentions); setText(''); setReplying(false); } catch (e) { toast.error(e?.message || 'Could not reply'); }
    setBusy(null);
  }
  async function status(s) {
    setBusy('status');
    try { await onStatus(t, s); } catch (e) { toast.error(e?.message || 'Could not update'); }
    setBusy(null);
  }

  return (
    <div className="fs-card-in rounded-2xl border border-gray-200/70 bg-white shadow-sm overflow-hidden" style={{ animationDelay: `${delay}ms` }}>
      <div className="px-3.5 pt-3 pb-2.5">
        {(t.triage?.reasons?.length > 0 || t.cell || t.anchor || t.assignee_name || sg) && (
          <div className="flex flex-wrap items-center gap-1.5 mb-2">
            {open && (t.triage?.reasons || []).map(r => {
              const R = REASON[r];
              if (!R) return null;
              const Icon = R.icon;
              return <span key={r} className={clsx(pill, R.cls)}><Icon size={11} /> {R.label}</span>;
            })}
            {t.cell && FIELD_LABEL[t.cell] && <span className={clsx(pill, 'bg-gray-100 text-gray-600')}>{FIELD_LABEL[t.cell]}</span>}
            {t.anchor && <span className={clsx(pill, 'bg-indigo-50 text-indigo-700')}><MapPin size={11} /> On a frame</span>}
            {t.assignee_name && !(open && t.triage?.reasons?.includes('assigned')) && (
              <span className={clsx(pill, due?.overdue && open ? 'bg-red-50 text-red-700' : 'bg-violet-50 text-violet-700')}>
                <CornerDownRight size={11} /> {t.assignee_name.split(' ')[0]}
              </span>
            )}
            {due && open && (
              <span className={clsx(pill, due.overdue ? 'bg-red-50 text-red-700' : due.soon ? 'bg-amber-50 text-amber-700' : 'bg-gray-100 text-gray-600')}>
                <CalendarDays size={11} /> {due.overdue ? 'Overdue · ' : 'Due '}{due.label}
              </span>
            )}
            {sg && t.suggestion_status && t.suggestion_status !== 'pending' && (
              <span className={clsx(pill, t.suggestion_status === 'accepted' ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500')}>
                {t.suggestion_status === 'accepted' ? 'Accepted' : 'Rejected'}
              </span>
            )}
          </div>
        )}

        <div className="flex items-center gap-2 min-w-0">
          <Avatar name={t.author_name} size="sm" />
          <span className="text-[13px] font-semibold text-gray-900 truncate">{t.author_name || 'Anonymous'}</span>
          <span className="text-[11px] text-gray-400 shrink-0" title={fullDate(t.created_at)}>{timeAgo(t.created_at)}</span>
        </div>
        <div className="pl-8 mt-1">
          {t.deleted_at ? <p className="text-xs italic text-gray-400">This comment was deleted</p> : (
            <>
              {t.selected_text && !sg && <div className="mb-1.5 pl-2.5 border-l-2 border-indigo-200 text-xs text-gray-500 italic line-clamp-2">“{t.selected_text}”</div>}
              {sg && <SuggestionDiff from={sg.from} to={sg.to} compact className="mb-1.5 rounded-xl bg-gray-50 px-2.5 py-1.5" />}
              {shownText && <RichText text={shownText} people={people} className="line-clamp-4" />}
            </>
          )}
        </div>
      </div>

      {replies.length > 0 && (
        <div className="border-t border-gray-100 bg-gray-50/60 px-3.5 py-2 space-y-2">
          {replies.length > lastReplies.length && <p className="text-[11px] text-gray-400">{replies.length - lastReplies.length} earlier repl{replies.length - lastReplies.length === 1 ? 'y' : 'ies'}</p>}
          {lastReplies.map(r => (
            <div key={r.id}>
              <div className="flex items-center gap-2 min-w-0">
                <Avatar name={r.author_name} size="xs" />
                <span className="text-xs font-semibold text-gray-800 truncate">{r.author_name || 'Anonymous'}</span>
                <span className="text-[11px] text-gray-400 shrink-0" title={fullDate(r.created_at)}>{timeAgo(r.created_at)}</span>
              </div>
              <RichText text={r.text} people={people} className="pl-7 text-[13px] line-clamp-3" />
            </div>
          ))}
        </div>
      )}

      {replying && (
        <div className="border-t border-gray-100 px-3.5 py-2.5">
          <MentionTextarea value={text} onChange={setText} people={people} rows={1} autoFocus placeholder="Reply… (@ to mention)"
            onSubmit={send} onCancel={() => setReplying(false)} disabled={busy === 'reply'} placement="top" />
          <div className="flex items-center justify-end gap-1.5 mt-1.5">
            <span className="mr-auto text-[10px] text-gray-400">⌘↵ to send</span>
            <button onClick={() => setReplying(false)} className="text-xs text-gray-500 px-2.5 py-1 rounded-lg hover:bg-gray-100">Cancel</button>
            <button onClick={() => send()} disabled={busy === 'reply' || !text.trim()}
              className="text-xs font-semibold bg-indigo-600 text-white px-3 py-1 rounded-lg hover:bg-indigo-700 disabled:opacity-40">
              {busy === 'reply' ? <Loader2 size={12} className="animate-spin" /> : 'Reply'}
            </button>
          </div>
        </div>
      )}

      <div className="flex items-center gap-0.5 px-2 py-1.5 border-t border-gray-100">
        {!replying && !t.deleted_at && (
          <button onClick={() => setReplying(true)} className="inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-indigo-600 hover:bg-indigo-50 px-2 py-1 rounded-lg transition-colors">
            <Reply size={13} /> Reply
          </button>
        )}
        {replies.length > 0 && (
          <span className="inline-flex items-center gap-1 text-[11px] text-gray-400 px-1.5"><MessageSquare size={11} /> {replies.length}</span>
        )}
        <button onClick={onOpen} className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-gray-800 hover:bg-gray-100 px-2 py-1 rounded-lg transition-colors">
          <ExternalLink size={13} /> Open
        </button>
        {open ? (
          <button onClick={() => status('resolved')} disabled={busy === 'status'} className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:bg-emerald-50 px-2 py-1 rounded-lg transition-colors disabled:opacity-50">
            {busy === 'status' ? <Loader2 size={13} className="animate-spin" /> : <CircleCheck size={13} />} Resolve
          </button>
        ) : (
          <button onClick={() => status('open')} disabled={busy === 'status'} className="inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-gray-800 hover:bg-gray-100 px-2 py-1 rounded-lg transition-colors disabled:opacity-50">
            {busy === 'status' ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />} Reopen
          </button>
        )}
      </div>
    </div>
  );
}
