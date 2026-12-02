// New script (rebuilt 2 Dec 2026 — Tomer: "do all"). One box instead of name → method → content: describe it, paste
// it, or drop a file. A file, a Google Docs / Slides link or pasted script text is imported; a short brief or a
// Monday ticket link is written by Claude as 2–3 options; "New version of a script" starts from a winner. Every way
// ends in an editable preview (name, production, scenes), then POST /api/scripts — Shoot Mode starts on the server.
import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { X, ArrowLeft, CheckCircle2, ArrowRight, Clapperboard } from 'lucide-react';
import StartBox from './create/StartBox';
import BriefChoices from './create/BriefChoices';
import OptionsPicker from './create/OptionsPicker';
import VersionPicker from './create/VersionPicker';
import ScenePreview, { CreateBar } from './create/ScenePreview';
import Working from './create/Working';
import { runJob, fileToBase64, readMondayBrief, listProductions, createScript, attachSource } from './create/api';
import { detectInput, titleFromFileName, titleFromText, guessProduct, guessLength, guessProduction, toDraft, fromDraft, totalSeconds, LENGTHS } from './create/logic';

const HEAD = {
  start: ['New script', 'Describe it, paste it, or drop a file'],
  brief: ['Write from a brief', 'A few choices, then Claude writes 3 options'],
  options: ['Pick an option', 'You can change every scene next'],
  version: ['New version of a script', 'Start from one that worked'],
  preview: ['Check the scenes', 'Edit anything, then create the script'],
};
const WIDE = new Set(['options', 'preview']);
const nearestLength = (n) => (n ? LENGTHS.reduce((b, l) => (Math.abs(l - n) < Math.abs(b - n) ? l : b), LENGTHS[0]) : null);

export default function NewScriptModal({ defaultProductionId, defaultBrandId, onCreated, onClose }) {
  const [stage, setStage] = useState('start');
  const [history, setHistory] = useState([]);
  const [error, setError] = useState('');
  const [working, setWorking] = useState(null);           // { title, stage, columns, cards }
  const jobRef = useRef(null);

  // start box
  const [text, setText] = useState('');
  const [file, setFile] = useState(null);
  const [mode, setMode] = useState(null);
  // brief
  const [brief, setBrief] = useState('');
  const [ticket, setTicket] = useState(null);
  const [choices, setChoices] = useState({ product: '', length: 30, angle: '', cta: '' });
  const [options, setOptions] = useState([]);
  // new version
  const [picked, setPicked] = useState(null);
  const [direction, setDirection] = useState('');
  // preview
  const [productions, setProductions] = useState([]);
  const [title, setTitle] = useState('');
  const [titleHint, setTitleHint] = useState('');
  const [productionId, setProductionId] = useState(defaultProductionId || '');
  const [productionHint, setProductionHint] = useState('');
  const [prodTouched, setProdTouched] = useState(!!defaultProductionId);
  const [draft, setDraft] = useState([]);
  const [sourceFile, setSourceFile] = useState(null);
  const [notes, setNotes] = useState([]);
  const [lengthTarget, setLengthTarget] = useState(null);
  const [creating, setCreating] = useState(false);
  // how Shoot Mode draws the storyboard after Create (remembered): 'sketch' (drawn) · 'photo' · 'none' (not now)
  const [frames, setFrames] = useState(() => { try { const v = localStorage.getItem('cp_new_script_frames'); return ['sketch', 'photo', 'none'].includes(v) ? v : 'sketch'; } catch { return 'sketch'; } });
  const [created, setCreated] = useState(null);
  const creatingRef = useRef(false);
  creatingRef.current = creating;

  useEffect(() => {
    listProductions().then((r) => setProductions(Array.isArray(r) ? r : [])).catch(() => {});
    const onKey = (e) => { if (e.key === 'Escape' && !creatingRef.current) close(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); if (jobRef.current) jobRef.current.aborted = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function close() { if (jobRef.current) jobRef.current.aborted = true; onClose(); }
  function go(next) { setHistory((h) => [...h, stage]); setStage(next); setError(''); }
  function back() {
    if (jobRef.current) jobRef.current.aborted = true;
    setWorking(null);
    setError('');
    setStage(history[history.length - 1] || 'start');
    setHistory(history.slice(0, -1));
  }

  /** Run a background job with the skeleton showing; errors come back to the stage that started it. */
  async function withJob(view, fn) {
    const signal = { aborted: false };
    jobRef.current = signal;
    setError('');
    setWorking(view);
    try {
      const out = await fn(signal, (s) => setWorking((w) => (w ? { ...w, stage: s } : w)));
      return signal.aborted ? null : out;
    } catch (err) {
      if (!signal.aborted && !err.cancelled) setError(err.message === 'SYSTEM_UPDATING' ? 'CP is updating — try again in a minute.' : err.message || 'Something went wrong — try again');
      return null;
    } finally {
      if (jobRef.current === signal) { jobRef.current = null; setWorking(null); }
    }
  }

  function guessProd(name, product, { fallbackId } = {}) {
    if (prodTouched) return;
    const g = guessProduction(name, productions, { product });
    if (g) { setProductionId(g.id); setProductionHint(`Guessed from the name: ${g.name} — change it if it’s wrong`); }
    else if (fallbackId) { setProductionId(fallbackId); setProductionHint('Same production as the original script'); }
    else { setProductionId(''); setProductionHint(''); }
  }

  function openPreview({ scenes, title: t, hint, source = null, notes: n = [], product = '', length = null, fallbackProductionId }) {
    setDraft(toDraft(scenes));
    setTitle(t || '');
    setTitleHint(t ? hint || '' : '');
    setSourceFile(source);
    setNotes(n);
    setLengthTarget(length);
    guessProd(t || '', product, { fallbackId: fallbackProductionId });
    go('preview');
  }

  // ── Start box ──
  async function onContinue(action) {
    const det = detectInput({ text, file });
    if (action === 'import') {
      const result = await withJob({ title: file ? `Reading ${file.name}` : det.kind === 'script' ? 'Splitting your script into scenes' : `Opening the ${det.label}`, cards: 3 }, async (signal, onStage) => {
        let body;
        if (file) {
          if (file.size > 50 * 1024 * 1024) throw new Error('That file is over 50 MB.');
          body = { fileBase64: await fileToBase64(file), fileName: file.name, mimeType: file.type };
        } else if (det.url) body = { url: det.url };
        else body = { text };
        return runJob('/analyze', body, { onStage, signal });
      });
      if (!result) return;
      const t = result.title || (file ? titleFromFileName(file.name) : titleFromText(text));
      const hint = result.title ? 'From the document — edit it if you like' : file ? 'From the file name — edit it if you like' : t ? 'From the first line — edit it if you like' : '';
      openPreview({ scenes: result.scenes, title: t, hint, source: result.source_file, notes: result.notes, product: guessProduct(t) });
      return;
    }
    if (action === 'brief') {
      if (det.kind === 'monday') {
        const t = await withJob({ title: 'Reading the Monday ticket', cards: 2 }, () => readMondayBrief(det.url));
        if (!t) return;
        setTicket(t);
        setBrief(t.brief);
        setChoices((c) => ({ ...c, product: t.product || guessProduct(t.brief), length: guessLength(t.brief) || c.length }));
      } else {
        setTicket(null);
        setBrief(text.trim());
        setChoices((c) => ({ ...c, product: guessProduct(text), length: guessLength(text) || 30 }));
      }
      go('brief');
    }
  }

  async function writeOptions() {
    const result = await withJob({ title: 'Claude is writing 3 options', columns: true, cards: 3 }, (signal, onStage) =>
      runJob('/options', { brief, ...choices, brand_id: defaultBrandId || undefined, source: ticket ? `Monday ticket “${ticket.name}”` : '' }, { onStage, signal }));
    if (!result) return;
    setOptions(result.options || []);
    if (stage !== 'options') go('options');
  }

  function pickOption(o) {
    openPreview({ scenes: o.scenes, title: o.title, hint: 'Suggested by Claude — edit it if you like', product: choices.product || guessProduct(`${o.title} ${brief}`), length: o.length_seconds || choices.length });
  }

  async function writeVersion() {
    const result = await withJob({ title: `Writing a new version of “${picked?.title || 'the script'}”`, cards: 3 }, (signal, onStage) =>
      runJob('/version', { script_id: picked.id, direction }, { onStage, signal }));
    if (!result) return;
    openPreview({ scenes: result.scenes, title: result.title, hint: result.changes, product: guessProduct(`${direction} ${result.title}`), length: result.length_seconds, fallbackProductionId: picked.production_id });
  }

  async function createBlank() {
    setCreating(true);
    try {
      const s = await createScript({ title: 'Untitled script', production_id: defaultProductionId || null, brand_id: defaultBrandId || undefined, scenes: [] });
      if (s?.id) onCreated(s);
    } catch (err) { setError(err.message || 'Could not create the script'); }
    setCreating(false);
  }

  async function create() {
    try { localStorage.setItem('cp_new_script_frames', frames); } catch { /* private window */ }
    const scenes = fromDraft(draft);
    if (!scenes.length) { setError('Add at least one scene'); return; }
    setCreating(true);
    setError('');
    try {
      const prod = productions.find((p) => p.id === productionId);
      const s = await createScript({ title: title.trim() || 'Untitled script', production_id: productionId || null, brand_id: defaultBrandId || prod?.brand_id || undefined, scenes, shoot_style: frames });
      if (!s?.id) throw new Error('Could not create the script');
      const target = nearestLength(lengthTarget || totalSeconds(draft));
      if (target === 30 || target === 60) { try { localStorage.setItem(`script_target_${s.id}`, String(target)); } catch { /* private mode */ } }
      if (sourceFile?.url) attachSource(s.id, sourceFile).catch(() => {});
      setCreated(s);
      setTimeout(() => onCreated(s), 2200);
    } catch (err) {
      setError(err.message || 'Could not create the script');
      setCreating(false);
    }
  }

  const [head, sub] = HEAD[stage] || HEAD.start;
  const wide = WIDE.has(stage) && !created;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !creating && !working) close(); }}>
      <div role="dialog" aria-modal="true" aria-label={head}
        className={clsx('modal-panel w-full bg-gray-50 shadow-2xl rounded-t-3xl sm:rounded-3xl max-h-[94vh] flex flex-col overflow-hidden transition-[max-width] duration-300', wide ? 'sm:max-w-4xl' : 'sm:max-w-xl')}>
        {!created && (
          <div className="flex items-center gap-3 border-b border-gray-200 bg-white px-4 sm:px-6 py-3.5">
            {stage !== 'start' && (
              <button type="button" onClick={back} disabled={creating} aria-label="Back"
                className="w-8 h-8 rounded-full flex items-center justify-center text-gray-500 hover:bg-gray-100"><ArrowLeft size={16} /></button>
            )}
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-semibold text-gray-900 leading-tight">{head}</h2>
              <p className="text-xs text-gray-500 truncate">{sub}</p>
            </div>
            <button type="button" onClick={close} disabled={creating} aria-label="Close"
              className="w-8 h-8 rounded-full flex items-center justify-center text-gray-500 hover:bg-gray-100"><X size={16} /></button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5">
          {created ? (
            <div className="py-10 text-center">
              <div className="mx-auto w-14 h-14 rounded-full bg-emerald-50 flex items-center justify-center"><CheckCircle2 size={28} className="text-emerald-600" /></div>
              <h2 className="mt-4 text-lg font-semibold text-gray-900">“{created.title}” is ready</h2>
              <p className="mx-auto mt-1 max-w-sm text-sm text-gray-500">
                <Clapperboard size={15} className="inline -mt-0.5 mr-1 text-indigo-600" />{frames === 'none' || fromDraft(draft).length < 2
                  ? 'Draw the storyboard whenever you like: Storyboard → Shots.'
                  : `Shoot Mode is drawing the storyboard (${frames === 'photo' ? 'photo-real' : 'drawn'}) — the frames appear in a minute or two.`}
              </p>
              <button type="button" onClick={() => onCreated(created)}
                className="mt-6 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700">
                Open the script <ArrowRight size={15} />
              </button>
            </div>
          ) : working ? (
            <Working title={working.title} stage={working.stage} columns={working.columns} cards={working.cards} />
          ) : stage === 'start' ? (
            <StartBox text={text} setText={setText} file={file} setFile={setFile} mode={mode} setMode={setMode} error={error} busy={creating}
              onContinue={onContinue} onVersion={() => go('version')} onBlank={createBlank} />
          ) : stage === 'brief' ? (
            <BriefChoices brief={brief} setBrief={setBrief} ticket={ticket} choices={choices} setChoices={setChoices} onWrite={writeOptions} error={error} />
          ) : stage === 'options' ? (
            <>
              {error && <p className="mb-3 rounded-xl bg-red-50 px-3.5 py-2.5 text-sm text-red-600">{error}</p>}
              <OptionsPicker options={options} onPick={pickOption} onRewrite={writeOptions} />
            </>
          ) : stage === 'version' ? (
            <VersionPicker picked={picked} setPicked={setPicked} direction={direction} setDirection={setDirection} onWrite={writeVersion} error={error} />
          ) : stage === 'preview' ? (
            <ScenePreview
              title={title}
              setTitle={(t) => { setTitle(t); setTitleHint(''); guessProd(t, guessProduct(t)); }}
              titleHint={titleHint}
              productions={productions}
              productionId={productionId}
              setProductionId={(id) => { setProductionId(id); setProdTouched(true); setProductionHint(''); }}
              productionHint={productionHint}
              draft={draft}
              setDraft={setDraft}
              sourceFile={sourceFile}
              notes={notes}
            />
          ) : null}
        </div>
        {stage === 'preview' && !created && !working && (
          <CreateBar error={error} creating={creating} disabled={!draft.length} onCreate={create} frames={frames} setFrames={setFrames} />
        )}
      </div>
    </div>
  );
}
