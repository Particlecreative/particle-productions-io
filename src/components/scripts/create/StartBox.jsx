// One box to start a script (2 Dec 2026): describe it, paste it, or drop a file. What it is gets detected and shown
// as a chip the user can switch ("Import as script" ↔ "Write from this brief").
import { useRef, useState } from 'react';
import clsx from 'clsx';
import { Upload, FileText, Sparkles, Link2, X, ArrowRight, Copy, FilePlus2, ArrowLeftRight, ClipboardList, Info } from 'lucide-react';
import { detectInput, FILE_TYPES } from './logic';
import { ClaudeLinkHelp } from '../ImportLinkOrText';

const KIND_ICON = { file: FileText, gdoc: FileText, gslides: FileText, monday: ClipboardList, script: FileText, brief: Sparkles };

export default function StartBox({ text, setText, file, setFile, mode, setMode, error, onContinue, onVersion, onBlank, busy }) {
  const fileRef = useRef(null);
  const [drag, setDrag] = useState(false);
  const det = detectInput({ text, file });
  // Text can be either: the chip switches between importing it and writing from it
  const switchable = det.kind === 'script' || det.kind === 'brief';
  const action = switchable && mode ? mode : det.action;
  const Icon = KIND_ICON[det.kind] || Info;

  const pick = (f) => { if (f) { setFile(f); setMode(null); } };
  const onDrop = (e) => {
    e.preventDefault();
    setDrag(false);
    const f = e.dataTransfer.files?.[0];
    if (f) return pick(f);
    const t = e.dataTransfer.getData('text');
    if (t) { setText(t); setMode(null); }
  };

  const chip = (() => {
    if (det.kind === 'empty' || det.kind === 'short') return null;
    if (det.kind === 'claude') return null;
    if (det.kind === 'url') return { tone: 'gray', text: 'Only Google Docs / Slides and Monday ticket links can be read' };
    if (det.kind === 'monday') return { tone: 'indigo', text: 'Monday ticket — Claude writes from its brief' };
    if (det.kind === 'file' || det.kind === 'gdoc' || det.kind === 'gslides') return { tone: 'indigo', text: `${det.label} — import as script` };
    return { tone: 'indigo', text: action === 'import' ? `${det.label === 'Brief' ? 'Text' : det.label} — import as script` : `${det.label === 'Brief' ? 'Brief' : 'Text'} — Claude writes from it` };
  })();

  const cta = action === 'import' ? 'Import script' : action === 'brief' ? 'Next: choose the details' : 'Continue';

  return (
    <div className="space-y-4">
      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={onDrop}
        className={clsx('relative rounded-2xl border bg-white shadow-sm transition-all',
          drag ? 'border-indigo-400 ring-4 ring-indigo-100' : 'border-gray-200 focus-within:border-indigo-400 focus-within:ring-4 focus-within:ring-indigo-100')}
      >
        {file ? (
          <div className="flex items-center gap-3 p-4 sm:p-5 min-h-[168px]">
            <div className="w-11 h-11 rounded-xl bg-indigo-50 flex items-center justify-center shrink-0"><FileText size={20} className="text-indigo-600" /></div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-gray-900 truncate">{file.name}</p>
              <p className="text-xs text-gray-500">{det.label} · {(file.size / 1024 / 1024).toFixed(file.size > 1024 * 1024 ? 1 : 2)} MB</p>
            </div>
            <button type="button" onClick={() => setFile(null)} className="w-8 h-8 rounded-full flex items-center justify-center text-gray-400 hover:bg-gray-100 hover:text-gray-700" aria-label="Remove file">
              <X size={15} />
            </button>
          </div>
        ) : (
          <>
            <textarea
              autoFocus
              value={text}
              onChange={(e) => { setText(e.target.value); if (!e.target.value.trim()) setMode(null); }}
              onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && action) onContinue(action); }}
              rows={7}
              placeholder={'Describe the spot, paste a script, or drop a file here.\n\ne.g. “30-second Gravité spot — a guy keeps getting compliments at a wedding. Warm, a little funny.”\nor a Google Docs link, or a Monday ticket link.'}
              className="block w-full resize-none rounded-2xl focus-visible:rounded-2xl focus-visible:outline-none bg-transparent px-4 pt-4 pb-14 sm:px-5 text-[15px] leading-relaxed text-gray-900 placeholder-gray-400 outline-none min-h-[168px] max-h-[46vh]"
            />
            <div className="absolute left-3 right-3 bottom-3 flex items-center gap-2">
              <button type="button" onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50">
                <Upload size={14} /> Add a file
              </button>
              <span className="hidden sm:inline text-xs text-gray-400 truncate">PDF · Word · PowerPoint · TXT · Fountain · Final Draft</span>
            </div>
          </>
        )}
        <input ref={fileRef} type="file" accept={FILE_TYPES} className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
        {drag && (
          <div className="pointer-events-none absolute inset-0 rounded-2xl bg-indigo-50/90 flex items-center justify-center">
            <p className="text-sm font-semibold text-indigo-600 flex items-center gap-2"><Upload size={16} /> Drop to import</p>
          </div>
        )}
      </div>

      {det.kind === 'claude' && <ClaudeLinkHelp />}

      {chip && (
        <div className="flex flex-wrap items-center gap-2">
          <span className={clsx('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium', chip.tone === 'indigo' ? 'bg-indigo-50 text-indigo-600' : 'bg-gray-100 text-gray-600')}>
            <Icon size={13} /> {chip.text}
          </span>
          {switchable && (
            <button type="button" onClick={() => setMode(action === 'import' ? 'brief' : 'import')}
              className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-600 hover:border-indigo-300 hover:text-indigo-600">
              <ArrowLeftRight size={12} /> {action === 'import' ? 'Write from this brief instead' : 'Import as a script instead'}
            </button>
          )}
        </div>
      )}

      {error && <p className="rounded-xl bg-red-50 px-3.5 py-2.5 text-sm text-red-600">{error}</p>}

      <button type="button" disabled={!action || busy} onClick={() => onContinue(action)}
        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
        {action === 'brief' ? <Sparkles size={15} /> : action === 'import' ? <ArrowRight size={15} /> : <Link2 size={15} />} {cta}
      </button>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <button type="button" onClick={onVersion} disabled={busy}
          className="group text-left rounded-2xl border border-gray-200 bg-white p-3.5 shadow-sm hover:border-indigo-300 transition-colors">
          <span className="flex items-center gap-2 text-sm font-semibold text-gray-900"><Copy size={15} className="text-indigo-600" /> New version of a script</span>
          <span className="mt-0.5 block text-xs text-gray-500">Start from a winner — shorter, a new hook, another product</span>
        </button>
        <button type="button" onClick={onBlank} disabled={busy}
          className="group text-left rounded-2xl border border-gray-200 bg-white p-3.5 shadow-sm hover:border-gray-300 transition-colors">
          <span className="flex items-center gap-2 text-sm font-semibold text-gray-900"><FilePlus2 size={15} className="text-gray-500" /> Blank script</span>
          <span className="mt-0.5 block text-xs text-gray-500">Open an empty storyboard and write it yourself</span>
        </button>
      </div>
    </div>
  );
}
