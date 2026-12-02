import { useState, useRef, useEffect, forwardRef } from 'react';
import {
  Reply, CircleCheck, RotateCcw, PencilLine, Trash2, UserRoundPlus, MapPin, Check, X, Loader2, CalendarDays, CornerDownRight, TriangleAlert,
} from 'lucide-react';
import clsx from 'clsx';
import Avatar from './Avatar';
import MentionTextarea from './MentionTextarea';
import SuggestionDiff from './SuggestionDiff';
import AssignPicker from './AssignPicker';
import { timeAgo, fullDate, dueInfo, mentionParts, isMine, FIELD_LABEL } from './commentUtils';

export const pill = 'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium';

/** Comment text with @mentions in the accent colour. */
export function RichText({ text, people, className }) {
  return (
    <p className={clsx('text-sm leading-relaxed text-gray-700 whitespace-pre-wrap break-words', className)}>
      {mentionParts(text, people).map((p, i) => (p.mention
        ? <span key={i} className="text-indigo-600 font-medium">{p.text}</span>
        : <span key={i}>{p.text}</span>))}
    </p>
  );
}

/** One message (the thread's first comment or a reply): header, text, edit in place, own-comment actions. */
function Message({ c, people, me, canEdit, canDelete, onEdit, onDelete, reply = false, children }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(c.text || '');
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const mine = isMine(c, me);

  async function save(text, mentions) {
    setBusy(true);
    try { await onEdit?.(c, text, mentions); setEditing(false); } catch { /* the sidebar shows the error */ }
    setBusy(false);
  }
  async function del() {
    setBusy(true);
    try { await onDelete?.(c); } catch { /* shown by the sidebar */ }
    setBusy(false);
    setConfirmDel(false);
  }

  if (c.deleted_at) {
    return <p className={clsx('text-xs italic text-gray-400', reply ? 'py-1' : 'py-0.5')}>This comment was deleted</p>;
  }

  return (
    <div className="group/msg">
      <div className="flex items-center gap-2 min-w-0">
        <Avatar name={c.author_name} size={reply ? 'xs' : 'sm'} />
        <span className={clsx('font-semibold text-gray-900 truncate', reply ? 'text-xs' : 'text-[13px]')}>{c.author_name || 'Anonymous'}</span>
        {mine && <span className="text-[10px] text-gray-400 shrink-0">you</span>}
        <span className="text-[11px] text-gray-400 shrink-0" title={fullDate(c.created_at)}>
          {timeAgo(c.created_at)}{c.edited_at ? ' · edited' : ''}
        </span>
        {mine && !editing && (canEdit || canDelete) && (
          <span className="ml-auto flex items-center gap-0.5 shrink-0 opacity-100 sm:opacity-0 sm:group-hover/msg:opacity-100 focus-within:opacity-100 transition-opacity">
            {canEdit && (
              <button type="button" onClick={() => { setDraft(c.text || ''); setEditing(true); }} className="p-1 rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-100" title="Edit" aria-label="Edit comment">
                <PencilLine size={13} />
              </button>
            )}
            {canDelete && (
              <button type="button" onClick={() => setConfirmDel(true)} className="p-1 rounded-md text-gray-400 hover:text-red-600 hover:bg-red-50" title="Delete" aria-label="Delete comment">
                <Trash2 size={13} />
              </button>
            )}
          </span>
        )}
      </div>

      <div className={clsx(reply ? 'pl-7' : 'pl-8', 'mt-1')}>
        {children}
        {editing ? (
          <div className="mt-1">
            <MentionTextarea value={draft} onChange={setDraft} people={people} autoFocus rows={2} onSubmit={save} onCancel={() => setEditing(false)} disabled={busy} />
            <div className="flex items-center justify-end gap-1.5 mt-1.5">
              <span className="mr-auto text-[10px] text-gray-400">⌘↵ to save · Esc to cancel</span>
              <button type="button" onClick={() => setEditing(false)} className="text-xs text-gray-500 px-2.5 py-1 rounded-lg hover:bg-gray-100">Cancel</button>
              <button type="button" disabled={busy || !draft.trim()} onClick={() => save(draft.trim(), undefined)}
                className="text-xs font-semibold bg-indigo-600 text-white px-3 py-1 rounded-lg hover:bg-indigo-700 disabled:opacity-40">
                {busy ? <Loader2 size={12} className="animate-spin" /> : 'Save'}
              </button>
            </div>
          </div>
        ) : (c.text ? <RichText text={c.text} people={people} className={reply ? 'text-[13px]' : ''} /> : null)}
        {confirmDel && (
          <div className="mt-2 flex items-center gap-2 rounded-xl bg-red-50 border border-red-100 px-3 py-2 animate-fade-in">
            <span className="text-xs text-red-700 flex-1">Delete this comment?</span>
            <button type="button" onClick={() => setConfirmDel(false)} className="text-xs text-gray-600 px-2 py-1 rounded-lg hover:bg-white">Keep</button>
            <button type="button" onClick={del} disabled={busy} className="text-xs font-semibold text-white bg-red-600 px-2.5 py-1 rounded-lg hover:bg-red-700 disabled:opacity-50">
              {busy ? <Loader2 size={12} className="animate-spin" /> : 'Delete'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * A thread card: the first comment (+ its quote, suggested edit, frame pin, assignee), replies, a reply box and actions.
 * All callbacks may return promises; the sidebar does the API calls.
 */
const CommentThread = forwardRef(function CommentThread({
  thread, people = [], me, sceneLabel, pinNumber = null, active = false,
  canEdit = false, canDelete = false, canAssign = false, canDecide = false, canResolve = true, canReply = true,
  onReply, onResolve, onEdit, onDelete, onAssign, onDecide, onFocus, onActivate,
}, ref) {
  const [replying, setReplying] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [deciding, setDeciding] = useState(null);   // 'accept' | 'reject' | 'manual'
  const [conflict, setConflict] = useState(null);   // { current }
  const [showAllReplies, setShowAllReplies] = useState(false);
  const replyRef = useRef(null);
  const resolved = thread.status && thread.status !== 'open';
  const sg = thread.suggestion;
  const pending = sg && (!thread.suggestion_status || thread.suggestion_status === 'pending');
  const due = dueInfo(thread.due_date);
  const replies = thread.replies || [];
  const hiddenReplies = !showAllReplies && replies.length > 4 ? replies.length - 2 : 0;
  const shownReplies = hiddenReplies ? replies.slice(-2) : replies;

  useEffect(() => { if (replying) setTimeout(() => replyRef.current?.focus(), 40); }, [replying]);

  async function sendReply(text, mentions) {
    if (!text.trim()) return;
    setSending(true);
    try { await onReply?.(thread, text.trim(), mentions); setReplyText(''); setReplying(false); } catch { /* shown by the sidebar */ }
    setSending(false);
  }
  async function decide(accept, apply = true) {
    setDeciding(!accept ? 'reject' : apply ? 'accept' : 'manual');
    try {
      await onDecide?.(thread, accept, { apply });
      setConflict(null);
    } catch (e) {
      if (e?.status === 409 && (e.data?.code === 'text_changed' || e.data?.code === 'scene_missing')) setConflict({ current: e.data.current, code: e.data.code });
    }
    setDeciding(null);
  }

  return (
    <div
      ref={ref}
      onClick={() => onActivate?.(thread)}
      className={clsx(
        'relative rounded-2xl border bg-white shadow-sm transition-all duration-200',
        active ? 'border-indigo-300 ring-4 ring-indigo-500/10' : 'border-gray-200/70 hover:border-gray-300/80',
        resolved && !active && 'opacity-75',
      )}
    >
      <div className="px-3.5 pt-3 pb-2.5">
        {/* context chips */}
        {(sceneLabel || thread.cell || pinNumber || thread.assignee_name || resolved || sg) && (
          <div className="flex flex-wrap items-center gap-1.5 mb-2">
            {sceneLabel && (
              <button type="button" onClick={e => { e.stopPropagation(); onFocus?.(thread); }} disabled={!onFocus}
                className={clsx(pill, 'bg-gray-100 text-gray-600', onFocus && 'hover:bg-gray-200')}>{sceneLabel}</button>
            )}
            {thread.cell && FIELD_LABEL[thread.cell] && !sg && <span className={clsx(pill, 'bg-gray-50 text-gray-500 border border-gray-200/70')}>{FIELD_LABEL[thread.cell]}</span>}
            {pinNumber && (
              <button type="button" onClick={e => { e.stopPropagation(); onFocus?.(thread); }} disabled={!onFocus}
                className={clsx(pill, 'bg-indigo-50 text-indigo-700')}><MapPin size={11} /> Pin {pinNumber}</button>
            )}
            {thread.assignee_name && (
              <span className={clsx(pill, due?.overdue && !resolved ? 'bg-red-50 text-red-700' : 'bg-violet-50 text-violet-700')}>
                <CornerDownRight size={11} /> {thread.assignee_name.split(' ')[0]}
                {due && <span className="inline-flex items-center gap-0.5 opacity-80"><CalendarDays size={10} /> {due.label}</span>}
              </span>
            )}
            {sg && thread.suggestion_status === 'accepted' && <span className={clsx(pill, 'bg-emerald-50 text-emerald-700')}><Check size={11} /> Accepted</span>}
            {sg && thread.suggestion_status === 'rejected' && <span className={clsx(pill, 'bg-gray-100 text-gray-500')}><X size={11} /> Rejected</span>}
            {resolved && !(sg && thread.suggestion_status && thread.suggestion_status !== 'pending') && (
              <span className={clsx(pill, 'bg-emerald-50 text-emerald-700')}><CircleCheck size={11} /> Resolved</span>
            )}
          </div>
        )}

        <Message c={thread} people={people} me={me} canEdit={canEdit} canDelete={canDelete} onEdit={onEdit} onDelete={onDelete}>
          {thread.selected_text && !sg && !thread.deleted_at && (
            <div className="mb-1.5 pl-2.5 border-l-2 border-indigo-200 text-xs text-gray-500 italic line-clamp-2">“{thread.selected_text}”</div>
          )}
          {sg && !thread.deleted_at && (
            <div className="mb-2" onClick={e => e.stopPropagation()}>
              <SuggestionDiff from={sg.from} to={sg.to} field={sg.field} />
              {pending && canDecide && !conflict && (
                <div className="flex items-center gap-1.5 mt-2">
                  <button type="button" onClick={() => decide(true)} disabled={!!deciding}
                    className="inline-flex items-center gap-1 text-xs font-semibold bg-emerald-600 text-white px-3 py-1.5 rounded-lg hover:bg-emerald-700 disabled:opacity-50 transition-colors">
                    {deciding === 'accept' ? <Loader2 size={12} className="animate-spin" /> : <Check size={13} />} Accept
                  </button>
                  <button type="button" onClick={() => decide(false)} disabled={!!deciding}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-gray-600 bg-white border border-gray-200 px-3 py-1.5 rounded-lg hover:bg-gray-50 disabled:opacity-50 transition-colors">
                    {deciding === 'reject' ? <Loader2 size={12} className="animate-spin" /> : <X size={13} />} Reject
                  </button>
                </div>
              )}
              {pending && conflict && (
                <div className="mt-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 animate-fade-in">
                  <p className="flex items-start gap-1.5 text-xs text-amber-800">
                    <TriangleAlert size={13} className="shrink-0 mt-0.5" />
                    {conflict.code === 'scene_missing' ? 'That scene is no longer in the script.' : 'The text changed since this was suggested, so it can’t be applied automatically.'}
                  </p>
                  {conflict.current && <p className="mt-1 text-[11px] text-amber-700/90 line-clamp-3">Now: “{conflict.current}”</p>}
                  <div className="flex flex-wrap items-center gap-1.5 mt-2">
                    <button type="button" onClick={() => navigator.clipboard?.writeText(sg.to).catch(() => {})} className="text-xs text-amber-800 px-2 py-1 rounded-lg hover:bg-white">Copy suggestion</button>
                    <button type="button" onClick={() => decide(true, false)} disabled={!!deciding} className="text-xs font-semibold text-emerald-700 px-2 py-1 rounded-lg hover:bg-white">
                      {deciding === 'manual' ? <Loader2 size={12} className="animate-spin" /> : 'I applied it by hand'}
                    </button>
                    <button type="button" onClick={() => decide(false)} disabled={!!deciding} className="text-xs text-gray-600 px-2 py-1 rounded-lg hover:bg-white">Reject</button>
                  </div>
                </div>
              )}
              {!pending && thread.suggestion_decided_by && (
                <p className="mt-1.5 text-[11px] text-gray-400">
                  {thread.suggestion_status === 'accepted' ? 'Accepted' : 'Rejected'} by {thread.suggestion_decided_by} · {timeAgo(thread.suggestion_decided_at)}
                </p>
              )}
            </div>
          )}
        </Message>

        {resolved && thread.resolved_by_name && !(sg && thread.suggestion_decided_by) && (
          <p className="pl-8 mt-1 text-[11px] text-gray-400">Resolved by {thread.resolved_by_name}{thread.resolved_at ? ` · ${timeAgo(thread.resolved_at)}` : ''}</p>
        )}
      </div>

      {/* replies */}
      {replies.length > 0 && (
        <div className="border-t border-gray-100 bg-gray-50/60 px-3.5 py-2.5 space-y-2.5 rounded-b-2xl">
          {hiddenReplies > 0 && (
            <button type="button" onClick={e => { e.stopPropagation(); setShowAllReplies(true); }} className="text-xs font-medium text-indigo-600 hover:text-indigo-700">
              Show {hiddenReplies} earlier repl{hiddenReplies === 1 ? 'y' : 'ies'}
            </button>
          )}
          {shownReplies.map(r => (
            <Message key={r.id} c={r} people={people} me={me} canEdit={canEdit} canDelete={canDelete} onEdit={onEdit} onDelete={onDelete} reply />
          ))}
        </div>
      )}

      {/* reply box */}
      {replying && (
        <div className="border-t border-gray-100 px-3.5 py-2.5" onClick={e => e.stopPropagation()}>
          <MentionTextarea ref={replyRef} value={replyText} onChange={setReplyText} people={people} rows={1} placeholder="Reply… (@ to mention)"
            onSubmit={sendReply} onCancel={() => setReplying(false)} disabled={sending} placement="top" />
          <div className="flex items-center justify-end gap-1.5 mt-1.5">
            <span className="mr-auto text-[10px] text-gray-400">⌘↵ to send</span>
            <button type="button" onClick={() => setReplying(false)} className="text-xs text-gray-500 px-2.5 py-1 rounded-lg hover:bg-gray-100">Cancel</button>
            <button type="button" disabled={sending || !replyText.trim()} onClick={() => sendReply(replyText)}
              className="text-xs font-semibold bg-indigo-600 text-white px-3 py-1 rounded-lg hover:bg-indigo-700 disabled:opacity-40">
              {sending ? <Loader2 size={12} className="animate-spin" /> : 'Reply'}
            </button>
          </div>
        </div>
      )}

      {/* actions */}
      {!thread.deleted_at && (canReply || canResolve || canAssign) && (
        <div className={clsx('flex items-center gap-0.5 px-2 py-1.5 border-t border-gray-100', replies.length === 0 && !replying && 'rounded-b-2xl')} onClick={e => e.stopPropagation()}>
          {canReply && !replying && (
            <button type="button" onClick={() => setReplying(true)} className="inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-indigo-600 hover:bg-indigo-50 px-2 py-1 rounded-lg transition-colors">
              <Reply size={13} /> Reply
            </button>
          )}
          {canAssign && (
            <span className="relative">
              <button type="button" onClick={() => setAssignOpen(o => !o)} className="inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-violet-700 hover:bg-violet-50 px-2 py-1 rounded-lg transition-colors">
                <UserRoundPlus size={13} /> {thread.assignee_name ? 'Reassign' : 'Assign'}
              </button>
              {assignOpen && (
                <AssignPicker people={people} assigneeId={thread.assignee_id} dueDate={thread.due_date}
                  onClose={() => setAssignOpen(false)}
                  onSave={async (id, d) => { setAssignOpen(false); try { await onAssign?.(thread, id, d); } catch { /* shown */ } }} />
              )}
            </span>
          )}
          {canResolve && (
            resolved ? (
              <button type="button" onClick={() => onResolve?.(thread, 'open')} className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-gray-800 hover:bg-gray-100 px-2 py-1 rounded-lg transition-colors">
                <RotateCcw size={13} /> Reopen
              </button>
            ) : (
              <button type="button" onClick={() => onResolve?.(thread, 'resolved')} className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-emerald-700 hover:bg-emerald-50 px-2 py-1 rounded-lg transition-colors">
                <CircleCheck size={13} /> Resolve
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
});

export default CommentThread;
