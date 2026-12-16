import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Loader2, Undo2, Trash2, Save, X, History, ArrowRight, Pencil } from 'lucide-react';
import { shortDate, relTime } from './parts';
import { LABEL, changesOf, newClashes, requestsFor, movesSummary, draftCount } from './plan';

const sign = (n) => (n > 0 ? `+${n}` : `${n}`);
const dayTone = (n) => (n > 0 ? '#ffb547' : n < 0 ? '#2fd38a' : 'var(--trk-muted)');
const Shell = ({ children, onClose, wide }) => (
  <div className="trk fixed inset-0 z-[60] flex items-center justify-center p-4" style={{ background: 'rgba(3,11,46,.6)' }} onMouseDown={onClose}>
    <div className={`w-full ${wide ? 'max-w-2xl' : 'max-w-lg'} max-h-[88vh] flex flex-col rounded-2xl shadow-2xl`} style={{ background: '#0b1546', border: '1px solid rgba(232,236,255,.14)' }}
      onMouseDown={e => e.stopPropagation()} role="dialog" aria-modal="true">{children}</div>
  </div>
);

/** Plan mode's bar: how many moves, the clashes they cause, Undo · Discard · Review & save. */
export function PlanBar({ productions, drafts, today, canUndo, onUndo, onDiscard, onReview }) {
  const n = draftCount(drafts);
  const fresh = useMemo(() => (n ? newClashes(productions, drafts, today) : []), [productions, drafts, today, n]);
  const [show, setShow] = useState(false);
  const red = fresh.some(c => c.level === 'red');
  return (
    <div className="mb-3 rounded-2xl px-4 py-3 flex flex-wrap items-center gap-3" style={{ background: 'rgba(8,8,248,.22)', border: '1px solid rgba(140,147,255,.45)' }}>
      <Pencil size={15} style={{ color: '#aab0ff' }} />
      <div className="text-sm">
        <b>Plan mode</b>
        <span className="trk-muted"> · {n ? `${n} move${n === 1 ? '' : 's'} not saved yet` : 'drag dates around — they stay drafts until you save'}</span>
      </div>
      {fresh.length > 0 && (
        <button type="button" onClick={() => setShow(v => !v)} className="trk-chip !text-[11.5px] flex items-center gap-1.5" style={{ color: red ? '#ff5c7a' : '#ffb547', borderColor: red ? '#ff5c7a66' : '#ffb54766' }}>
          <AlertTriangle size={12} /> {fresh.length} new clash{fresh.length === 1 ? '' : 'es'}
        </button>
      )}
      <div className="ml-auto flex items-center gap-2">
        <button type="button" className="trk-btn !py-1.5" disabled={!canUndo} onClick={onUndo} title="Undo (⌘Z)"><Undo2 size={14} /> Undo</button>
        <button type="button" className="trk-btn !py-1.5" disabled={!n} onClick={onDiscard}><Trash2 size={14} /> Discard</button>
        <button type="button" className="trk-btn primary !py-1.5" disabled={!n} onClick={onReview}><Save size={14} /> Review &amp; save{n ? ` (${n})` : ''}</button>
      </div>
      {show && fresh.length > 0 && (
        <ul className="w-full mt-1 space-y-1 text-[12px]">
          {fresh.map(c => <li key={c.key} className="flex gap-2"><AlertTriangle size={12} className="mt-0.5 flex-none" style={{ color: c.level === 'red' ? '#ff5c7a' : '#ffb547' }} /> {c.text}</li>)}
        </ul>
      )}
    </div>
  );
}

/** Unsaved drafts outside Plan mode — so a plan isn't forgotten. */
export function DraftsBanner({ drafts, onContinue }) {
  const n = draftCount(drafts);
  if (!n) return null;
  return (
    <div className="mb-3 rounded-2xl px-4 py-2.5 flex items-center gap-3 text-sm" style={{ background: 'rgba(140,147,255,.12)', border: '1px solid rgba(140,147,255,.35)' }}>
      <Pencil size={14} style={{ color: '#aab0ff' }} />
      <span>{n} planned date move{n === 1 ? '' : 's'} not saved — only you can see {n === 1 ? 'it' : 'them'}.</span>
      <button type="button" className="trk-link font-semibold ml-auto" onClick={onContinue}>Continue planning</button>
    </div>
  );
}

/**
 * Review & save: every move, the clashes they cause, why (goes with the moves into the Changes log — and to finance as the
 * reason when a move postpones a production they track). Saves production by production; what fails stays a draft.
 */
export function ReviewModal({ productions, drafts, today, onClose, onSave }) {
  const changes = useMemo(() => changesOf(productions, drafts), [productions, drafts]);
  const fresh = useMemo(() => newClashes(productions, drafts, today), [productions, drafts, today]);
  const problems = useMemo(() => {
    const out = [];
    for (const p of productions) {
      if (!drafts[p.id]) continue;
      try { requestsFor(p, drafts[p.id]); } catch (e) { out.push(e.message); }
    }
    return [...out, ...fresh.filter(c => c.block).map(c => c.text)];
  }, [productions, drafts, fresh]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const groups = useMemo(() => {
    const m = new Map();
    for (const c of changes) { if (!m.has(c.p.id)) m.set(c.p.id, { p: c.p, list: [] }); m.get(c.p.id).list.push(c); }
    return [...m.values()];
  }, [changes]);

  useEffect(() => {
    const key = (e) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [busy, onClose]);

  const save = async () => {
    setBusy(true);
    try { setResult(await onSave(note.trim())); } finally { setBusy(false); }
  };

  if (result) {
    const failed = result.filter(r => r.error);
    return (
      <Shell onClose={onClose}>
        <div className="p-6">
          <div className="flex items-center gap-2 text-lg font-bold">
            {failed.length ? <AlertTriangle size={18} style={{ color: '#ffb547' }} /> : <Check size={18} style={{ color: '#2fd38a' }} />}
            {failed.length ? `${result.length - failed.length} of ${result.length} saved` : 'Saved'}
          </div>
          <p className="mt-1 text-sm trk-muted">{failed.length ? 'What didn’t save is still a draft in Plan mode.' : 'Everyone now sees the new dates. The moves are in Changes.'}</p>
          {failed.length > 0 && <ul className="mt-3 space-y-1.5 text-[12.5px]">{failed.map(r => <li key={r.p.id}><b>{r.p.name}</b> — {r.error}</li>)}</ul>}
          <div className="mt-5 flex justify-end"><button type="button" className="trk-btn primary" onClick={onClose}>Done</button></div>
        </div>
      </Shell>
    );
  }

  return (
    <Shell onClose={busy ? undefined : onClose} wide>
      <div className="px-6 pt-5 pb-3 flex items-start gap-3">
        <div className="flex-1">
          <div className="trk-label">Review &amp; save</div>
          <div className="text-lg font-bold">{changes.length} date move{changes.length === 1 ? '' : 's'} on {groups.length} production{groups.length === 1 ? '' : 's'}</div>
        </div>
        <button type="button" className="trk-btn !p-1.5" aria-label="Close" disabled={busy} onClick={onClose}><X size={14} /></button>
      </div>
      <div className="px-6 overflow-y-auto trk-scroll flex-1">
        <div className="space-y-3">
          {groups.map(({ p, list }) => (
            <div key={p.id} className="rounded-xl px-4 py-3" style={{ background: 'rgba(255,255,255,.04)', border: '1px solid var(--trk-line)' }}>
              <div className="text-sm font-semibold">{p.name} <span className="text-[11px] trk-muted font-normal">{p.id}{p.dates?.from_lines && (list.some(c => c.key === 'start' || c.key === 'end')) ? ' · budget lines move with it' : ''}</span></div>
              <ul className="mt-1.5 space-y-1">
                {list.map(c => (
                  <li key={c.key} className="text-[12.5px] flex items-center gap-2">
                    <span className="w-[92px] trk-muted">{LABEL[c.key]}</span>
                    <span>{c.from ? shortDate(c.from) : 'none'}</span>
                    <ArrowRight size={12} className="trk-dim" />
                    <b>{c.to ? shortDate(c.to) : 'none'}</b>
                    {c.days != null && <span className="text-[11px] font-semibold" style={{ color: dayTone(c.days) }}>{sign(c.days)}d</span>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        {fresh.length > 0 && (
          <div className="mt-4">
            <div className="trk-label mb-1.5">Clashes these moves create</div>
            <ul className="space-y-1 text-[12.5px]">
              {fresh.map(c => <li key={c.key} className="flex gap-2"><AlertTriangle size={12} className="mt-0.5 flex-none" style={{ color: c.level === 'red' ? '#ff5c7a' : '#ffb547' }} /> {c.text}</li>)}
            </ul>
            <p className="mt-1 text-[11px] trk-muted">You can still save — they’re warnings{problems.length ? ', except the ones below' : ''}.</p>
          </div>
        )}
        {problems.length > 0 && (
          <div className="mt-4 rounded-xl px-4 py-3 text-[12.5px]" style={{ background: 'rgba(255,92,122,.12)', border: '1px solid rgba(255,92,122,.4)' }}>
            <div className="font-semibold mb-1">Fix before saving</div>
            <ul className="space-y-1">{problems.map(t => <li key={t}>{t}</li>)}</ul>
          </div>
        )}
        <div className="mt-4 mb-1">
          <label htmlFor="plan-why" className="trk-label">Why are these moving?</label>
          <textarea id="plan-why" className="trk-input mt-1.5 w-full" rows={2} maxLength={1000} value={note} onChange={e => setNote(e.target.value)}
            placeholder="e.g. Ayal: Gravité Lineup goes first, FC Mystery moves to February" />
          <p className="mt-1 text-[11px] trk-muted">Saved with the moves in Changes. When a move postpones a production finance follows, it’s also the reason they get.</p>
        </div>
      </div>
      <div className="px-6 py-4 flex items-center gap-2" style={{ borderTop: '1px solid var(--trk-line)' }}>
        <span className="text-[11.5px] trk-muted">Everyone sees the new dates once saved.</span>
        <button type="button" className="trk-btn ml-auto" disabled={busy} onClick={onClose}>Keep planning</button>
        <button type="button" className="trk-btn primary" disabled={busy || problems.length > 0 || !changes.length} onClick={save}>
          {busy ? <><Loader2 size={14} className="animate-spin" /> Saving…</> : <><Save size={14} /> Save {changes.length} move{changes.length === 1 ? '' : 's'}</>}
        </button>
      </div>
    </Shell>
  );
}

const SOURCE = { plan: 'Plan mode', edit: 'Edited', shift: 'Shift dates' };
const PERIODS = [['year', 'This year'], ['90', 'Last 90 days'], ['all', 'All']];

/** Changes: every date move, who, when, from → to and why — and how often / how far dates moved. */
export function ChangesPanel({ load, today, onClose, onOpen }) {
  const [period, setPeriod] = useState('year');
  const [moves, setMoves] = useState(null);
  const [error, setError] = useState(null);
  const since = period === 'year' ? `${today.slice(0, 4)}-01-01` : period === '90' ? new Date(Date.parse(`${today}T00:00:00Z`) - 90 * 86400000).toISOString().slice(0, 10) : null;
  useEffect(() => {
    let live = true;
    setMoves(null); setError(null);
    load(since).then(r => { if (live) setMoves(r?.moves || []); }).catch(e => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [since]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const key = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);

  const sum = useMemo(() => movesSummary(moves || []), [moves]);
  // One group per save (batch) — or per person per production per minute for moves made elsewhere
  const groups = useMemo(() => {
    const out = [];
    const idx = new Map();
    for (const m of moves || []) {
      const k = m.batch || `${m.user_name}|${m.production_id}|${String(m.created_at).slice(0, 16)}`;
      if (!idx.has(k)) { idx.set(k, out.length); out.push({ k, at: m.created_at, who: m.user_name, source: m.source, note: m.note, list: [] }); }
      out[idx.get(k)].list.push(m);
    }
    // Inside one save: production by production, start → end → delivery → on air → deadline
    const ORDER = ['start', 'end', 'delivery', 'air', 'deadline'];
    for (const g of out) g.list.sort((a, b) => String(a.production_name).localeCompare(String(b.production_name)) || ORDER.indexOf(a.field) - ORDER.indexOf(b.field));
    return out;
  }, [moves]);

  return (
    <div className="trk fixed inset-0 z-[60] flex justify-end" style={{ background: 'rgba(3,11,46,.55)' }} onMouseDown={onClose}>
      <div className="w-full max-w-xl h-full flex flex-col shadow-2xl" style={{ background: '#0b1546', borderLeft: '1px solid rgba(232,236,255,.14)' }} onMouseDown={e => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="px-6 pt-5 pb-4 flex items-start gap-3" style={{ borderBottom: '1px solid var(--trk-line)' }}>
          <History size={18} className="mt-1" style={{ color: '#aab0ff' }} />
          <div className="flex-1">
            <div className="text-lg font-bold">Date changes</div>
            <div className="text-[12px] trk-muted">Every move of a start, end, delivery, on-air date or our deadline — who, when, by how much and why.</div>
          </div>
          <button type="button" className="trk-btn !p-1.5" aria-label="Close" onClick={onClose}><X size={14} /></button>
        </div>
        <div className="px-6 pt-4">
          <div className="trk-seg">{PERIODS.map(([k, l]) => <button key={k} type="button" className={period === k ? 'on' : ''} onClick={() => setPeriod(k)}>{l}</button>)}</div>
          {moves && moves.length > 0 && (
            <div className="mt-4 grid grid-cols-3 gap-2">
              <Stat label="Date moves" value={sum.total} sub={`${sum.productions} production${sum.productions === 1 ? '' : 's'}`} />
              <Stat label="Moved later" value={sum.later} sub={sum.later ? `${sum.avgLater} days on average` : '—'} tone="#ffb547" />
              <Stat label="Moved earlier" value={sum.earlier} sub={sum.earlier ? `${sum.avgEarlier} days on average` : '—'} tone="#2fd38a" />
            </div>
          )}
        </div>
        <div className="flex-1 overflow-y-auto trk-scroll px-6 py-4">
          {error && <div className="text-sm" style={{ color: '#ff5c7a' }}>{error}</div>}
          {!moves && !error && <div className="flex items-center gap-2 text-sm trk-muted"><Loader2 size={14} className="animate-spin" /> Loading…</div>}
          {moves && !moves.length && <div className="text-sm trk-muted">No date moves in this period yet. From now on every move is kept here.</div>}
          <div className="space-y-3">
            {groups.map(g => (
              <div key={g.k} className="rounded-xl px-4 py-3" style={{ background: 'rgba(255,255,255,.04)', border: '1px solid var(--trk-line)' }}>
                <div className="flex items-center gap-2 text-[11.5px] trk-muted">
                  <b className="text-white">{g.who || 'Someone'}</b> · {relTime(g.at)} · <span className="trk-chip !text-[10.5px] !py-0">{SOURCE[g.source] || g.source}</span>
                </div>
                {g.note && <div className="mt-1.5 text-[13px] italic">“{g.note}”</div>}
                <ul className="mt-2 space-y-1">
                  {g.list.map(m => (
                    <li key={m.id} className="text-[12.5px] flex flex-wrap items-center gap-x-2">
                      <button type="button" className="trk-link font-semibold" onClick={() => onOpen(m.production_id)}>{m.production_name || m.production_id}</button>
                      <span className="trk-muted">{LABEL[m.field] || m.field}</span>
                      <span>{m.from ? shortDate(m.from) : 'none'}</span><ArrowRight size={11} className="trk-dim" /><b>{m.to ? shortDate(m.to) : 'none'}</b>
                      {m.days != null && m.days !== 0 && <span className="text-[11px] font-semibold" style={{ color: dayTone(m.days) }}>{sign(m.days)}d</span>}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, sub, tone }) {
  return (
    <div className="rounded-xl px-3 py-2.5" style={{ background: 'rgba(255,255,255,.05)', border: '1px solid var(--trk-line)' }}>
      <div className="text-[10.5px] font-bold uppercase tracking-wider trk-muted">{label}</div>
      <div className="text-2xl font-bold" style={tone ? { color: tone } : undefined}>{value}</div>
      <div className="text-[11px] trk-muted">{sub}</div>
    </div>
  );
}
