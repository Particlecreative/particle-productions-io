import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Send, Clapperboard, Link2, FileDown, Copy, Check, ExternalLink, FolderOpen, Download, Loader2, AlertCircle,
  CheckCircle2, Unlink, Plus, StickyNote, ListChecks,
} from 'lucide-react';
import clsx from 'clsx';
import Sheet from './Sheet';
import ConfirmAction from './ConfirmAction';
import StatusPill, { StatusSteps } from './StatusPill';
import { homeApi, nextProductionId } from './homeApi';
import { downloadShotListPdf } from './shotListPdf';
import { relTime } from './format';
import { useAuth } from '../../../context/AuthContext';
import { useBrand } from '../../../context/BrandContext';

function Step({ n, title, done, children, hint }) {
  return (
    <section className="rounded-2xl border border-gray-200/70 bg-white p-4 shadow-sm dark:border-white/10">
      <div className="flex items-start gap-3">
        <span className={clsx('flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
          done ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-500')}>
          {done ? <Check size={13} /> : n}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
          {hint && <p className="mt-0.5 text-xs text-gray-500">{hint}</p>}
          <div className="mt-3">{children}</div>
        </div>
      </div>
    </section>
  );
}

const STEP_LABEL = {
  production: 'Linked the production', attach: 'Added the note + links to the production', 'monday-link': 'Linked a Monday item',
  'monday-unlink': 'Unlinked the Monday item', 'monday-post': 'Posted the update on Monday', 'in-production': 'Moved to In production',
};

/**
 * "Approved → hand off": everything a producer does when a script is approved, one explicit click (and a confirm) each.
 *  1. link or create the production (existing productions API — creating one is for admins)
 *  2. a note with the summary + "Shooting" links (script, on-set shot list) on the production — CP only
 *  3. a Monday update on a linked item — only when clicked and confirmed (Studio boards, as you when connected)
 *  4. the frames and the shot list PDF to download (CP can't upload into Frame.io / Dropbox folders yet) + the
 *     production's folder links to drop them in
 *  5. status → In production
 * Props: scriptId (required), open, onClose, productions (the brand's productions, for the picker),
 *        onChanged(card) — the script's new card after a change (status, production…).
 */
export default function HandoffPanel({ scriptId, open, onClose, productions = [], onChanged }) {
  const { isAdmin } = useAuth();
  const { brandId } = useBrand();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [pick, setPick] = useState('');
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [note, setNote] = useState('');
  const [mondayInput, setMondayInput] = useState('');
  const [mondayBusy, setMondayBusy] = useState(false);
  const [mondayText, setMondayText] = useState('');
  const [copied, setCopied] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const d = await homeApi.handoff(scriptId);
      setData(d);
      setMondayText((t) => t || d.summary || '');
      setNewName((n) => n || d.card?.title || '');
    } catch (e) { setError(e.message); }
  }, [scriptId]);
  useEffect(() => { if (open && scriptId) { setData(null); setMondayText(''); setNewName(''); load(); } }, [open, scriptId, load]);

  const prodChoices = useMemo(() => [...productions]
    .filter(p => !brandId || !p.brand_id || p.brand_id === brandId)
    .sort((a, b) => String(b.id).localeCompare(String(a.id), undefined, { numeric: true })), [productions, brandId]);

  const card = data?.card;
  const done = (step) => (data?.log || []).some(l => l.step === step);
  const readOnly = data && !data.can_hand_off;
  const approved = card && (card.status === 'approved' || card.status === 'production');

  async function afterChange(res) {
    if (res?.card) onChanged?.(res.card);
    await load();
  }

  async function makePdf() {
    setPdfBusy(true); setError('');
    try { await downloadShotListPdf(await homeApi.set(scriptId)); } catch (e) { setError(e.message); }
    setPdfBusy(false);
  }
  async function copySummary() {
    try { await navigator.clipboard.writeText(data?.summary || ''); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { setError('Couldn’t copy — select the text and copy it'); }
  }
  async function linkMonday() {
    setMondayBusy(true); setError('');
    try { await homeApi.linkMonday(scriptId, mondayInput); setMondayInput(''); await load(); } catch (e) { setError(e.message); }
    setMondayBusy(false);
  }

  const prodName = data?.production ? `${data.production.project_name || data.production.id}` : '';
  const nextId = nextProductionId(productions);

  return (
    <Sheet open={open} onClose={onClose} title="Hand off to production" subtitle={card?.title} icon={Send}>
      {!data && !error ? (
        <div className="space-y-3">{[0, 1, 2, 3].map(i => <div key={i} className="skeleton-block h-24 rounded-2xl" />)}</div>
      ) : (
        <div className="space-y-3">
          {error && <div className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-xs text-red-600"><AlertCircle size={14} className="mt-px shrink-0" /> {error}</div>}
          {card && (
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-gray-200/70 bg-white p-3 shadow-sm dark:border-white/10">
              <StatusPill status={card.status} />
              <StatusSteps status={card.status} />
              {data.handed_off_at && <span className="ml-auto text-xs text-gray-500">Handed off {relTime(data.handed_off_at)}{data.handed_off_by ? ` by ${data.handed_off_by.split(' ')[0]}` : ''}</span>}
            </div>
          )}
          {card && !approved && (
            <div className="rounded-xl bg-amber-50 p-3 text-xs text-amber-700">Approve the script first (in the editor) — then hand it off.</div>
          )}
          {readOnly && <div className="rounded-xl bg-gray-100 p-3 text-xs text-gray-600">Producers and admins hand scripts off. You can still download the shot list and the frames.</div>}

          {card && (
            <>
              {/* 1 · production */}
              <Step n={1} title="Production" done={!!data.production} hint={data.production ? null : 'Link the production this script is shot in.'}>
                {data.production ? (
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium text-gray-800">{prodName}</span>
                    <span className="font-mono text-xs text-gray-400">{data.production.id}</span>
                    {data.production.stage && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] text-gray-600">{data.production.stage}</span>}
                    <Link to={`/production/${data.production.id}`} className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline">Open <ExternalLink size={12} /></Link>
                  </div>
                ) : readOnly ? <p className="text-xs text-gray-500">No production linked yet.</p> : (
                  <div className="space-y-3">
                    <div className="flex flex-wrap gap-2">
                      <select value={pick} onChange={(e) => setPick(e.target.value)} className="h-9 min-w-0 flex-1 rounded-xl border border-gray-200 bg-white px-3 text-sm outline-none focus:ring-2 focus:ring-indigo-100">
                        <option value="">Pick a production…</option>
                        {prodChoices.map(p => <option key={p.id} value={p.id}>{p.id} · {p.project_name}</option>)}
                      </select>
                      {pick && (
                        <ConfirmAction label="Link" icon={Link2} tone="neutral"
                          confirm={<>Link this script to <b>{prodChoices.find(p => p.id === pick)?.project_name || pick}</b> ({pick})?</>}
                          confirmLabel="Link it"
                          onConfirm={async () => afterChange(await homeApi.linkProduction(scriptId, pick))} />
                      )}
                    </div>
                    {isAdmin ? (
                      creating ? (
                        <div className="space-y-2 rounded-xl bg-gray-50 p-3">
                          <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Production name" className="h-9 w-full rounded-xl border border-gray-200 bg-white px-3 text-sm outline-none focus:ring-2 focus:ring-indigo-100" />
                          <ConfirmAction label={`Create ${nextId}`} icon={Plus} disabled={!newName.trim()}
                            confirm={<>Create production <b>{nextId}</b> “{newName.trim()}” (Shoot, Pending) in Productions and link this script to it?</>}
                            confirmLabel="Create and link"
                            onConfirm={async () => {
                              const year = new Date().getFullYear();
                              const prod = await homeApi.createProduction({ id: nextId, brand_id: brandId, project_name: newName.trim(), production_type: 'Shoot', stage: 'Pending', production_year: year });
                              setCreating(false);
                              await afterChange(await homeApi.linkProduction(scriptId, prod?.id || nextId));
                            }} />
                        </div>
                      ) : (
                        <button onClick={() => setCreating(true)} className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline"><Plus size={13} /> Create a new production</button>
                      )
                    ) : <p className="text-[11px] text-gray-400">Not listed? An admin creates productions.</p>}
                  </div>
                )}
              </Step>

              {/* 2 · note + links on the production */}
              <Step n={2} title="Attach to the production" done={data.attached || done('attach')}
                hint="A note with the summary on the production’s updates, and the script + on-set shot list under Links → Shooting.">
                <details className="group rounded-xl bg-gray-50 p-3">
                  <summary className="flex cursor-pointer list-none items-center gap-1.5 text-xs font-medium text-gray-600"><StickyNote size={13} /> The summary <span className="ml-auto text-gray-400 group-open:hidden">Show</span></summary>
                  <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap font-sans text-xs leading-relaxed text-gray-700">{data.summary}</pre>
                </details>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button onClick={copySummary} className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50">
                    {copied ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />} {copied ? 'Copied' : 'Copy'}
                  </button>
                  {data.shoot?.shots > 0 && (
                    <button onClick={makePdf} disabled={pdfBusy} className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                      {pdfBusy ? <Loader2 size={13} className="animate-spin" /> : <FileDown size={13} />} Shot list PDF
                    </button>
                  )}
                </div>
                {!readOnly && (
                  <div className="mt-3 space-y-2">
                    <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Add a line for the crew (optional) — call time, notes…"
                      className="w-full resize-y rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-indigo-100" />
                    <ConfirmAction label={data.attached ? 'Attach again' : 'Attach to production'} icon={StickyNote} tone={data.attached ? 'neutral' : 'primary'}
                      disabled={!data.production} disabledReason="Link a production first"
                      confirm={<>Add a note with this summary to <b>{prodName}</b>’s updates{data.attached ? '' : ', and the script + shot list under Links → Shooting'}? Everyone on the production sees it.</>}
                      confirmLabel="Attach"
                      doneLabel="Attached to the production"
                      onConfirm={async () => { await homeApi.attach(scriptId, note); setNote(''); await load(); }} />
                  </div>
                )}
              </Step>

              {/* 3 · Monday */}
              <Step n={3} title="Monday update" done={done('monday-post')}
                hint="Optional — posts the summary on the Monday item of this production (Studio video / design boards).">
                {data.monday?.item_id ? (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 rounded-xl bg-gray-50 px-3 py-2 text-sm">
                      <span className="min-w-0 flex-1 truncate"><span className="font-medium text-gray-800">{data.monday.item_name || `Item ${data.monday.item_id}`}</span>{data.monday.board_name && <span className="text-xs text-gray-500"> · {data.monday.board_name}</span>}</span>
                      {!readOnly && <button onClick={async () => { try { await homeApi.unlinkMonday(scriptId); await load(); } catch (e) { setError(e.message); } }} className="rounded-lg p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700" title="Unlink"><Unlink size={14} /></button>}
                    </div>
                    {!readOnly && (
                      <>
                        <textarea value={mondayText} onChange={(e) => setMondayText(e.target.value)} rows={6}
                          className="w-full resize-y rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs leading-relaxed outline-none focus:ring-2 focus:ring-indigo-100" />
                        <ConfirmAction label="Post on Monday" icon={Send} disabled={!mondayText.trim()}
                          confirm={<>Post this update on <b>{data.monday.item_name || `item ${data.monday.item_id}`}</b> on Monday {data.monday.as_you ? 'as you' : 'from CP’s account (connect your Monday in Settings to post as you)'}? The people on the item are notified.</>}
                          confirmLabel="Post update"
                          doneLabel="Posted on Monday"
                          onConfirm={async () => { await homeApi.postMonday(scriptId, mondayText); await load(); }} />
                      </>
                    )}
                  </div>
                ) : readOnly ? <p className="text-xs text-gray-500">No Monday item linked.</p> : (
                  <div className="flex gap-2">
                    <input value={mondayInput} onChange={(e) => setMondayInput(e.target.value)} placeholder="Paste the Monday item link…"
                      className="h-9 min-w-0 flex-1 rounded-xl border border-gray-200 bg-white px-3 text-sm outline-none focus:ring-2 focus:ring-indigo-100" />
                    <button onClick={linkMonday} disabled={!mondayInput.trim() || mondayBusy}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                      {mondayBusy ? <Loader2 size={14} className="animate-spin" /> : <Link2 size={14} />} Link
                    </button>
                  </div>
                )}
              </Step>

              {/* 4 · frames */}
              <Step n={4} title="Frames for the crew" done={false}
                hint={data.frames?.length ? 'CP can’t upload into Frame.io or Dropbox folders yet — download the frames and drop them into the production’s folder.' : 'No storyboard frames yet.'}>
                {data.folders?.length > 0 && (
                  <div className="mb-3 flex flex-wrap gap-2">
                    {data.folders.map(f => (
                      <a key={f.url} href={f.url} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50">
                        <FolderOpen size={13} /> <span className="truncate">{f.title}</span> <ExternalLink size={11} className="text-gray-400" />
                      </a>
                    ))}
                  </div>
                )}
                {data.frames?.length > 0 && (
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {data.frames.slice(0, 48).map((fr, i) => (
                      <a key={`${fr.url}-${i}`} href={fr.url} target="_blank" rel="noopener noreferrer" download className="group relative overflow-hidden rounded-lg bg-gray-100" title={`Download ${fr.code}`}>
                        <img src={fr.url} alt={fr.code} loading="lazy" className="aspect-video w-full object-cover" />
                        <span className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/60 to-transparent px-1.5 pb-1 pt-3 text-[10px] font-medium text-white">
                          {fr.code} <Download size={11} className="opacity-0 transition group-hover:opacity-100" />
                        </span>
                      </a>
                    ))}
                  </div>
                )}
                {data.shoot?.shots > 0 && (
                  <Link to={`/scripts/${scriptId}/set`} className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 hover:underline"><ListChecks size={13} /> Open the on-set shot list</Link>
                )}
              </Step>

              {/* 5 · status */}
              <Step n={5} title="In production" done={card.status === 'production'}
                hint={card.status === 'production' ? 'This script is in production.' : 'Marks the script “In production” for everyone.'}>
                {card.status === 'production' ? (
                  <span className="inline-flex items-center gap-1.5 text-sm font-medium text-indigo-600"><Clapperboard size={15} /> In production</span>
                ) : !readOnly && (
                  <ConfirmAction label="Move to In production" icon={CheckCircle2} disabled={!approved} disabledReason="Approve the script first"
                    confirm={<>Move “{card.title}” from Approved to <b>In production</b>?</>}
                    confirmLabel="Move it"
                    onConfirm={async () => afterChange(await homeApi.complete(scriptId))} />
                )}
              </Step>

              {data.log?.length > 0 && (
                <section className="px-1 pt-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-400">Activity</h3>
                  <ul className="mt-2 space-y-1.5">
                    {data.log.slice(0, 10).map((l, i) => (
                      <li key={`${l.at}-${i}`} className="flex gap-2 text-xs text-gray-600">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-gray-300" />
                        <span className="min-w-0 flex-1">{STEP_LABEL[l.step] || l.step}{l.detail ? <span className="text-gray-400"> — {l.detail}</span> : null}</span>
                        <span className="shrink-0 text-gray-400">{l.by ? `${l.by.split(' ')[0]} · ` : ''}{relTime(l.at)}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </div>
      )}
    </Sheet>
  );
}
