/**
 * One Share dialog for a script (Tomer, 2 Dec 2026: "do all"). Make links with a role (view / comment / suggest /
 * edit), an expiry, an optional password and the views they show; copy them; see who opened each one; turn them off;
 * read the approval history; download the branded PDF pack.
 *
 *   <ShareDialog
 *     open={showShare}                 // boolean
 *     onClose={() => setShowShare(false)}
 *     scriptId={scriptId}              // required
 *     script={script}                  // optional — { title, status, share_token, share_mode, project_name, scenes … }
 *     scenes={scenes}                  // optional — what's on screen (unsaved edits) for the PDF
 *     shoot={shoot}                    // optional — Shoot Mode data if the editor has it (else fetched for the PDF)
 *     onChanged={(links) => …}         // optional — after a link is made / changed / turned off
 *   />
 */
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import clsx from 'clsx';
import {
  X, Link2, Copy, Check, ExternalLink, Lock, Eye, EyeOff, Clock, Users, ChevronDown, Loader2, Plus, FileDown,
  CheckCircle2, MessageSquareWarning, Trash2, Pencil, Sparkles, History, Unlock,
} from 'lucide-react';
import { ROLES, VIEWS, ALL_VIEWS, EXPIRY_OPTIONS, roleMeta, fmtDate, ago, shareUrlFor } from './shareMeta';
import { listLinks, createLink, updateLink, revokeLink, revokeLegacy, listApprovals } from './shareApi';
import { downloadScriptPdf } from './printPack';
import { StatusPill } from './ShareParts';
import { shown } from '../../../lib/archived';

const PRESETS = [
  { id: 'client', label: 'Client review', values: { role: 'comment', views: ['table', 'storyboard', 'play'], expiry: '30', label: 'Client review' } },
  { id: 'crew', label: 'Crew', values: { role: 'view', views: ['shoot', 'storyboard'], expiry: 'none', label: 'Crew' } },
  { id: 'team', label: 'Edit with the team', values: { role: 'edit', views: ALL_VIEWS, expiry: '7', label: 'Team' } },
];

function copyText(text) {
  try { return navigator.clipboard.writeText(text); } catch { /* fall back */ }
  return new Promise((resolve) => {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch { /* nothing */ }
    document.body.removeChild(ta); resolve();
  });
}

const tomorrow = () => { const d = new Date(Date.now() + 86400000); return d.toISOString().slice(0, 10); };
const expiryLabel = (l) => {
  if (!l.expires_at) return { text: 'No expiry', tone: 'gray' };
  const t = new Date(l.expires_at).getTime();
  if (t < Date.now()) return { text: 'Expired', tone: 'red' };
  const days = Math.ceil((t - Date.now()) / 86400000);
  return { text: days <= 1 ? 'Expires today' : `Expires ${fmtDate(l.expires_at)}`, tone: days <= 2 ? 'amber' : 'gray' };
};

/** Role / views / expiry / password — new link or a change to one. */
function LinkForm({ initial, hasShoot, submitLabel, busy, onSubmit, onCancel, showLabel = true, existing = false }) {
  const [label, setLabel] = useState(initial?.label || '');
  const [role, setRole] = useState(initial?.role || 'comment');
  const [views, setViews] = useState(initial?.views?.length ? initial.views : ALL_VIEWS);
  const [expiry, setExpiry] = useState(initial?.expiry || 'none');
  const [date, setDate] = useState(initial?.date || '');
  const [pwOn, setPwOn] = useState(false);
  const [pw, setPw] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [removePw, setRemovePw] = useState(false);
  const [err, setErr] = useState('');

  const apply = (v) => { setRole(v.role); setViews(v.views); setExpiry(v.expiry); setLabel(v.label); };
  const toggleView = (id) => setViews((cur) => (cur.includes(id) ? (cur.length > 1 ? cur.filter((x) => x !== id) : cur) : ALL_VIEWS.filter((x) => [...cur, id].includes(x))));

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    if (expiry === 'date' && !date) return setErr('Pick the date the link stops working');
    if (pwOn && pw.length < 4) return setErr('Use a password of at least 4 characters');
    const body = { role, views, label: label.trim() };
    if (!existing || expiry !== 'keep') body.expires = expiry === 'date' ? date : expiry;
    if (pwOn && pw) body.password = pw;
    if (existing && removePw) body.remove_password = true;
    try { await onSubmit(body); } catch (x) { setErr(x.message); }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      {!existing && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-0.5 flex items-center gap-1 text-[11px] font-medium text-gray-400"><Sparkles size={11} /> Quick</span>
          {PRESETS.map((p) => (
            <button key={p.id} type="button" onClick={() => apply(p.values)}
              className="rounded-full border border-gray-200 bg-white px-2.5 py-0.5 text-xs font-medium text-gray-600 transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700">{p.label}</button>
          ))}
        </div>
      )}

      {showLabel && (
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-gray-600">Who is it for?</span>
          <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} placeholder="e.g. Client review, Agency, Crew"
            className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm outline-none transition focus:border-indigo-300 focus:ring-4 focus:ring-indigo-100" />
        </label>
      )}

      <div>
        <span className="mb-1.5 block text-xs font-medium text-gray-600">They can</span>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {ROLES.map(({ id, label: l, icon: Icon }) => (
            <button key={id} type="button" onClick={() => setRole(id)} aria-pressed={role === id}
              className={clsx('flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-[13px] font-medium transition',
                role === id ? 'border-indigo-300 bg-indigo-50 text-indigo-700 ring-2 ring-indigo-100' : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300')}>
              <Icon size={14} /> {l}
            </button>
          ))}
        </div>
        <p className="mt-1.5 text-xs text-gray-500">{roleMeta(role).desc}</p>
      </div>

      <div>
        <span className="mb-1.5 block text-xs font-medium text-gray-600">The link shows</span>
        <div className="flex flex-wrap gap-1.5">
          {VIEWS.map(({ id, label: l, icon: Icon, desc }) => {
            const on = views.includes(id);
            return (
              <button key={id} type="button" onClick={() => toggleView(id)} aria-pressed={on} title={desc}
                className={clsx('flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition',
                  on ? 'border-indigo-200 bg-indigo-600 text-white shadow-sm' : 'border-gray-200 bg-white text-gray-500 hover:text-gray-800')}>
                <Icon size={12} /> {l}{id === 'shoot' && !hasShoot ? <span className={clsx('text-[10px]', on ? 'text-indigo-100' : 'text-gray-400')}>· when ready</span> : null}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-gray-600">Expires</span>
          <select value={expiry} onChange={(e) => setExpiry(e.target.value)}
            className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-300 focus:ring-4 focus:ring-indigo-100">
            {existing && <option value="keep">Keep as it is</option>}
            {EXPIRY_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
          {expiry === 'date' && (
            <input type="date" min={tomorrow()} value={date} onChange={(e) => setDate(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-300 focus:ring-4 focus:ring-indigo-100" />
          )}
        </label>
        <div>
          <span className="mb-1 block text-xs font-medium text-gray-600">Password</span>
          {!pwOn ? (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => { setPwOn(true); setRemovePw(false); }}
                className="flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-600 transition hover:border-gray-300">
                <Lock size={13} /> {existing && initial?.has_password ? 'Change password' : 'Add a password'}
              </button>
              {existing && initial?.has_password && (
                <label className="flex items-center gap-1.5 text-xs text-gray-500">
                  <input type="checkbox" checked={removePw} onChange={(e) => setRemovePw(e.target.checked)} className="accent-indigo-600" /> Remove it
                </label>
              )}
            </div>
          ) : (
            <div className="relative">
              <input type={showPw ? 'text' : 'password'} autoFocus autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="At least 4 characters"
                className="w-full rounded-xl border border-gray-200 bg-white py-2 pl-3 pr-16 text-sm outline-none focus:border-indigo-300 focus:ring-4 focus:ring-indigo-100" />
              <div className="absolute inset-y-0 right-1.5 flex items-center gap-0.5">
                <button type="button" onClick={() => setShowPw((v) => !v)} className="rounded-lg p-1 text-gray-400 hover:text-gray-700" aria-label={showPw ? 'Hide password' : 'Show password'}>{showPw ? <EyeOff size={14} /> : <Eye size={14} />}</button>
                <button type="button" onClick={() => { setPwOn(false); setPw(''); }} className="rounded-lg p-1 text-gray-400 hover:text-gray-700" aria-label="No password"><X size={14} /></button>
              </div>
            </div>
          )}
        </div>
      </div>

      {err && <p className="text-xs text-red-600">{err}</p>}
      <div className="flex justify-end gap-2">
        {onCancel && <button type="button" onClick={onCancel} className="rounded-xl border border-gray-200 px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50">Cancel</button>}
        <button type="submit" disabled={busy}
          className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60">
          {busy ? <Loader2 size={14} className="animate-spin" /> : existing ? <Check size={14} /> : <Plus size={14} />} {submitLabel}
        </button>
      </div>
    </form>
  );
}

function LinkCard({ link, fresh, hasShoot, onRevoke, onSave }) {
  const [copied, setCopied] = useState(false);
  const [seenOpen, setSeenOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const url = shareUrlFor(link.token);
  const role = roleMeta(link.role);
  const RoleIcon = role.icon;
  const exp = expiryLabel(link);
  const dead = exp.tone === 'red';

  const copy = async () => {
    try { await copyText(url); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* clipboard refused (no click) — the Copy button still works */ }
  };
  const cardRef = useRef(null);
  useEffect(() => { if (fresh) { copy(); cardRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } }, [fresh]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <li ref={cardRef} className={clsx('rounded-2xl border bg-white p-3.5 shadow-sm transition', fresh ? 'border-indigo-200 ring-4 ring-indigo-50' : 'border-gray-200/70', dead && 'opacity-70')}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={clsx('flex h-8 w-8 shrink-0 items-center justify-center rounded-xl', link.legacy ? 'bg-gray-100 text-gray-500' : 'bg-indigo-50 text-indigo-600')}><RoleIcon size={15} /></span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-gray-900">{link.label || `${role.label} link`}</p>
          <p className="flex flex-wrap items-center gap-x-2 text-[11.5px] text-gray-500">
            <span>{role.label}</span>
            <span className={clsx('flex items-center gap-1', exp.tone === 'red' && 'text-red-600', exp.tone === 'amber' && 'text-amber-600')}><Clock size={10} /> {exp.text}</span>
            {link.has_password && <span className="flex items-center gap-1"><Lock size={10} /> Password</span>}
            {!link.legacy && link.views?.length < ALL_VIEWS.length && <span>{link.views.map((v) => VIEWS.find((x) => x.id === v)?.label).join(' · ')}</span>}
          </p>
        </div>
        <div className="flex items-center gap-1">
          {!link.legacy && !editing && (
            <button type="button" onClick={() => setEditing(true)} title="Change" className="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700"><Pencil size={14} /></button>
          )}
          {confirm ? (
            <span className="flex items-center gap-1 text-xs">
              <span className="text-gray-500">Turn off?</span>
              <button type="button" disabled={busy} onClick={async () => { setBusy(true); try { await onRevoke(link); } finally { setBusy(false); setConfirm(false); } }}
                className="rounded-lg bg-red-600 px-2 py-1 font-semibold text-white hover:bg-red-700">{busy ? <Loader2 size={12} className="animate-spin" /> : 'Yes'}</button>
              <button type="button" onClick={() => setConfirm(false)} className="rounded-lg px-2 py-1 text-gray-500 hover:bg-gray-100">No</button>
            </span>
          ) : (
            <button type="button" onClick={() => setConfirm(true)} title="Turn this link off" className="rounded-lg p-1.5 text-gray-400 transition hover:bg-red-50 hover:text-red-600"><Trash2 size={14} /></button>
          )}
        </div>
      </div>

      <div className="mt-2.5 flex items-center gap-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-xl bg-gray-50 px-2.5 py-1.5 ring-1 ring-inset ring-gray-200/70">
          <Link2 size={12} className="shrink-0 text-gray-400" />
          <input readOnly value={url} onFocus={(e) => e.target.select()} className="min-w-0 flex-1 bg-transparent text-xs text-gray-600 outline-none" aria-label="Share link" />
        </div>
        <button type="button" onClick={copy}
          className={clsx('flex shrink-0 items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold transition', copied ? 'bg-emerald-600 text-white' : 'bg-gray-900 text-white hover:bg-black')}>
          {copied ? <><Check size={12} /> Copied</> : <><Copy size={12} /> Copy</>}
        </button>
        <a href={url} target="_blank" rel="noopener noreferrer" title="Open the share page" className="shrink-0 rounded-xl p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700"><ExternalLink size={14} /></a>
      </div>

      <button type="button" onClick={() => setSeenOpen((v) => !v)} disabled={!link.seen_count}
        className="mt-2 flex items-center gap-1.5 text-xs text-gray-500 transition enabled:hover:text-gray-800 disabled:cursor-default">
        <Users size={12} />
        {link.seen_count ? <>Seen by {link.seen_by.length ? [...new Set(link.seen_by.map((s) => s.name))].slice(0, 3).join(', ') : `${link.seen_count}`}{link.seen_count > 3 ? ` · ${link.seen_count} opens` : ''}</> : 'Not opened yet'}
        {link.seen_count > 0 && <ChevronDown size={12} className={clsx('transition', seenOpen && 'rotate-180')} />}
      </button>
      {seenOpen && link.seen_by.length > 0 && (
        <ul className="mt-1.5 max-h-40 space-y-1 overflow-y-auto rounded-xl bg-gray-50 p-2 ring-1 ring-inset ring-gray-200/70">
          {link.seen_by.map((s, i) => (
            <li key={i} className="flex items-center gap-2 text-xs">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white" style={{ background: `hsl(${((s.name || 'A').charCodeAt(0) * 37) % 360}, 45%, 55%)` }}>{(s.name || 'A')[0].toUpperCase()}</span>
              <span className={clsx('flex-1 truncate', s.name === 'Anonymous' ? 'text-gray-400' : 'text-gray-700')}>{s.name}</span>
              <span className="text-gray-400" title={fmtDate(s.at, true)}>{ago(s.at)}</span>
            </li>
          ))}
        </ul>
      )}
      {link.legacy && <p className="mt-2 text-[11px] text-gray-400">The script’s first link. To add a password, an expiry or choose views, make a new link.</p>}

      {editing && (
        <div className="mt-3 border-t border-gray-100 pt-3">
          <LinkForm existing hasShoot={hasShoot} busy={busy} submitLabel="Save"
            initial={{ label: link.label, role: link.role, views: link.views, expiry: 'keep', has_password: link.has_password }}
            onCancel={() => setEditing(false)}
            onSubmit={async (body) => { setBusy(true); try { await onSave(link, body); setEditing(false); } finally { setBusy(false); } }} />
        </div>
      )}
    </li>
  );
}

function ApprovalsList({ approvals }) {
  if (!approvals.length) {
    return (
      <div className="rounded-2xl border border-dashed border-gray-200 px-4 py-10 text-center">
        <History size={22} className="mx-auto mb-2 text-gray-300" />
        <p className="text-sm text-gray-500">No approvals yet</p>
        <p className="mt-0.5 text-xs text-gray-400">When someone approves or asks for changes on a share link, it shows here.</p>
      </div>
    );
  }
  return (
    <ol className="relative space-y-3 before:absolute before:bottom-2 before:left-[15px] before:top-2 before:w-px before:bg-gray-200">
      {approvals.map((a) => {
        const ok = a.decision === 'approved';
        return (
          <li key={a.id} className="relative flex gap-3">
            <span className={clsx('z-[1] flex h-8 w-8 shrink-0 items-center justify-center rounded-full ring-4 ring-white', ok ? 'bg-emerald-600 text-white' : 'bg-amber-100 text-amber-700')}>
              {ok ? <CheckCircle2 size={15} /> : <MessageSquareWarning size={15} />}
            </span>
            <div className="min-w-0 flex-1 rounded-2xl border border-gray-200/70 bg-white px-3.5 py-2.5 shadow-sm">
              <p className="text-sm text-gray-900">
                <b className="font-semibold">{a.name || 'Someone'}</b> {ok ? 'approved' : 'asked for changes'}
                {ok && a.version_number ? <span className="ml-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200">v{a.version_number}</span> : null}
              </p>
              <p className="text-[11.5px] text-gray-500">{fmtDate(a.created_at, true)}{a.link_label ? ` · via ${a.link_label}` : ''}</p>
              {a.note && <p className="mt-1.5 whitespace-pre-wrap text-[13px] text-gray-700">{a.note}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export default function ShareDialog({ open, onClose, scriptId, script, scenes, shoot, onChanged }) {
  const [tab, setTab] = useState('links');
  const [links, setLinks] = useState([]);
  const [approvals, setApprovals] = useState([]);
  const [status, setStatus] = useState(script?.status || null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [freshId, setFreshId] = useState(null);
  const [showOff, setShowOff] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const hasShoot = !!(shoot?.shots?.length || script?.shoot?.shots?.length);

  const load = useCallback(async () => {
    if (!scriptId) return;
    setErr('');
    try {
      const [l, a] = await Promise.all([listLinks(scriptId), listApprovals(scriptId).catch(() => ({ approvals: [] }))]);
      setLinks(l.links || []);
      setApprovals(a.approvals || []);
      if (l.status) setStatus(l.status);
      return l.links || [];
    } catch (x) { setErr(x.message); return null; } finally { setLoading(false); }
  }, [scriptId]);

  useEffect(() => { if (open) { setLoading(true); setFreshId(null); load(); } }, [open, load]);
  useEffect(() => {
    if (!open) return undefined;
    const h = (e) => { if (e.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);

  // the link just made first, then the newest; the original single link last
  const live = useMemo(() => links.filter((l) => !l.revoked_at).sort((a, b) => (
    (b.id === freshId) - (a.id === freshId) || (!!a.legacy - !!b.legacy) || (new Date(b.created_at || 0) - new Date(a.created_at || 0))
  )), [links, freshId]);
  const off = useMemo(() => links.filter((l) => l.revoked_at), [links]);
  useEffect(() => { if (!loading && open && !live.length) setCreating(true); }, [loading, open, live.length]);

  const after = async () => { const l = await load(); if (l) onChanged?.(l); };
  const make = async (body) => {
    setBusy(true);
    try {
      const { link } = await createLink(scriptId, body);
      setFreshId(link?.id || null);
      setCreating(false);
      await after();
    } finally { setBusy(false); }
  };
  const save = async (link, body) => { await updateLink(link.id, body); await after(); };
  const revoke = async (link) => {
    if (link.legacy) await revokeLegacy(scriptId); else await revokeLink(link.id);
    await after();
  };
  const pdf = async () => {
    setPdfBusy(true);
    try { await downloadScriptPdf(scriptId, { scenes, script: script?.scenes ? { ...script, scenes: scenes || script.scenes } : undefined, shoot: shoot === undefined ? undefined : shoot }); }
    catch (x) { setErr(x.message || 'Couldn’t make the PDF'); }
    finally { setPdfBusy(false); }
  };

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-gray-900/40 backdrop-blur-[2px] animate-fade-in sm:items-center sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="share-dialog-title"
        className="flex max-h-[94vh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:max-h-[88vh] sm:max-w-xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        {/* header */}
        <div className="flex items-start gap-3 border-b border-gray-100 px-5 pb-3 pt-4">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm"><Link2 size={18} /></span>
          <div className="min-w-0 flex-1">
            <h2 id="share-dialog-title" className="text-base font-semibold text-gray-900">Share</h2>
            <p className="flex items-center gap-2 truncate text-[13px] text-gray-500">
              <span className="truncate">{script?.title || 'Script'}</span>
              {status && <StatusPill status={status} />}
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700" aria-label="Close"><X size={18} /></button>
        </div>
        <div className="flex gap-1 border-b border-gray-100 px-5">
          {[['links', `Links${live.length ? ` · ${live.length}` : ''}`], ...(shown('script-approvals') || approvals.length ? [['approvals', `Approvals${approvals.length ? ` · ${approvals.length}` : ''}`]] : [])].map(([id, label]) => (
            <button key={id} type="button" onClick={() => setTab(id)}
              className={clsx('-mb-px border-b-2 px-2.5 py-2.5 text-[13px] font-medium transition', tab === id ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-gray-500 hover:text-gray-800')}>{label}</button>
          ))}
        </div>

        {/* body */}
        <div className="min-h-0 flex-1 overflow-y-auto bg-gray-50/60 px-5 py-4">
          {err && <p className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700 ring-1 ring-inset ring-red-100">{err}</p>}
          {loading ? (
            <div className="flex justify-center py-12"><Loader2 size={20} className="animate-spin text-gray-400" /></div>
          ) : tab === 'links' ? (
            <div className="space-y-3">
              {creating ? (
                <div className="rounded-2xl border border-gray-200/70 bg-white p-4 shadow-sm">
                  <p className="mb-3 text-sm font-semibold text-gray-900">New link</p>
                  <LinkForm hasShoot={hasShoot} busy={busy} submitLabel="Create link" onSubmit={make} onCancel={live.length ? () => setCreating(false) : null} />
                </div>
              ) : (
                <button type="button" onClick={() => setCreating(true)}
                  className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-gray-300 bg-white px-4 py-3 text-sm font-medium text-gray-600 transition hover:border-indigo-300 hover:text-indigo-700">
                  <Plus size={15} /> New link
                </button>
              )}
              {live.length > 0 && (
                <ul className="space-y-2.5">
                  {live.map((l) => <LinkCard key={l.id} link={l} fresh={l.id === freshId} hasShoot={hasShoot} onRevoke={revoke} onSave={save} />)}
                </ul>
              )}
              {off.length > 0 && (
                <div>
                  <button type="button" onClick={() => setShowOff((v) => !v)} className="flex items-center gap-1 text-xs text-gray-400 hover:text-gray-600">
                    <ChevronDown size={12} className={clsx('transition', showOff && 'rotate-180')} /> Turned off ({off.length})
                  </button>
                  {showOff && (
                    <ul className="mt-2 space-y-1.5">
                      {off.map((l) => (
                        <li key={l.id} className="flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-xs text-gray-400 ring-1 ring-inset ring-gray-200/70">
                          <Unlock size={12} /> <span className="flex-1 truncate">{l.label || `${roleMeta(l.role).label} link`}</span>
                          <span>off {fmtDate(l.revoked_at)}</span><span>· {l.seen_count || 0} opens</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          ) : (
            <ApprovalsList approvals={approvals} />
          )}
        </div>

        {/* footer */}
        <div className="flex items-center gap-2 border-t border-gray-100 bg-white px-5 py-3">
          <button type="button" onClick={pdf} disabled={pdfBusy}
            className="flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-[13px] font-medium text-gray-700 transition hover:bg-gray-50 disabled:opacity-60">
            {pdfBusy ? <Loader2 size={14} className="animate-spin" /> : <FileDown size={14} />} Download PDF
          </button>
          <p className="ml-auto hidden text-[11px] text-gray-400 sm:block">Cover, script, storyboard{hasShoot ? ', shot board and shot list' : ''}</p>
          <button type="button" onClick={onClose} className="ml-auto rounded-xl bg-gray-900 px-4 py-2 text-[13px] font-semibold text-white transition hover:bg-black sm:ml-2">Done</button>
        </div>
      </div>
    </div>
  );
}
