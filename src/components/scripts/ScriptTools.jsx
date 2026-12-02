import { useEffect, useState } from 'react';
import { Loader2, X, Check, Timer, ShieldCheck, AlertTriangle, GitCompare, Sparkles } from 'lucide-react';
import { scriptsCall } from '../../lib/scriptEngines';
import { toast } from '../../lib/toast';

// The script editor's AI tools (Tomer, 2 Dec 2026: "do all"): fit to length, check the script, compare versions, and
// the AI menu on a selection. Each change is shown before/after and applied only on a click.

const esc = (t) => String(t ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
/** Plain text → the editor's rich-text HTML (one paragraph per line). */
export const toHtml = (t) => String(t || '').split('\n').map(l => esc(l)).join('<br>');
const plain = (h) => String(h || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();

/** Word diff (LCS) → [{ t: 'same'|'add'|'del', w }]. */
export function wordDiff(a, b) {
  const A = String(a || '').split(/(\s+)/).filter(Boolean); const B = String(b || '').split(/(\s+)/).filter(Boolean);
  if (A.length * B.length > 250000) return [{ t: 'del', w: a }, { t: 'add', w: b }];
  const dp = Array.from({ length: A.length + 1 }, () => new Uint16Array(B.length + 1));
  for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = []; let i = 0; let j = 0;
  while (i < A.length && j < B.length) {
    if (A[i] === B[j]) { out.push({ t: 'same', w: A[i] }); i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ t: 'del', w: A[i++] }); else out.push({ t: 'add', w: B[j++] });
  }
  while (i < A.length) out.push({ t: 'del', w: A[i++] });
  while (j < B.length) out.push({ t: 'add', w: B[j++] });
  return out;
}
export function Diff({ a, b }) {
  return <span className="whitespace-pre-wrap">{wordDiff(a, b).map((p, k) => (p.t === 'same' ? <span key={k}>{p.w}</span> : p.t === 'add' ? <ins key={k} className="bg-emerald-100 text-emerald-900 no-underline rounded px-0.5">{p.w}</ins> : <del key={k} className="bg-rose-100 text-rose-800 rounded px-0.5">{p.w}</del>))}</span>;
}

function Shell({ icon: Icon, title, sub, onClose, children, footer, wide }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className={`bg-white rounded-2xl shadow-2xl w-full ${wide ? 'max-w-4xl' : 'max-w-2xl'} max-h-[88vh] flex flex-col`} onClick={e => e.stopPropagation()} onKeyDown={e => { if (e.key === 'Escape') onClose(); }}>
        <div className="px-6 pt-5 pb-3 flex items-start gap-3 border-b border-gray-100">
          <span className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center flex-none"><Icon size={18} /></span>
          <div className="flex-1"><h3 className="text-base font-semibold text-gray-900">{title}</h3>{sub && <p className="text-xs text-gray-500 mt-0.5">{sub}</p>}</div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100" aria-label="Close"><X size={16} /></button>
        </div>
        <div className="flex-1 overflow-auto px-6 py-4">{children}</div>
        {footer && <div className="px-6 py-3 border-t border-gray-100 flex justify-end gap-2">{footer}</div>}
      </div>
    </div>
  );
}

/** Fit to length: Claude tightens the VO to the target; accept scene by scene or all. onApply([{ scene_id, html }]) */
export function FitLengthModal({ scriptId, target, current, onApply, onClose }) {
  const [goal, setGoal] = useState(target || 30);
  const [state, setState] = useState({ loading: false, res: null });
  const [keep, setKeep] = useState({});
  const run = async () => {
    setState({ loading: true, res: null });
    try { const res = await scriptsCall(`/${scriptId}/ai/fit`, { method: 'POST', body: { target: goal } }); setState({ loading: false, res }); setKeep(Object.fromEntries(res.scenes.map(s => [s.scene_id, true]))); }
    catch (e) { toast.error(e.message); setState({ loading: false, res: null }); }
  };
  const res = state.res;
  const chosen = res ? res.scenes.filter(s => keep[s.scene_id]) : [];
  const after = res ? res.total_before - chosen.reduce((n, s) => n + s.before_s - s.after_s, 0) : null;
  return (
    <Shell icon={Timer} title="Fit to length" sub={`The VO now runs about ${current}s. Claude tightens it to your target — every scene, the product, the offer and the call to action stay.`} onClose={onClose}
      footer={res ? <><button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-gray-200 text-sm text-gray-600">Cancel</button><button type="button" disabled={!chosen.length} onClick={() => { onApply(chosen.map(s => ({ scene_id: s.scene_id, html: toHtml(s.after) }))); onClose(); }} className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-semibold disabled:opacity-40">Apply {chosen.length} change{chosen.length === 1 ? '' : 's'} · ~{after}s</button></> : null}>
      <div className="flex items-center gap-2 mb-4">
        <span className="text-sm text-gray-600">Target</span>
        {[15, 30, 45, 60, 90].map(n => <button key={n} type="button" onClick={() => setGoal(n)} className={`px-3 py-1.5 rounded-full border text-xs font-medium ${goal === n ? 'bg-gray-900 text-white border-gray-900' : 'border-gray-200 text-gray-600'}`}>{n}s</button>)}
        <input type="number" min="5" max="300" value={goal} onChange={e => setGoal(Number(e.target.value) || 30)} className="w-20 rounded-xl border border-gray-200 px-2 py-1.5 text-sm" aria-label="Target seconds" />
        <button type="button" onClick={run} disabled={state.loading} className="ml-auto px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-semibold disabled:opacity-50 flex items-center gap-1.5">{state.loading ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} {res ? 'Again' : 'Tighten'}</button>
      </div>
      {state.loading && <p className="text-sm text-gray-500">Tightening the VO… (about 20 seconds)</p>}
      {res && !res.scenes.length && <p className="text-sm text-gray-500">Nothing to change — it already fits.</p>}
      {res && res.scenes.map(s => (
        <label key={s.scene_id} className="flex gap-3 py-3 border-t border-gray-100 cursor-pointer">
          <input type="checkbox" checked={!!keep[s.scene_id]} onChange={e => setKeep(k => ({ ...k, [s.scene_id]: e.target.checked }))} className="mt-1 accent-indigo-600" />
          <div className="text-sm text-gray-800"><div className="text-xs text-gray-400 mb-1">Scene {s.n} · {s.before_s}s → {s.after_s}s</div><Diff a={s.before} b={s.after} /></div>
        </label>
      ))}
      {res && <p className="text-[11px] text-gray-400 mt-2">Changed scenes take plain text (bold or colour in those lines is reset). Save a version first if you want to come back.</p>}
    </Shell>
  );
}

const KIND = { spelling: ['Spelling', 'bg-sky-50 text-sky-700'], brand: ['Brand name', 'bg-indigo-50 text-indigo-700'], claim: ['Risky claim', 'bg-rose-50 text-rose-700'], clarity: ['Unclear', 'bg-amber-50 text-amber-700'] };
/** Check the script: spelling, brand names, risky claims, unclear direction. onFix(issue) → true when applied. */
export function CheckScriptModal({ scriptId, onFix, onClose }) {
  const [state, setState] = useState({ loading: true, issues: [] });
  const [done, setDone] = useState({});
  useEffect(() => {
    let gone = false;
    scriptsCall(`/${scriptId}/ai/check`, { method: 'POST' }).then(r => !gone && setState({ loading: false, issues: r.issues })).catch(e => { if (!gone) { toast.error(e.message); setState({ loading: false, issues: [] }); } });
    return () => { gone = true; };
  }, [scriptId]);
  const open = state.issues.filter((_, i) => !done[i]);
  return (
    <Shell icon={ShieldCheck} title="Check the script" sub="Spelling, brand names, risky claims and unclear direction — before it goes to the client." onClose={onClose}>
      {state.loading && <div className="flex items-center gap-2 text-sm text-gray-500"><Loader2 size={14} className="animate-spin" /> Reading the script…</div>}
      {!state.loading && !open.length && <div className="flex items-center gap-2 text-sm text-emerald-700"><Check size={16} /> {state.issues.length ? 'All handled.' : 'Looks clean — nothing to flag.'}</div>}
      {state.issues.map((it, i) => (done[i] ? null : (
        <div key={i} className="py-3 border-t border-gray-100 first:border-t-0 flex gap-3">
          <span className={`h-fit rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${(KIND[it.kind] || KIND.clarity)[1]}`}>{(KIND[it.kind] || KIND.clarity)[0]}</span>
          <div className="flex-1 text-sm">
            <div className="text-xs text-gray-400 mb-0.5">Scene {it.n} · {it.field === 'what_we_hear' ? 'what we hear' : it.field === 'what_we_see' ? 'what we see' : 'location'}</div>
            <div className="text-gray-800">{it.fix ? <Diff a={it.quote} b={it.fix} /> : <span className="bg-amber-50 rounded px-0.5">{it.quote}</span>}</div>
            <div className="text-xs text-gray-500 mt-1">{it.message}</div>
          </div>
          <div className="flex flex-col gap-1">
            {it.fix && <button type="button" onClick={() => { if (onFix(it)) setDone(d => ({ ...d, [i]: true })); else toast.info('That text has formatting in the middle — fix it in the cell'); }} className="px-3 py-1 rounded-lg bg-indigo-600 text-white text-xs font-semibold">Fix</button>}
            <button type="button" onClick={() => setDone(d => ({ ...d, [i]: true }))} className="px-3 py-1 rounded-lg border border-gray-200 text-xs text-gray-600">Ignore</button>
          </div>
        </div>
      )))}
    </Shell>
  );
}

/** A saved version next to the current script, word by word. */
export function VersionCompare({ scriptId, version, scenes, onRestore, onClose }) {
  const [v, setV] = useState(null);
  useEffect(() => { scriptsCall(`/${scriptId}/versions/${version.id}`).then(setV).catch(e => { toast.error(e.message); onClose(); }); }, [scriptId, version.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const old = v?.scenes || [];
  const ids = [...new Set([...old.map(s => s.id), ...scenes.map(s => s.id)])];
  const rows = ids.map(id => ({ id, a: old.find(s => s.id === id), b: scenes.find(s => s.id === id) }));
  const changed = rows.filter(r => !r.a || !r.b || ['location', 'what_we_see', 'what_we_hear'].some(f => plain(r.a[f]) !== plain(r.b[f])));
  return (
    <Shell icon={GitCompare} wide title={`v${version.version_number}${version.change_summary ? ` · ${version.change_summary}` : ''} → now`} sub={`${changed.length} of ${rows.length} scenes differ · green = added since, red = removed since`} onClose={onClose}
      footer={<><button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-gray-200 text-sm text-gray-600">Close</button><button type="button" onClick={() => onRestore(version.id)} className="px-4 py-2 rounded-xl bg-gray-900 text-white text-sm font-semibold">Restore v{version.version_number}</button></>}>
      {!v ? <div className="flex items-center gap-2 text-sm text-gray-500"><Loader2 size={14} className="animate-spin" /> Loading…</div> : !changed.length ? <p className="text-sm text-gray-500">No differences in the words.</p> : changed.map((r) => (
        <div key={r.id} className="py-3 border-t border-gray-100 first:border-t-0 text-sm">
          <div className="text-xs text-gray-400 mb-1">{!r.a ? 'New scene' : !r.b ? 'Removed scene' : `Scene ${scenes.findIndex(s => s.id === r.id) + 1}`}{plain((r.b || r.a)?.location) ? ` · ${plain((r.b || r.a).location)}` : ''}</div>
          <div className="grid md:grid-cols-2 gap-3">
            <div><div className="text-[11px] uppercase tracking-wide text-gray-400">What we see</div><Diff a={plain(r.a?.what_we_see)} b={plain(r.b?.what_we_see)} /></div>
            <div><div className="text-[11px] uppercase tracking-wide text-gray-400">What we hear</div><Diff a={plain(r.a?.what_we_hear)} b={plain(r.b?.what_we_hear)} /></div>
          </div>
        </div>
      ))}
    </Shell>
  );
}

/** The result of an AI action on a selection: pick an option to replace the selected words. */
export function SelectionAIPopover({ state, onPick, onClose }) {
  if (!state) return null;
  const top = Math.min(state.top, window.innerHeight - 260);
  const left = Math.min(state.left, window.innerWidth - 380);
  return (
    <div className="fixed z-[95] w-[360px] bg-white rounded-2xl shadow-2xl border border-gray-200/70 p-3" style={{ top, left }} onMouseDown={e => e.preventDefault()}>
      <div className="flex items-center gap-2 mb-2"><Sparkles size={13} className="text-indigo-600" /><span className="text-xs font-semibold text-gray-700">{state.label}</span><button type="button" onClick={onClose} className="ml-auto p-1 rounded hover:bg-gray-100" aria-label="Close"><X size={13} /></button></div>
      {state.loading ? <div className="flex items-center gap-2 text-xs text-gray-500 py-2"><Loader2 size={13} className="animate-spin" /> Writing…</div>
        : state.options.length ? state.options.map((o, i) => <button key={i} type="button" onClick={() => onPick(o)} className="w-full text-left text-sm text-gray-800 rounded-xl border border-gray-100 hover:border-indigo-200 hover:bg-indigo-50/50 px-3 py-2 mb-1.5 whitespace-pre-wrap">{o}</button>)
          : <div className="flex items-center gap-2 text-xs text-gray-500"><AlertTriangle size={13} /> No suggestion this time.</div>}
      {!state.loading && state.options.length > 0 && <p className="text-[11px] text-gray-400">Click one to replace the selected words.</p>}
    </div>
  );
}
