import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Send, Sparkles, Loader2, RotateCcw, CheckCircle2, ExternalLink, AlertTriangle, X, Film, PenTool, Plus, Paperclip, FileText, FileVideo, Image as ImageIcon, File as FileIcon, Link2, UploadCloud, Scissors, Copy, Trash2, Layers, Maximize2, Minimize2, PanelLeftOpen, PanelLeftClose } from 'lucide-react';
import { studioApi } from '../../lib/studioService';
import { useAuth } from '../../context/AuthContext';
import RequestLink from './RequestLink';

const STARTERS = [
  'Resize the Face Cream static to 9x16 and 4x5 for Meta, by Thursday',
  'New UGC edit for NeoRoot from the creator footage, 3 hooks, 9x16',
  'TV cutdown 15s from The Hunt, for next week',
  'Website hero banner for the Black Friday sale',
  'Three tickets:\n1. Gravité static for Meta, 1x1 + 4x5\n2. NeoRoot UGC edit from the creator footage, 3 hooks, 9x16\n3. Black Friday website hero banner',
];

// Same as the server: "Product | Campaign | Platform | AI tool | Task name"
function itemName(f) {
  const ai = f.ai_assist && !/^(none|no|-)$/i.test(f.ai_assist) ? f.ai_assist : null;
  const platform = f.platform && !/^(other|-)$/i.test(f.platform) ? f.platform : null;
  return [f.product, f.campaign?.[0], platform, ai, f.task_name].filter(Boolean).join(' | ');
}

const READABLE = new Set(['image', 'pdf', 'docx', 'text']);
const guessKind = (f) => (f.type.startsWith('image/') ? 'image' : f.type === 'application/pdf' ? 'pdf' : f.type.startsWith('video/') ? 'video' : /\.docx$/i.test(f.name) ? 'docx' : f.type.startsWith('text/') ? 'text' : 'other');
const size = (n) => (n >= 1048576 ? `${Math.round(n / 104857.6) / 10} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const shortUrl = (u) => { try { const x = new URL(u); return `${x.hostname.replace(/^www\./, '')}${x.pathname.length > 1 ? `${x.pathname.slice(0, 18)}…` : ''}`; } catch { return u.slice(0, 30); } };

function Toggle({ on, disabled, onClick, icon: Icon, label, title }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick} title={title}
      className={`inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-md border ${disabled ? 'opacity-35 border-gray-200 text-gray-400' : on ? 'bg-[#030b2e] border-[#030b2e] text-white' : 'border-gray-200 text-gray-500 hover:border-gray-400'}`}>
      <Icon size={10} /> {label}
    </button>
  );
}

/** A file in the composer: read it for the brief, attach it to the Monday ticket — or both. */
function FileChip({ f, onToggle, onRemove }) {
  const Icon = f.kind === 'pdf' || f.kind === 'docx' || f.kind === 'text' ? FileText : f.kind === 'video' ? FileVideo : f.kind === 'image' ? ImageIcon : FileIcon;
  return (
    <div className={`flex items-center gap-2 pl-1.5 pr-1 py-1.5 rounded-xl border text-xs max-w-[300px] ${f.error ? 'border-red-200 bg-red-50' : 'border-gray-200 bg-white'}`}>
      {f.preview ? <img src={f.preview} alt="" className="w-10 h-10 rounded-lg object-cover flex-none" />
        : <span className="w-10 h-10 rounded-lg bg-gray-100 flex items-center justify-center flex-none"><Icon size={17} className="text-gray-500" /></span>}
      <div className="min-w-0">
        <div className="truncate font-semibold text-gray-800" title={f.name}>{f.name}</div>
        {f.uploading ? <div className="text-gray-400 flex items-center gap-1 mt-0.5"><Loader2 size={10} className="animate-spin" /> Uploading · {size(f.size)}</div>
          : f.error ? <div className="text-red-600 truncate mt-0.5" title={f.error}>{f.error}</div>
            : (
              <div className="flex items-center gap-1 mt-1">
                <Toggle on={f.read && f.readable} disabled={!f.readable} onClick={() => onToggle('read')} icon={Sparkles} label="Read"
                  title={f.readable ? 'Use it to write the brief' : 'This kind of file can’t be read — it can only be attached'} />
                <Toggle on={f.attach} onClick={() => onToggle('attach')} icon={Paperclip} label="Attach" title="Attach it to the Monday ticket" />
                <span className="text-[10px] text-gray-400 ml-0.5">{size(f.size)}</span>
              </div>
            )}
      </div>
      <button type="button" onClick={onRemove} className="p-1 rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-100 self-start" title="Remove"><X size={13} /></button>
    </div>
  );
}

function Chips({ value, options, onChange, max, free }) {
  const [adding, setAdding] = useState(false);
  const rest = (options || []).filter(o => !value.includes(o));
  const addFree = (t) => { const v = t.trim(); if (v && !value.includes(v)) onChange([...value, v]); setAdding(false); };
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {value.map(v => (
        <span key={v} className="inline-flex items-center gap-1 text-xs font-semibold pl-2.5 pr-1.5 py-1 rounded-full bg-[#0808f8]/8 text-[#030b2e]">
          {v}<button type="button" onClick={() => onChange(value.filter(x => x !== v))} className="text-gray-400 hover:text-gray-700"><X size={12} /></button>
        </span>
      ))}
      {(!max || value.length < max) && (adding && free ? (
        <>
          <input autoFocus list="cp-free-options" placeholder="Type or pick…" onBlur={e => addFree(e.target.value)}
            onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); addFree(e.currentTarget.value); } if (e.key === 'Escape') setAdding(false); }}
            className="text-xs px-2.5 py-1 rounded-full border border-gray-200 w-[200px] outline-none focus:border-[#4a55ff]" />
          <datalist id="cp-free-options">{rest.map(o => <option key={o} value={o} />)}</datalist>
        </>
      ) : adding ? (
        <select autoFocus value="" onBlur={() => setAdding(false)} onChange={(e) => { if (e.target.value) onChange([...value, e.target.value]); setAdding(false); }}
          className="text-xs px-2 py-1 rounded-full border border-gray-200 max-w-[200px]">
          <option value="">Choose…</option>
          {rest.map(o => <option key={o} value={o}>{o}</option>)}
        </select>
      ) : (
        <button type="button" data-add onClick={() => setAdding(true)} className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full border border-dashed border-gray-300 text-gray-500 hover:border-[#0808f8] hover:text-[#0808f8]"><Plus size={12} /> Add</button>
      ))}
    </div>
  );
}

/** A textarea that grows with its text — in full screen the whole brief shows, no scrollbars inside the field. */
function AutoTextarea({ value, minRows = 4, className = '', ...rest }) {
  const ref = useRef(null);
  const fit = () => { const el = ref.current; if (!el) return; el.style.height = 'auto'; el.style.height = `${el.scrollHeight + 2}px`; };
  useLayoutEffect(fit, [value]);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    let w = el.offsetWidth;
    const ro = new ResizeObserver(() => { if (el.offsetWidth !== w) { w = el.offsetWidth; fit(); } });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return <textarea ref={ref} rows={minRows} value={value} className={`${className} resize-none overflow-hidden`} {...rest} />;
}

const wordCount = (v) => String(v || '').trim().split(/\s+/).filter(Boolean).length;

/** One form field. big = the full-screen editor: larger text, briefs that grow, "Needed" and word counts on the label. */
function Field({ f, value, onChange, missing, big = false, id, flash = false }) {
  const base = `w-full ${big ? 'text-[15px] px-3.5 py-2.5' : 'text-sm px-3 py-2'} rounded-xl border outline-none focus:border-[#4a55ff] ${missing ? 'border-amber-400 bg-amber-50/40' : 'border-gray-200 bg-white'}`;
  const chips = f.type === 'dropdown' || f.type === 'people';
  let input;
  if (f.type === 'status') {
    input = (
      <select value={value || ''} onChange={e => onChange(e.target.value)} className={base}>
        <option value="">—</option>
        {(f.options || []).map(o => <option key={o} value={o}>{o}</option>)}
      </select>
    );
  } else if (chips) {
    input = <Chips value={Array.isArray(value) ? value : []} options={f.options} onChange={onChange} free={f.free} />;
  } else if (f.type === 'long_text') {
    const rows = ['concept', 'script', 'supporting_text'].includes(f.key) ? 6 : 3;
    input = big
      ? <AutoTextarea minRows={rows + 2} value={value || ''} onChange={e => onChange(e.target.value)} onKeyDown={e => e.stopPropagation()} dir="auto" className={`${base} leading-relaxed`} />
      : <textarea rows={rows} value={value || ''} onChange={e => onChange(e.target.value)} onKeyDown={e => e.stopPropagation()} className={`${base} leading-relaxed`} />;
  } else if (f.type === 'date') {
    input = <input type="date" value={value || ''} onChange={e => onChange(e.target.value)} className={base} />;
  } else if (f.type === 'number') {
    input = <input type="number" min={0} value={value || ''} onChange={e => onChange(e.target.value)} className={`${base} max-w-[140px]`} />;
  } else {
    input = <input value={value || ''} onChange={e => onChange(e.target.value)} onKeyDown={e => e.stopPropagation()} dir={big ? 'auto' : undefined} className={base} />;
  }
  // a <label> around chips would forward clicks on its text to the first chip's ✕ — so chips get a <div>
  const Wrap = chips ? 'div' : 'label';
  if (!big) {
    return (
      <Wrap className="block">
        <span className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">{f.label}{f.required && <span className="text-red-500"> *</span>}</span>
        {input}
      </Wrap>
    );
  }
  const words = f.type === 'long_text' ? wordCount(value) : 0;
  return (
    <Wrap id={id} className={`block rounded-xl transition-shadow duration-300 ${flash ? 'ring-2 ring-amber-400 ring-offset-4' : ''}`}>
      <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1.5 min-h-[18px]">
        <span>{f.label}{f.required && <span className="text-red-500"> *</span>}</span>
        {missing && <span className="normal-case tracking-normal text-[10px] font-semibold px-1.5 py-px rounded bg-amber-100 text-amber-800">Needed</span>}
        {words > 0 && (
          <span className="ml-auto normal-case tracking-normal font-medium text-gray-400 tabular-nums">
            {words} word{words === 1 ? '' : 's'}{f.key === 'script' ? ` · ~${Math.max(1, Math.round((words / 130) * 60))}s read aloud` : ''}
          </span>
        )}
      </span>
      {input}
    </Wrap>
  );
}

// Full screen (Tomer, 30 Nov 2026): the brief big on the left, the details in cards on the right.
// Fields not listed here land in "More"; long texts always go to the brief.
const FS_GROUPS = [
  { title: 'Brand & product', keys: ['department', 'brand', 'product', 'type', 'website_task', 'platform', 'campaign'] },
  { title: 'Delivery', keys: ['sizes', 'other_sizes', 'versions', 'duration', 'deadline', 'priority', 'ai_assist'] },
  { title: 'People', keys: ['requested_by', 'assignee'] },
];
const FS_GROUP_KEYS = new Set(FS_GROUPS.flatMap(g => g.keys));
const wideField = (f) => ['dropdown', 'people', 'long_text'].includes(f.type);

const BOARD_LABEL = { video: 'Video Projects', design: 'Design Projects 2.0' };
// What a new hand-added ticket takes over from the one you're on (the brief itself starts empty)
const SHARED_KEYS = ['department', 'brand', 'product', 'platform', 'campaign', 'requested_by', 'deadline', 'priority'];
let seq = 0;
const tid = () => `t${Date.now().toString(36)}${(seq++).toString(36)}`;
const upToLastUser = (ms) => ms.slice(0, ms.map(m => m.role).lastIndexOf('user') + 1).map(({ role, content }) => ({ role, content }));

/** One ticket of the batch: number, name, state (writing / ready / missing / error / created). */
function TicketTab({ t, i, name, active, missing, onClick, onRemove }) {
  const state = t.created ? 'done' : ['writing', 'submitting'].includes(t.status) ? 'busy' : t.status === 'error' ? 'error' : missing ? 'missing' : 'ready';
  const tip = { done: 'Created on Monday', busy: t.status === 'submitting' ? 'Creating it…' : 'Writing it…', error: t.error || 'Something went wrong', missing: `${missing} required field${missing === 1 ? '' : 's'} missing`, ready: 'Ready' }[state];
  return (
    <div role="tab" aria-selected={active} tabIndex={0} onClick={onClick} onKeyDown={(e) => { if (e.key === 'Enter') onClick(); }} title={`${name} — ${tip}`}
      className={`group relative flex items-center gap-1.5 pl-1.5 pr-2 py-1.5 rounded-xl border text-xs cursor-pointer shrink-0 max-w-[190px] transition-colors ${active ? 'border-[#030b2e] bg-[#030b2e] text-white' : 'border-gray-200 bg-white text-gray-700 hover:border-gray-400'}`}>
      <span className={`w-5 h-5 rounded-md text-[10px] font-bold flex items-center justify-center flex-none ${active ? 'bg-white/15' : 'bg-gray-100 text-gray-500'}`}>{i + 1}</span>
      <span className={`truncate font-semibold ${t.created ? 'opacity-70' : ''}`}>{name}</span>
      {state === 'busy' && <Loader2 size={12} className="animate-spin flex-none opacity-70" />}
      {state === 'ready' && <span className="w-2 h-2 rounded-full bg-emerald-500 flex-none" />}
      {state === 'missing' && <span className="flex-none text-[10px] font-bold px-1 rounded bg-amber-400 text-amber-950">{missing}</span>}
      {state === 'error' && <AlertTriangle size={12} className="flex-none text-red-400" />}
      {state === 'done' && <CheckCircle2 size={13} className="flex-none text-emerald-400" />}
      {onRemove && (
        <button type="button" onClick={(e) => { e.stopPropagation(); onRemove(); }} title="Remove this ticket"
          className={`hidden group-hover:flex absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full items-center justify-center shadow ${active ? 'bg-white text-gray-700' : 'bg-gray-700 text-white'}`}><X size={10} /></button>
      )}
    </div>
  );
}

/** Links a created ticket got (Monday, Dropbox, Frame.io) — the summary after "Submit all". */
/** The request link, from outside Particle (31 Dec 2026): what happens next. */
const NotVerified = ({ email }) => <div className="inline-block text-xs text-amber-800 bg-amber-50 rounded-xl px-3 py-2 mt-3">The studio checks with you at <b>{email}</b> before starting.</div>;

function CreatedRow({ t, i, share }) {
  const c = t.created;
  return (
    <div className="flex items-start gap-3 py-3 border-t border-gray-100 first:border-t-0 text-left">
      <span className="w-6 h-6 rounded-lg bg-emerald-50 text-emerald-600 text-[11px] font-bold flex items-center justify-center flex-none mt-0.5">{i + 1}</span>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold text-gray-900 truncate" title={c.name}>{c.name}</div>
        <div className="text-[11px] text-gray-400 mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
          <span>{BOARD_LABEL[t.board]}</span>
          {c.attached ? <span>{c.attached} file{c.attached === 1 ? '' : 's'} attached</span> : null}
          {!share && c.dropbox?.url && <a href={c.dropbox.url} target="_blank" rel="noopener noreferrer" className="text-[#0808f8] hover:underline">📁 Dropbox</a>}
          {!share && c.frame?.url && <a href={c.frame.url} target="_blank" rel="noopener noreferrer" className="text-[#0808f8] hover:underline">🎬 Frame.io</a>}
          {c.failed?.length > 0 && <span className="text-amber-700">Couldn’t attach: {c.failed.join(', ')}</span>}
        </div>
      </div>
      {c.url && <a href={c.url} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold px-3 py-1.5 rounded-lg text-white flex items-center gap-1 flex-none" style={{ background: '#0808f8' }}>Monday <ExternalLink size={12} /></a>}
    </div>
  );
}

/**
 * ChatGPT-style ticket creator: describe it, Claude fills the Monday form, you review and approve.
 * Inside CP it uses the studio API; on the public request link (share) it gets that link's API and the requester.
 * Several tickets (Tomer, 30 Nov 2026): every message also goes to a quick planner — one ticket, several, or "ask"
 * (with buttons). Several → a tab per ticket, each written in parallel from its own slice of the request; a later
 * message updates only the tickets it's about. People can also split by hand (Add ticket / Split) and send them all.
 */
export default function TicketCreator({ api = studioApi, share = null }) {
  const { user } = useAuth();
  const firstName = (share?.requester?.name || user?.name || '').split(' ')[0];
  const [form, setForm] = useState(null);
  const [error, setError] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState('');
  const [tickets, setTickets] = useState([]);   // { id, board, draft, missing, title, focus, files (null = all), status, note, error, created }
  const [activeId, setActiveId] = useState(null);
  const [confirm, setConfirm] = useState(false); // false | 'one' | 'all'
  const [confirmIds, setConfirmIds] = useState([]); // the tickets in the confirm dialog, fixed when it opens
  const [submitting, setSubmitting] = useState(false);
  const [files, setFiles] = useState([]); // { key, id, name, size, kind, readable, read, attach, uploading, error, preview }
  const [dragOver, setDragOver] = useState(false); // false | 'chat' | 'full' — where the files would land
  const [full, setFull] = useState(false);          // the form in full screen
  const [fullChat, setFullChat] = useState(() => { try { return localStorage.getItem('cp_ticket_full_chat') === '1'; } catch { return false; } });
  const [flash, setFlash] = useState(null);         // the field "Still needed" just jumped to
  const flashTimer = useRef(null);
  const fsScroll = useRef(null);
  const confirmRef = useRef(false);
  const fileInput = useRef(null);
  const sentFiles = useRef(new Set());
  const scroller = useRef(null);
  const ticketsRef = useRef(tickets);
  ticketsRef.current = tickets;

  const blank = (f, over = {}) => ({ id: tid(), board: 'video', draft: f?.empty || {}, missing: [], title: '', focus: '', files: null, status: 'idle', note: '', error: null, created: null, ...over });
  useEffect(() => {
    api.ticketForm().then(f => { const t = blank(f); setForm(f); setTickets([t]); setActiveId(t.id); }).catch(e => setError(e.message));
  }, [api]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' }); }, [messages, busy, full, fullChat]);
  // full screen: the page behind doesn't scroll, Esc closes (not while the submit dialog is open)
  confirmRef.current = confirm;
  useEffect(() => {
    if (!full) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => { if (e.key === 'Escape' && !confirmRef.current) setFull(false); };
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', onKey); };
  }, [full]);
  useEffect(() => { try { localStorage.setItem('cp_ticket_full_chat', fullChat ? '1' : '0'); } catch { /* private window */ } }, [fullChat]);
  useEffect(() => { fsScroll.current?.scrollTo({ top: 0 }); }, [activeId, full]);
  useEffect(() => () => clearTimeout(flashTimer.current), []);

  const patch = (id, p) => setTickets(ts => ts.map(t => (t.id === id ? { ...t, ...(typeof p === 'function' ? p(t) : p) } : t)));
  const cur = tickets.find(t => t.id === activeId) || tickets[0];
  const board = cur?.board || 'video';
  const draft = cur?.draft;
  const setBoard = (b) => cur && patch(cur.id, { board: b });
  const setDraft = (fn) => cur && patch(cur.id, t => ({ draft: fn(t.draft) }));

  // on the request link the studio assigns, and the requester is whoever filled it in
  const fieldsOf = (b) => (form?.boards?.[b]?.fields || []).filter(f => !share || !['requested_by', 'assignee'].includes(f.key));
  const fields = fieldsOf(board);
  const missingOf = (t) => fieldsOf(t.board).filter(f => f.required && !(Array.isArray(t.draft?.[f.key]) ? t.draft[f.key].length : t.draft?.[f.key])).map(f => f.key);
  const stillMissing = cur ? missingOf(cur) : [];
  const open = tickets.filter(t => !t.created);
  const nameOf = (t) => (t.draft?.task_name || t.title || '').trim() || `Ticket ${tickets.indexOf(t) + 1}`;
  // a ticket's files: all of them unless it has its own selection
  const filesFor = (t, kind) => files.filter(f => f.id && (kind === 'read' ? f.read && f.readable : f.attach) && (!t.files || t.files.includes(f.id))).map(f => f.id);
  const idsByName = (names) => files.filter(f => f.id && names.includes(f.name)).map(f => f.id);

  const reset = () => {
    files.forEach(f => f.preview && URL.revokeObjectURL(f.preview));
    setFiles([]); sentFiles.current = new Set();
    const t = blank(form);
    setMessages([]); setTickets([t]); setActiveId(t.id); setInput(''); setConfirm(false); setFull(false);
  };
  /** Full screen: "Still needed" → scroll to the field, focus it and flash it. */
  const jumpTo = (key) => {
    const el = document.getElementById(`tcfs-${key}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.querySelector('input,select,textarea,[data-add]')?.focus({ preventScroll: true });
    setFlash(key);
    clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlash(null), 1600);
  };
  // Files: uploaded right away; by default read for the brief (when readable) and attached to the ticket
  const addFiles = (list) => {
    for (const file of Array.from(list || [])) {
      const key = `${Date.now()}-${Math.random()}`;
      const kind = guessKind(file);
      setFiles(fs => [...fs, { key, name: file.name || 'pasted-image.png', size: file.size, kind, readable: READABLE.has(kind), read: true, attach: true, uploading: true, preview: kind === 'image' ? URL.createObjectURL(file) : null }]);
      api.uploadTicketFile(file)
        .then(r => setFiles(fs => fs.map(f => (f.key === key ? { ...f, ...r, uploading: false } : f))))
        .catch(e => setFiles(fs => fs.map(f => (f.key === key ? { ...f, uploading: false, error: e.message } : f))));
    }
  };
  const uploading = files.some(f => f.uploading);
  const say = (m) => setMessages(ms => [...ms, { role: 'assistant', ...m }]);

  /** The planner said several tickets: lay out the tabs at once, then write the ones that change, side by side. */
  const runBatch = async (plan, convo, batchNow) => {
    const done = ticketsRef.current.filter(t => t.created);
    const list = plan.tickets.map((p) => {
      const base = p.ref >= 0 && batchNow[p.ref] ? batchNow[p.ref] : null;
      const t = base ? { ...base } : blank(form, { board: p.board });
      t.title = p.title || t.title;
      t.focus = p.focus || t.focus;
      if (p.update) { t.board = p.board; t.status = 'writing'; t.error = null; }
      if (p.files?.length) t.files = idsByName(p.files);
      return { t, write: !!p.update };
    });
    const batch = list.map(x => x.t);
    setTickets([...done, ...batch]);
    setActiveId(a => (batch.some(t => t.id === a) ? a : batch[0].id));
    const writing = list.filter(x => x.write);
    const which = writing.length === 1 ? `ticket ${batch.indexOf(writing[0].t) + 1}` : `${writing.length} tickets`;
    say({ content: plan.reply || (writing.length === batch.length ? `Writing ${batch.length} tickets.` : `Updating ${which}.`), sources: plan.sources, batch: batch.map(t => ({ id: t.id, title: t.title })) });
    setBusyLabel(writing.length > 1 ? `Writing ${writing.length} tickets…` : 'Writing the ticket…');
    let finished = 0;
    const results = await Promise.all(writing.map(({ t }) => api.draftTicket({
      messages: convo, draft: t.draft, board: t.board, files: filesFor(t, 'read'),
      batch: { index: batch.indexOf(t), total: batch.length, title: t.title, focus: t.focus, others: batch.filter(x => x !== t).map(x => x.title) },
    }).then((r) => {
      patch(t.id, { board: r.board, draft: r.fields, missing: r.missing || [], status: 'idle', note: r.reply || '', title: r.fields?.task_name || t.title });
      finished += 1;
      if (writing.length > 1) setBusyLabel(`Writing ${writing.length} tickets… ${finished} of ${writing.length} done`);
      return { t, r };
    }).catch((e) => { patch(t.id, { status: 'error', error: e.message }); return { t, e }; })));
    // what's still needed — the same question for several tickets is asked once ("Tickets 1–3: which brand?")
    const byQ = new Map();
    for (const x of results.filter(y => y.e || y.r?.missing?.length)) {
      const q = x.e ? `couldn’t write it — ${x.e.message}. Open it and press “Try again”.` : (x.r.reply || 'a few fields are still empty');
      byQ.set(q, [...(byQ.get(q) || []), x]);
    }
    const asks = [...byQ.entries()].map(([q, xs]) => (xs.length === writing.length && writing.length > 1
      ? `All ${xs.length}: ${q}`
      : xs.length > 1 ? `Tickets ${xs.map(x => batch.indexOf(x.t) + 1).join(', ')}: ${q}`
        : `Ticket ${batch.indexOf(xs[0].t) + 1} (${xs[0].r?.fields?.task_name || xs[0].t.title}): ${q}`));
    if (asks.length) say({ content: `Almost there — still needed:\n${asks.map(a => `• ${a}`).join('\n')}` });
    else if (writing.length > 1) say({ content: `All ${batch.length} tickets are written — check each tab, then “Submit all ${batch.length}”.` });
    else if (results[0]?.r?.reply) say({ content: results[0].r.reply });
  };

  const send = async (text) => {
    const fresh = files.filter(f => f.id && !sentFiles.current.has(f.id));
    const content = (text ?? input).trim() || (fresh.length ? 'Here are the files — use them for the ticket.' : '');
    if (!content || busy || uploading || !tickets.length) return;
    const next = [...messages, { role: 'user', content, files: fresh.map(f => f.name) }];
    setMessages(next); setInput(''); setBusy(true); setBusyLabel('Writing the ticket…'); setError(null);
    const convo = next.map(({ role, content: c }) => ({ role, content: c }));
    const batchNow = ticketsRef.current.filter(t => !t.created);
    const summary = batchNow.map(t => ({ title: nameOf(t), board: t.board, ready: !missingOf(t).length }));
    const readAll = files.filter(f => f.id && f.read && f.readable).map(f => f.id);
    // the planner runs next to the usual draft, so a single ticket is as fast as before
    const planP = api.planTickets
      ? api.planTickets({ messages: convo, batch: summary, files: readAll, file_names: files.filter(f => f.id).map(f => f.name) }).catch(() => null)
      : Promise.resolve(null);
    try {
      if (batchNow.length <= 1) {
        const t0 = batchNow[0] || blank(form);
        const draftP = api.draftTicket({ messages: convo, draft: t0.draft, board: t0.board, files: filesFor(t0, 'read') });
        draftP.catch(() => {});
        const plan = await planP;
        if (plan?.mode === 'multi' && plan.tickets?.length > 1) {
          await runBatch(plan, convo, batchNow);
        } else {
          const r = await draftP;
          patch(t0.id, { board: r.board, draft: r.fields, missing: r.missing || [], title: r.fields?.task_name || t0.title, status: 'idle', error: null });
          const asking = plan?.mode === 'ask' && plan.reply;
          say({ content: asking ? plan.reply : r.reply, sources: r.sources, choices: asking ? plan.choices : [] });
        }
      } else {
        const plan = await planP;
        if (!plan) throw new Error('couldn’t work out which tickets this is about — try again');
        await runBatch(plan, convo, batchNow);
      }
      fresh.forEach(f => sentFiles.current.add(f.id));
    } catch (e) {
      say({ content: `Sorry — ${e.message}`, error: true });
    } finally { setBusy(false); setBusyLabel(''); }
  };

  /** Write one ticket again (after an error), with its place in the batch. */
  const redraft = async (t) => {
    const openNow = ticketsRef.current.filter(x => !x.created);
    const idx = openNow.findIndex(x => x.id === t.id);
    patch(t.id, { status: 'writing', error: null });
    try {
      const r = await api.draftTicket({ messages: upToLastUser(messages), draft: t.draft, board: t.board, files: filesFor(t, 'read'),
        batch: openNow.length > 1 ? { index: idx, total: openNow.length, title: t.title || nameOf(t), focus: t.focus, others: openNow.filter(x => x.id !== t.id).map(nameOf) } : null });
      patch(t.id, { board: r.board, draft: r.fields, missing: r.missing || [], status: 'idle', note: r.reply || '', title: r.fields?.task_name || t.title });
    } catch (e) { patch(t.id, { status: 'error', error: e.message }); }
  };

  // ── separate by hand ──
  const addTicket = (copy = false) => {
    if (!cur) return;
    const shared = Object.fromEntries(SHARED_KEYS.map(k => [k, cur.draft?.[k] ?? form.empty[k]]));
    const t = copy
      ? blank(form, { board: cur.board, draft: { ...cur.draft, task_name: cur.draft?.task_name ? `${cur.draft.task_name} (copy)` : '' }, files: cur.files, focus: cur.focus })
      : blank(form, { board: cur.board, draft: { ...form.empty, ...shared } });
    setTickets(ts => [...ts, t]);
    setActiveId(t.id);
  };
  const removeTicket = (t) => {
    if (open.length <= 1 || t.created) return;
    if ((t.draft?.task_name || t.draft?.concept) && !window.confirm(`Remove “${nameOf(t)}” from this batch?`)) return;
    const i = tickets.indexOf(t);
    const rest = tickets.filter(x => x.id !== t.id);
    setTickets(rest);
    if (activeId === t.id) setActiveId((rest[i] || rest[i - 1] || rest[0])?.id);
  };
  const splitWithAI = () => send('Split this into separate tickets — one per piece of work.');

  // ── submit (one, or the whole batch — one after another, each with its own files) ──
  const openReady = open.filter(t => !missingOf(t).length && !['writing', 'submitting'].includes(t.status));
  const allReady = open.length > 0 && openReady.length === open.length;
  const toSubmit = confirmIds.map(id => tickets.find(t => t.id === id)).filter(Boolean);
  const askToSubmit = (kind) => { setConfirmIds(kind === 'all' ? open.map(t => t.id) : [cur.id]); setConfirm(kind); };
  const submitList = async (list) => {
    setSubmitting(true); setError(null);
    const conversation = messages.map(({ role, content }) => ({ role, content }));
    let failed = null;
    let failedWhy = '';
    for (const t of list) {
      if (t.created) continue;
      patch(t.id, { status: 'submitting', error: null });
      try {
        const r = await api.submitTicket({ board: t.board, fields: t.draft, conversation, files: filesFor(t, 'attach') });
        patch(t.id, { status: 'idle', created: r });
      } catch (e) {
        patch(t.id, { status: 'error', error: e.message });
        if (!failed) { failed = t; failedWhy = e.message; }   // kept here — the ticket list's ref isn't updated yet (2 Dec 2026)
      }
    }
    setSubmitting(false); setConfirm(false);
    const left = ticketsRef.current.filter(t => !t.created);
    if (failed) { setActiveId(failed.id); setError(`Couldn’t create “${nameOf(failed)}” — ${failedWhy || ticketsRef.current.find(x => x.id === failed.id)?.error || 'try again'}`); }
    else if (left.length) setActiveId(left[0].id);
    else setFull(false);
  };

  if (error && !form) return <div className="my-4 px-4 py-3 rounded-2xl bg-red-50 text-red-700 text-sm flex items-center gap-2"><AlertTriangle size={16} /> {error}</div>;
  if (!form || !draft || !cur) return <div className="py-24 text-center text-gray-400"><Loader2 className="animate-spin inline" /></div>;

  const doneList = tickets.filter(t => t.created);
  if (doneList.length && doneList.length === tickets.length) {
    if (doneList.length > 1) {
      return (
        <div className="max-w-2xl mx-auto mt-10 bg-white rounded-3xl border border-gray-200 p-8 text-center">
          <CheckCircle2 size={44} className="mx-auto text-emerald-500" />
          <div className="text-xl font-bold text-[#030b2e] mt-3">{share ? `Thanks, ${firstName} — the studio has all ${doneList.length}` : `${doneList.length} tickets created on Monday`}</div>
          <div className="text-xs text-gray-400 mt-1">{share ? <>Requested by <b className="text-gray-600">{doneList[0].created.requester || share.requester?.name}</b></> : 'In “Form Requests” · each brief is posted as an update'}</div>
          {doneList[0].created.unverified && <NotVerified email={doneList[0].created.email} />}
          <div className="mt-5 rounded-2xl border border-gray-100 px-4">
            {doneList.map((t, i) => <CreatedRow key={t.id} t={t} i={i} share={share} />)}
          </div>
          <div className="flex justify-center mt-6">
            <button type="button" onClick={reset} className="text-sm font-semibold px-5 py-2.5 rounded-xl border border-gray-200 hover:bg-gray-50">{share ? 'Request more' : 'New tickets'}</button>
          </div>
        </div>
      );
    }
    const created = doneList[0].created;
    const cb = doneList[0].board;
    return (
      <div className="max-w-xl mx-auto mt-10 bg-white rounded-3xl border border-gray-200 p-10 text-center">
        <CheckCircle2 size={44} className="mx-auto text-emerald-500" />
        <div className="text-xl font-bold text-[#030b2e] mt-3">{share ? `Thanks, ${firstName} — the studio has it` : `Ticket created on ${BOARD_LABEL[cb]}`}</div>
        <div className="text-sm text-gray-600 mt-1">{created.name}</div>
        <div className="text-xs text-gray-400 mt-1">{share ? <>On {BOARD_LABEL[cb]} · requested by <b className="text-gray-600">{created.requester || share.requester?.name}</b>{created.tagged ? ' (tagged on Monday)' : ''}{created.as_user ? ' · sent from your own Monday' : ''}</> : 'In “Form Requests” · the brief is posted as an update'}{created.attached ? ` · ${created.attached} file${created.attached === 1 ? '' : 's'} in Relevant Files` : ''}</div>
        {created.unverified && <NotVerified email={created.email} />}
        {created.failed?.length > 0 && <div className="text-xs text-amber-700 mt-2">Couldn’t attach: {created.failed.join(', ')}</div>}
        {!share && created.dropbox?.url && (
          <div className="text-xs text-gray-500 mt-2">📁 <a href={created.dropbox.url} target="_blank" rel="noopener noreferrer" className="text-[#0808f8] hover:underline">{String(created.dropbox.path || 'Dropbox folder').split('/').filter(Boolean).slice(1).join(' › ')}</a>{created.dropbox.in_column ? ' · in the Dropbox column' : ''}</div>
        )}
        {!share && created.dropbox?.error && <div className="text-xs text-amber-700 mt-2">{created.dropbox.error}</div>}
        {!share && created.dropbox === null && <div className="text-xs text-gray-400 mt-2">No Dropbox folder — Dropbox isn’t connected yet (Studio → Connections).</div>}
        {!share && created.frame?.url && (
          <div className="text-xs text-gray-500 mt-1.5">🎬 <a href={created.frame.url} target="_blank" rel="noopener noreferrer" className="text-[#0808f8] hover:underline">{String(created.frame.path || 'Frame.io folder').split(' / ').join(' › ')}</a>{created.frame.in_column ? ' · in the Frame column' : ''}{created.frame.reused ? ' · its folder was already there' : ''}</div>
        )}
        {!share && created.frame?.error && <div className="text-xs text-amber-700 mt-1.5">{created.frame.error}</div>}
        {!share && created.frame === null && <div className="text-xs text-gray-400 mt-1.5">No Frame.io folder — Frame.io isn’t connected (Creative Weekly → Frame.io).</div>}
        <div className="flex justify-center gap-2 mt-6">
          {created.url && <a href={created.url} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold px-5 py-2.5 rounded-xl text-white flex items-center gap-1.5" style={{ background: '#0808f8' }}>Open in Monday <ExternalLink size={14} /></a>}
          <button type="button" onClick={reset} className="text-sm font-semibold px-5 py-2.5 rounded-xl border border-gray-200 hover:bg-gray-50">{share ? 'Request another' : 'New ticket'}</button>
        </div>
      </div>
    );
  }

  const multi = tickets.length > 1;
  const curFiles = files.filter(f => f.id && f.attach);
  const writingCount = open.filter(t => t.status === 'writing').length;
  const label = (k) => fields.find(f => f.key === k)?.label || k;
  const footer = multi
    ? (allReady ? `${open.length} ticket${open.length === 1 ? '' : 's'} ready — check each, then submit`
      : `${openReady.length} of ${open.length} ready${writingCount ? ` · writing ${writingCount}…` : ''}${!cur.created && stillMissing.length && cur.status !== 'writing' ? ` · this one needs: ${stillMissing.map(label).join(', ')}` : ''}`)
    : (stillMissing.length ? `Missing: ${stillMissing.map(label).join(', ')}` : 'Ready — review and submit');
  const lastIdx = messages.length - 1;
  const curIdx = tickets.indexOf(cur);
  const reqCount = fields.filter(f => f.required).length;
  const showMissing = (k) => stillMissing.includes(k) && (cur.missing.includes(k) || multi);
  const setField = (k) => (v) => setDraft(d => ({ ...d, [k]: v }));

  // ── pieces used by both the side panel and full screen ──
  const tabsRow = (cls) => (
    <div className={`flex flex-wrap items-center gap-1.5 ${cls}`} role="tablist" aria-label="Tickets">
      {tickets.map((t, i) => (
        <TicketTab key={t.id} t={t} i={i} name={nameOf(t)} active={t.id === cur.id} missing={missingOf(t).length}
          onClick={() => setActiveId(t.id)} onRemove={!t.created && open.length > 1 && !submitting ? () => removeTicket(t) : null} />
      ))}
      <button type="button" onClick={() => addTicket()} disabled={submitting} title="Add a ticket by hand (takes the brand, product, deadline and requester from this one)"
        className="w-8 h-8 rounded-xl border border-dashed border-gray-300 text-gray-500 hover:border-[#0808f8] hover:text-[#0808f8] flex items-center justify-center flex-none"><Plus size={14} /></button>
    </div>
  );
  const banners = (
    <>
      {cur.status === 'writing' && (
        <div className="flex items-center gap-2 text-xs font-semibold text-[#0808f8] bg-[#0808f8]/5 rounded-xl px-3 py-2"><Loader2 size={13} className="animate-spin" /> Writing this ticket{cur.title ? ` — ${cur.title}` : ''}…</div>
      )}
      {cur.status === 'error' && (
        <div className="flex items-center gap-2 text-xs text-red-700 bg-red-50 rounded-xl px-3 py-2">
          <AlertTriangle size={13} className="flex-none" /> <span className="flex-1">{cur.error || 'Something went wrong'}</span>
          {!submitting && <button type="button" onClick={() => redraft(cur)} disabled={!messages.length} className="font-semibold underline flex-none">Try again</button>}
        </div>
      )}
      {multi && cur.note && cur.status === 'idle' && stillMissing.length > 0 && (
        <div className="text-xs text-amber-800 bg-amber-50 rounded-xl px-3 py-2" dir="auto">{cur.note}</div>
      )}
    </>
  );
  const ticketFiles = curFiles.length > 0 && (
    <div className="flex flex-wrap gap-1.5">
      {curFiles.map(f => {
        const on = !cur.files || cur.files.includes(f.id);
        const toggle = () => patch(cur.id, t => {
          const all = curFiles.map(x => x.id);
          const set = new Set(t.files || all);
          if (set.has(f.id)) set.delete(f.id); else set.add(f.id);
          return { files: set.size === all.length ? null : [...set] };
        });
        return multi ? (
          <button key={f.key} type="button" onClick={toggle} title={on ? 'Goes with this ticket — click to leave it off' : 'Left off this ticket — click to add it'}
            className={`inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full border ${on ? 'bg-gray-100 border-gray-100 text-gray-700' : 'border-dashed border-gray-300 text-gray-400 line-through'}`}>
            <Paperclip size={11} /> {f.name}
          </button>
        ) : <span key={f.key} className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full bg-gray-100 text-gray-700"><Paperclip size={11} /> {f.name}</span>;
      })}
    </div>
  );
  const submitButtons = (
    <>
      {multi && !cur.created && open.length > 1 && (
        <button type="button" disabled={!!stillMissing.length || cur.status !== 'idle' || submitting} onClick={() => askToSubmit('one')}
          className="text-xs font-semibold px-3 py-2.5 rounded-xl border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-40 flex-none">{share ? 'Send this one' : 'Submit this one'}</button>
      )}
      <button type="button"
        disabled={submitting || (open.length > 1 ? !allReady : (cur.created || !!stillMissing.length || cur.status === 'writing'))}
        onClick={() => askToSubmit(open.length > 1 ? 'all' : 'one')}
        className="text-sm font-semibold px-5 py-2.5 rounded-xl text-white disabled:opacity-40 flex-none" style={{ background: '#0808f8' }}>
        {open.length > 1 ? `${share ? 'Send' : 'Submit'} all ${open.length}` : (share ? 'Send to the studio' : 'Submit to Monday')}
      </button>
    </>
  );
  const boardSwitch = (cls) => (
    <div className={`flex p-1 rounded-xl bg-gray-100 ${cls}`}>
      {[['video', 'Video Projects', 'Video', Film], ['design', 'Design Projects 2.0', 'Design', PenTool]].map(([k, lbl, short, Icon]) => (
        <button key={k} type="button" onClick={() => setBoard(k)} title={lbl}
          className={`flex-1 flex items-center justify-center gap-1.5 text-xs font-semibold py-2 px-3 rounded-lg whitespace-nowrap ${board === k ? 'bg-white shadow text-[#030b2e]' : 'text-gray-500 hover:text-gray-800'}`}>
          <Icon size={13} /> {cls.includes('compact') ? short : lbl}
        </button>
      ))}
    </div>
  );
  const createdCard = cur.created && (
    <div className="m-auto text-center py-10">
      <CheckCircle2 size={36} className="mx-auto text-emerald-500" />
      <div className="font-bold text-[#030b2e] mt-2">Created on {BOARD_LABEL[cur.board]}</div>
      <div className="text-sm text-gray-600 mt-0.5">{cur.created.name}</div>
      {cur.created.refused && <div className="mx-auto mt-2 max-w-[380px] text-xs text-amber-700">Created by CP’s Monday account, with your name on the brief — your own Monday account isn’t allowed to add tickets to this board.</div>}
      {cur.created.skipped?.length > 0 && <div className="mx-auto mt-1 max-w-[380px] text-xs text-amber-700">Monday didn’t let CP fill {cur.created.skipped.join(', ')} — it’s in the brief; the studio can set it on Monday.</div>}
      {cur.created.url && <a href={cur.created.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 mt-4 text-sm font-semibold px-4 py-2 rounded-xl text-white" style={{ background: '#0808f8' }}>Open in Monday <ExternalLink size={13} /></a>}
    </div>
  );

  /** The chat — in the page, or as the assistant panel beside the full-screen form. */
  const chatPanel = (inFull) => (
    <div className={`relative bg-white flex flex-col ${inFull ? 'h-full' : 'rounded-2xl border border-gray-200'}`} style={inFull ? undefined : { height: 'calc(100vh - 260px)', minHeight: 520 }}
      onDragOver={(e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); e.stopPropagation(); setDragOver('chat'); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false); }}
      onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setDragOver(false); addFiles(e.dataTransfer.files); }}>
      {dragOver === 'chat' && (
        <div className="absolute inset-2 z-10 rounded-2xl border-2 border-dashed border-[#0808f8] bg-[#0808f8]/5 flex flex-col items-center justify-center text-[#0808f8] pointer-events-none">
          <UploadCloud size={30} /><div className="font-semibold mt-1">Drop files to add them</div><div className="text-xs opacity-70">I’ll read them for the brief and attach them to the ticket</div>
        </div>
      )}
      <div className="px-5 py-3 border-b border-gray-100 flex items-center gap-2">
        <Sparkles size={16} className="text-[#0808f8]" />
        <span className="text-sm font-bold text-[#030b2e]">Ticket assistant</span>
        {!inFull && <span className="text-xs text-gray-400 hidden sm:inline">· one ticket or several — I’ll fill the forms</span>}
        <span className="ml-auto flex items-center gap-3">
          {messages.length > 0 && <button type="button" onClick={reset} className="text-xs font-semibold text-gray-500 hover:text-gray-800 flex items-center gap-1"><RotateCcw size={12} /> Start over</button>}
          {inFull
            ? <button type="button" onClick={() => setFullChat(false)} title="Hide the assistant" className="p-1 rounded-md text-gray-400 hover:text-gray-800 hover:bg-gray-100"><PanelLeftClose size={15} /></button>
            : share ? <button type="button" onClick={share.onChangeRequester} className="text-xs text-gray-500 hover:text-[#0808f8]" title="Change who the request is from">as <b className="text-gray-800">{share.requester?.name}</b></button> : <RequestLink />}
        </span>
      </div>
      <div ref={scroller} className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-3">
        {!messages.length && (
          <div className="m-auto max-w-lg text-center">
            <div className="text-2xl font-black text-[#030b2e] uppercase" style={{ fontFamily: '"Sofia Sans Extra Condensed", sans-serif' }}>What do you need made, {firstName || 'there'}?</div>
            <p className="text-sm text-gray-500 mt-1">Write it like you’d tell the team. Paste links (Google Docs, Dropbox, references) and add files or screenshots — I’ll read them, pick the board, fill every field and ask only if something essential is missing.</p>
            <p className="text-sm text-gray-500 mt-2"><Layers size={13} className="inline -mt-0.5 text-[#0808f8]" /> <b className="text-gray-700">Several things at once?</b> List them in one message — I’ll make a ticket for each (and ask if it isn’t clear).</p>
            <div className="flex flex-col gap-2 mt-5">
              {STARTERS.map(s => <button key={s} type="button" onClick={() => send(s)} className="text-left whitespace-pre-line text-sm px-4 py-2.5 rounded-xl border border-gray-200 hover:border-[#0808f8] hover:bg-[#0808f8]/5 text-gray-700">{s}</button>)}
            </div>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`flex flex-col gap-1.5 max-w-[85%] ${m.role === 'user' ? 'self-end items-end' : 'self-start items-start'}`}>
            <div className={`text-sm leading-relaxed px-4 py-2.5 rounded-2xl whitespace-pre-wrap ${m.role === 'user' ? 'bg-[#030b2e] text-white rounded-br-md' : m.error ? 'bg-red-50 text-red-700 rounded-bl-md' : 'bg-gray-100 text-gray-900 rounded-bl-md'}`} dir="auto">
              {m.content}
              {m.files?.length > 0 && <div className="mt-1.5 text-[11px] opacity-70 flex items-center gap-1"><Paperclip size={11} /> {m.files.join(', ')}</div>}
            </div>
            {m.batch?.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                {m.batch.map((b, j) => {
                  const live = tickets.find(t => t.id === b.id);
                  return (
                    <button key={b.id} type="button" disabled={!live} onClick={() => setActiveId(b.id)}
                      className={`inline-flex items-center gap-1.5 text-xs font-semibold pl-1 pr-2.5 py-1 rounded-full border transition-colors disabled:opacity-40 ${live && live.id === cur.id ? 'border-[#030b2e] bg-[#030b2e] text-white' : 'border-gray-200 bg-white text-gray-700 hover:border-[#0808f8]'}`}>
                      <span className="w-4 h-4 rounded-full bg-gray-100 text-gray-500 text-[9px] font-bold flex items-center justify-center">{j + 1}</span>
                      <span className="truncate max-w-[180px]">{live ? nameOf(live) : b.title}</span>
                    </button>
                  );
                })}
              </div>
            )}
            {m.choices?.length > 0 && i === lastIdx && !busy && (
              <div className="flex flex-wrap gap-1.5">
                {m.choices.map(c => (
                  <button key={c} type="button" onClick={() => send(c)}
                    className="text-xs font-semibold px-3 py-1.5 rounded-full border border-[#0808f8]/30 text-[#0808f8] bg-[#0808f8]/5 hover:bg-[#0808f8] hover:text-white transition-colors">{c}</button>
                ))}
              </div>
            )}
            {m.sources?.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {m.sources.map((s, j) => (
                  <span key={j} title={s.note || (s.type === 'link' ? s.url : s.name)}
                    className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full ${s.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
                    {s.type === 'link' ? <Link2 size={10} /> : <Paperclip size={10} />}
                    {s.ok ? 'Read' : 'Couldn’t read'} · {s.type === 'link' ? (s.title || shortUrl(s.url)).slice(0, 40) : s.name}
                  </span>
                ))}
                {/* what to do about a link CP couldn't open (2 Dec 2026: a Google Doc on another company's Google) */}
                {m.sources.filter(s => !s.ok && s.type === 'link' && s.note && /google doc|anyone with the link/i.test(s.note)).slice(0, 2).map((s, j) => (
                  <span key={`n${j}`} className="basis-full text-[11px] leading-snug text-amber-800">⚠ {s.note}</span>
                ))}
              </div>
            )}
          </div>
        ))}
        {busy && <div className="self-start bg-gray-100 text-gray-500 text-sm px-4 py-2.5 rounded-2xl rounded-bl-md flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> {busyLabel || 'Writing the ticket…'}</div>}
      </div>
      {files.length > 0 && (
        <div className="px-3 pt-3 border-t border-gray-100 flex flex-wrap gap-2">
          {files.map(f => (
            <FileChip key={f.key} f={f}
              onToggle={(k) => setFiles(fs => fs.map(x => (x.key === f.key ? { ...x, [k]: !x[k] } : x)))}
              onRemove={() => { if (f.preview) URL.revokeObjectURL(f.preview); setFiles(fs => fs.filter(x => x.key !== f.key)); }} />
          ))}
        </div>
      )}
      <form className={`p-3 flex items-end gap-2 ${files.length ? '' : 'border-t border-gray-100'}`} onSubmit={(e) => { e.preventDefault(); send(); }}>
        <input ref={fileInput} type="file" multiple className="hidden" onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
        <button type="button" onClick={() => fileInput.current?.click()} title="Add files or images (or drop / paste them)"
          className="w-11 h-11 rounded-full border border-gray-200 text-gray-500 hover:text-[#0808f8] hover:border-[#0808f8] flex items-center justify-center flex-none"><Paperclip size={17} /></button>
        <textarea value={input} onChange={e => setInput(e.target.value)} rows={2} dir="auto"
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
          onPaste={(e) => { const pasted = Array.from(e.clipboardData?.files || []); if (pasted.length) { e.preventDefault(); addFiles(pasted); } }}
          placeholder={multi ? 'Tell me what to change — name a ticket (“the NeoRoot one…”) or say “all”' : messages.length ? 'Reply, or tell me what to change…' : 'e.g. Gravité static for Meta, 3 versions, 1x1 + 4x5, Natalie, due Sunday — or list several tickets, one per line'}
          className="flex-1 resize-none text-sm px-4 py-3 rounded-2xl border border-gray-200 outline-none focus:border-[#4a55ff]" />
        <button type="submit" disabled={busy || uploading || (!input.trim() && !files.some(f => f.id && !sentFiles.current.has(f.id)))} title={uploading ? 'Waiting for uploads…' : 'Send'}
          className="w-11 h-11 rounded-full text-white flex items-center justify-center disabled:opacity-40 flex-none" style={{ background: '#0808f8' }}>{uploading ? <Loader2 size={17} className="animate-spin" /> : <Send size={17} />}</button>
      </form>
    </div>
  );

  // ── full screen layout ──
  const taskField = fields.find(f => f.key === 'task_name');
  const briefFields = fields.filter(f => f.key !== 'task_name' && f.type === 'long_text');
  const sideGroups = [
    ...FS_GROUPS.map(g => ({ title: g.title, fields: g.keys.map(k => fields.find(f => f.key === k)).filter(Boolean) })),
    { title: 'More', fields: fields.filter(f => f.key !== 'task_name' && f.type !== 'long_text' && !FS_GROUP_KEYS.has(f.key)) },
  ].filter(g => g.fields.length);
  const bigField = (f) => (
    <Field key={f.key} big id={`tcfs-${f.key}`} flash={flash === f.key} f={f} value={draft[f.key]} missing={showMissing(f.key)} onChange={setField(f.key)} />
  );
  const pct = reqCount ? Math.round(((reqCount - stillMissing.length) / reqCount) * 100) : 100;
  const taskMissing = showMissing('task_name');

  const fullScreen = full && createPortal(
    <div className="fixed inset-0 z-[92] flex flex-col bg-[#f4f5f9]" role="dialog" aria-modal="true" aria-label="Ticket — full screen"
      onDragOver={(e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); setDragOver('full'); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false); }}
      onDrop={(e) => { e.preventDefault(); setDragOver(false); addFiles(e.dataTransfer.files); }}>
      {/* top bar */}
      <header className="bg-white border-b border-gray-200 flex-none">
        <div className="px-4 sm:px-6 py-2.5 flex items-center gap-2 sm:gap-3">
          <button type="button" onClick={() => setFullChat(v => !v)} title={fullChat ? 'Hide the assistant' : 'Show the assistant — ask it to change the ticket while you look at it'}
            className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border flex-none ${fullChat ? 'border-[#030b2e] bg-[#030b2e] text-white' : 'border-gray-200 text-gray-700 hover:border-[#0808f8] hover:text-[#0808f8]'}`}>
            {fullChat ? <PanelLeftClose size={14} /> : <PanelLeftOpen size={14} />}
            <span className="hidden sm:inline">Assistant</span>
            {busy && <Loader2 size={12} className="animate-spin" />}
          </button>
          <div className="min-w-0 flex-1">
            <div className="text-[10px] font-bold uppercase tracking-[0.12em] text-gray-400 truncate">{multi ? `Ticket ${curIdx + 1} of ${tickets.length}` : (share ? 'Request' : 'New ticket')} · {BOARD_LABEL[board]}</div>
            <div className="text-[15px] font-bold text-[#030b2e] truncate leading-tight" dir="auto">{nameOf(cur)}</div>
          </div>
          {!cur.created && boardSwitch('compact hidden md:flex flex-none')}
          {!cur.created && reqCount > 0 && (
            <div className="hidden lg:flex items-center gap-2 text-xs text-gray-500 flex-none" title={stillMissing.length ? `Still needed: ${stillMissing.map(label).join(', ')}` : 'Every required field is filled'}>
              <div className="w-24 h-1.5 rounded-full bg-gray-100 overflow-hidden">
                <div className={`h-full rounded-full transition-all ${stillMissing.length ? 'bg-amber-400' : 'bg-emerald-500'}`} style={{ width: `${pct}%` }} />
              </div>
              <span><b className="text-gray-800 tabular-nums">{reqCount - stillMissing.length}/{reqCount}</b> required</span>
            </div>
          )}
          {!multi ? (
            <span className="hidden sm:flex items-center gap-0.5 flex-none">
              <button type="button" onClick={splitWithAI} disabled={busy || !messages.length} title="Ask the assistant to split this request into separate tickets"
                className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-2 rounded-lg text-gray-500 hover:text-[#0808f8] hover:bg-[#0808f8]/5 disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-gray-500"><Scissors size={13} /> <span className="hidden xl:inline">Split</span></button>
              <button type="button" onClick={() => addTicket()} title="Add another ticket by hand"
                className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-2 rounded-lg text-gray-500 hover:text-[#0808f8] hover:bg-[#0808f8]/5"><Plus size={13} /> <span className="hidden xl:inline">Add ticket</span></button>
            </span>
          ) : !cur.created && (
            <span className="flex items-center gap-0.5 flex-none">
              <button type="button" onClick={() => addTicket(true)} title="Duplicate this ticket" className="p-2 rounded-lg text-gray-400 hover:text-gray-800 hover:bg-gray-100"><Copy size={14} /></button>
              {open.length > 1 && <button type="button" onClick={() => removeTicket(cur)} title="Remove this ticket" className="p-2 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50"><Trash2 size={14} /></button>}
            </span>
          )}
          <button type="button" onClick={() => setFull(false)} title="Exit full screen (Esc)"
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-xl border border-gray-200 text-gray-700 hover:bg-gray-50 flex-none">
            <Minimize2 size={14} /> <span className="hidden sm:inline">Exit full screen</span>
            <kbd className="hidden lg:inline text-[10px] font-mono font-semibold px-1 rounded bg-gray-100 text-gray-500">Esc</kbd>
          </button>
        </div>
        {multi && <div className="px-4 sm:px-6 border-t border-gray-100">{tabsRow('pt-2.5 pb-2.5 max-sm:flex-nowrap max-sm:overflow-x-auto')}</div>}
        {!cur.created && <div className="md:hidden px-4 pb-2.5">{boardSwitch('')}</div>}
      </header>

      {/* assistant + form */}
      <div className="flex-1 min-h-0 flex">
        {fullChat && <aside className="w-full md:w-[380px] xl:w-[420px] flex-none border-r border-gray-200 min-h-0">{chatPanel(true)}</aside>}
        <main ref={fsScroll} className={`flex-1 min-w-0 overflow-y-auto ${fullChat ? 'hidden md:block' : ''}`}>
          <div className={`mx-auto px-4 sm:px-6 py-5 sm:py-7 ${fullChat ? 'max-w-[1180px]' : 'max-w-[1320px]'}`}>
            {cur.created ? <div className="bg-white rounded-2xl border border-gray-200 flex">{createdCard}</div> : (
              <>
                {(cur.status !== 'idle' || (multi && cur.note && stillMissing.length > 0)) && <div className="flex flex-col gap-2 mb-4">{banners}</div>}
                <div className={`grid gap-5 items-start ${fullChat ? 'xl:grid-cols-[minmax(0,1fr)_360px] 2xl:grid-cols-[minmax(0,1fr)_420px]' : 'lg:grid-cols-[minmax(0,1fr)_390px] xl:grid-cols-[minmax(0,1fr)_440px]'} ${cur.status === 'writing' ? 'opacity-50 pointer-events-none' : ''}`}>
                  {/* the brief */}
                  <section className="bg-white rounded-2xl border border-gray-200 p-5 sm:p-8 flex flex-col gap-6 min-w-0">
                    {taskField && (
                      <div id="tcfs-task_name" className={`rounded-xl transition-shadow duration-300 ${flash === 'task_name' ? 'ring-2 ring-amber-400 ring-offset-4' : ''}`}>
                        <label htmlFor="tcfs-task-input" className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">
                          {taskField.label}{taskField.required && <span className="text-red-500">*</span>}
                          {taskMissing && <span className="normal-case tracking-normal text-[10px] font-semibold px-1.5 py-px rounded bg-amber-100 text-amber-800">Needed</span>}
                        </label>
                        {/* a title that wraps (long names stay readable); Enter doesn't add a line — a Monday name is one line */}
                        <AutoTextarea id="tcfs-task-input" minRows={1} value={draft.task_name || ''} dir="auto"
                          onChange={e => setField('task_name')(e.target.value.replace(/\s*\n+\s*/g, ' '))}
                          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.preventDefault(); }}
                          placeholder="What’s being made — e.g. Gravité static, BF sale"
                          className={`w-full text-[24px] sm:text-[30px] leading-tight font-bold text-[#030b2e] placeholder:text-gray-300 placeholder:font-semibold bg-transparent outline-none border-b-2 pb-2 transition-colors ${taskMissing ? 'border-amber-400' : 'border-gray-100 focus:border-[#4a55ff]'}`} />
                        <div className="mt-2 text-xs text-gray-500 truncate" title={itemName(draft)}>Monday name: <b className="text-gray-800">{itemName(draft) || '—'}</b></div>
                      </div>
                    )}
                    {briefFields.map(bigField)}
                    {!briefFields.length && <div className="text-sm text-gray-400">This board has no brief fields.</div>}
                  </section>

                  {/* the details */}
                  <div className="flex flex-col gap-4 min-w-0">
                    {sideGroups.map(g => {
                      const need = g.fields.filter(f => stillMissing.includes(f.key)).length;
                      return (
                        <section key={g.title} className="bg-white rounded-2xl border border-gray-200 p-5">
                          <h3 className="flex items-center justify-between text-[13px] font-bold text-[#030b2e] mb-4">
                            {g.title}
                            {need > 0 && <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">{need} needed</span>}
                          </h3>
                          {/* two fields a row where the card is wide enough to keep product names readable; one when the assistant takes the room */}
                          <div className={`grid grid-cols-1 gap-x-3 gap-y-4 ${fullChat ? '' : 'sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2'}`}>
                            {g.fields.map(f => <div key={f.key} className={`min-w-0 ${wideField(f) && !fullChat ? 'sm:col-span-2 lg:col-span-1 xl:col-span-2' : ''}`}>{bigField(f)}</div>)}
                          </div>
                        </section>
                      );
                    })}
                    <section className="bg-white rounded-2xl border border-gray-200 p-5">
                      <h3 className="flex items-center justify-between text-[13px] font-bold text-[#030b2e] mb-3">
                        Files
                        <button type="button" onClick={() => fileInput.current?.click()} className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-gray-200 text-gray-600 hover:border-[#0808f8] hover:text-[#0808f8]"><Paperclip size={12} /> Add files</button>
                      </h3>
                      {files.length > 0 ? (
                        <div className="flex flex-col gap-2">
                          {files.map(f => (
                            <FileChip key={f.key} f={f}
                              onToggle={(k) => setFiles(fs => fs.map(x => (x.key === f.key ? { ...x, [k]: !x[k] } : x)))}
                              onRemove={() => { if (f.preview) URL.revokeObjectURL(f.preview); setFiles(fs => fs.filter(x => x.key !== f.key)); }} />
                          ))}
                          {multi && ticketFiles && (
                            <div className="mt-2 pt-3 border-t border-gray-100">
                              <div className="text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1.5">On this ticket</div>
                              {ticketFiles}
                            </div>
                          )}
                        </div>
                      ) : (
                        <button type="button" onClick={() => fileInput.current?.click()}
                          className="w-full rounded-xl border-2 border-dashed border-gray-200 hover:border-[#0808f8] hover:bg-[#0808f8]/5 text-gray-400 hover:text-[#0808f8] py-6 flex flex-col items-center gap-1 transition-colors">
                          <UploadCloud size={22} />
                          <span className="text-xs font-semibold">Drop files anywhere on this screen, or click</span>
                          <span className="text-[11px] opacity-80">References, scripts, screenshots — read for the brief and attached</span>
                        </button>
                      )}
                    </section>
                  </div>
                </div>
              </>
            )}
          </div>
        </main>
      </div>

      {/* bottom bar: what's still needed (click → jump there) + submit */}
      <footer className="bg-white border-t border-gray-200 flex-none px-4 sm:px-6 py-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex-1 min-w-[220px] flex flex-wrap items-center gap-1.5 text-xs text-gray-500">
            {cur.created ? <span className="flex items-center gap-1 font-semibold text-emerald-700"><CheckCircle2 size={14} /> Created on Monday</span>
              : cur.status === 'writing' ? <span className="flex items-center gap-1.5"><Loader2 size={13} className="animate-spin" /> Writing this ticket…</span>
                : stillMissing.length ? (
                  <>
                    <span className="font-semibold text-amber-800 mr-0.5">Still needed:</span>
                    {stillMissing.map(k => (
                      <button key={k} type="button" onClick={() => jumpTo(k)} title="Go to this field"
                        className="px-2.5 py-1 rounded-full border border-amber-200 bg-amber-50 text-amber-900 font-semibold hover:bg-amber-100">{label(k)}</button>
                    ))}
                  </>
                ) : <span className="flex items-center gap-1 font-semibold text-emerald-700"><CheckCircle2 size={14} /> Ready — review and submit</span>}
            {multi && <span className="text-gray-400 ml-1">· {openReady.length} of {open.length} tickets ready{writingCount ? ` · writing ${writingCount}…` : ''}</span>}
          </div>
          <div className="flex items-center gap-2 ml-auto">{submitButtons}</div>
        </div>
        {error && <div className="mt-2 px-3 py-2 rounded-xl bg-red-50 text-red-700 text-xs">{error}</div>}
      </footer>

      {dragOver === 'full' && (
        <div className="absolute inset-3 z-10 rounded-3xl border-2 border-dashed border-[#0808f8] bg-[#0808f8]/5 backdrop-blur-[1px] flex flex-col items-center justify-center text-[#0808f8] pointer-events-none">
          <UploadCloud size={36} /><div className="font-semibold mt-1">Drop files to add them</div><div className="text-xs opacity-70">Read for the brief and attached to {multi ? 'the tickets' : 'the ticket'}</div>
        </div>
      )}
    </div>, document.body);

  return (
    <div className="grid lg:grid-cols-[minmax(0,1fr)_460px] gap-5 items-start">
      {/* Chat (in the assistant panel instead while full screen shows it) */}
      {full && fullChat
        ? <div className="bg-white rounded-2xl border border-gray-200" style={{ height: 'calc(100vh - 260px)', minHeight: 520 }} />
        : chatPanel(false)}

      {/* Form */}
      <div className="bg-white rounded-2xl border border-gray-200 flex flex-col" style={{ maxHeight: 'calc(100vh - 260px)', minHeight: 520 }}>
        <div className="px-5 py-3 border-b border-gray-100">
          <div className={`flex items-center justify-between gap-2 ${multi ? 'mb-1' : 'mb-2.5'}`}>
            <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">{multi ? `${tickets.length} tickets` : '1 ticket'}</span>
            <span className="flex items-center gap-1">
              {!multi && (
                <>
                  <button type="button" onClick={splitWithAI} disabled={busy || !messages.length} title="Ask the assistant to split this request into separate tickets"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded-lg text-gray-500 hover:text-[#0808f8] hover:bg-[#0808f8]/5 disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-gray-500"><Scissors size={12} /> Split into tickets</button>
                  <button type="button" onClick={() => addTicket()} title="Add another ticket by hand"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded-lg text-gray-500 hover:text-[#0808f8] hover:bg-[#0808f8]/5"><Plus size={12} /> Add ticket</button>
                </>
              )}
              <button type="button" onClick={() => setFull(true)} title="Open the ticket in full screen — every field big, the brief at full length"
                className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded-lg border border-gray-200 text-gray-600 hover:border-[#0808f8] hover:text-[#0808f8] hover:bg-[#0808f8]/5"><Maximize2 size={12} /> Full screen</button>
            </span>
          </div>
          {multi && tabsRow('pt-1.5 pb-2.5 mb-1')}
          {!cur.created && boardSwitch('')}
          <div className="mt-3 flex items-center gap-2 text-xs text-gray-500 min-h-[18px]">
            {(draft.product || draft.task_name) && <span className="truncate">Monday name: <b className="text-gray-900">{itemName(draft) || '—'}</b></span>}
            {multi && !cur.created && (
              <span className="ml-auto flex items-center gap-0.5 flex-none">
                <button type="button" onClick={() => addTicket(true)} title="Duplicate this ticket" className="p-1 rounded-md text-gray-400 hover:text-gray-800 hover:bg-gray-100"><Copy size={13} /></button>
                {open.length > 1 && <button type="button" onClick={() => removeTicket(cur)} title="Remove this ticket" className="p-1 rounded-md text-gray-400 hover:text-red-600 hover:bg-red-50"><Trash2 size={13} /></button>}
              </span>
            )}
          </div>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-3.5">
          {cur.created ? createdCard : (
            <>
              {banners}
              <div className={cur.status === 'writing' ? 'opacity-50 pointer-events-none flex flex-col gap-3.5' : 'flex flex-col gap-3.5'}>
                {fields.map(f => (
                  <Field key={f.key} f={f} value={draft[f.key]} missing={showMissing(f.key)} onChange={setField(f.key)} />
                ))}
              </div>
              <div>
                <span className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">Files for {multi ? 'this ticket' : 'the ticket'}</span>
                {ticketFiles || <div className="text-xs text-gray-400">None — add files with <Paperclip size={11} className="inline" /> in the chat (or drop / paste them there).</div>}
              </div>
            </>
          )}
        </div>
        <div className="px-5 py-3 border-t border-gray-100 flex items-center gap-2">
          <span className="text-xs text-gray-500 flex-1 min-w-0">{footer}</span>
          {submitButtons}
        </div>
        {error && !full && <div className="mx-5 mb-3 px-3 py-2 rounded-xl bg-red-50 text-red-700 text-xs">{error}</div>}
      </div>

      {fullScreen}

      {!share && form.recent?.length > 0 && (
        <div className="lg:col-span-2 bg-white rounded-2xl border border-gray-200 px-5 py-3">
          <div className="text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-2">Recently created here</div>
          <div className="flex flex-col gap-1">
            {form.recent.map(t => (
              <a key={t.item_id} href={t.item_url || '#'} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-xs text-gray-700 hover:text-[#0808f8]">
                <span className="w-14 text-gray-400">{t.board === 'video' ? 'Video' : 'Design'}</span>
                <span className="truncate flex-1">{t.name}</span>
                <span className="text-gray-400">{t.created_by_name} · {new Date(t.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>
              </a>
            ))}
          </div>
        </div>
      )}

      {confirm && toSubmit.length > 0 && createPortal(
        <div className="fixed inset-0 z-[94] flex items-center justify-center p-4" style={{ background: 'rgba(3,11,46,.5)' }} onClick={() => !submitting && setConfirm(false)}>
          <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl p-6" onClick={e => e.stopPropagation()}>
            {toSubmit.length === 1 ? (() => {
              const t = toSubmit[0];
              const tf = fieldsOf(t.board);
              const att = files.filter(f => filesFor(t, 'attach').includes(f.id));
              return (
                <>
                  <div className="text-lg font-bold text-[#030b2e]">{share ? 'Send this to the studio?' : 'Create this ticket on Monday?'}</div>
                  <div className="text-sm text-gray-500 mt-1">{BOARD_LABEL[t.board]} → Form Requests{share ? ` · requested by ${share.requester?.name}` : ''}</div>
                  <div className="mt-4 rounded-xl bg-gray-50 p-4 text-sm flex flex-col gap-1.5 max-h-[50vh] overflow-y-auto">
                    <div className="font-bold text-gray-900">{itemName(t.draft)}</div>
                    {tf.filter(f => !['task_name'].includes(f.key)).map(f => {
                      const v = t.draft[f.key];
                      const txt = Array.isArray(v) ? v.join(', ') : v;
                      return txt ? <div key={f.key} className="text-gray-700"><span className="text-gray-400">{f.label}:</span> <span className="whitespace-pre-wrap">{f.type === 'long_text' && txt.length > 220 ? `${txt.slice(0, 220)}…` : txt}</span></div> : null;
                    })}
                  </div>
                  {att.length > 0 && <div className="mt-3 text-xs text-gray-600 flex items-start gap-1.5"><Paperclip size={13} className="mt-0.5 flex-none" /> Attached to the brief: {att.map(f => f.name).join(', ')}</div>}
                </>
              );
            })() : (
              <>
                <div className="text-lg font-bold text-[#030b2e]">{share ? `Send these ${toSubmit.length} to the studio?` : `Create these ${toSubmit.length} tickets on Monday?`}</div>
                <div className="text-sm text-gray-500 mt-1">Each lands in Form Requests on its board, with its own brief{share ? ` · requested by ${share.requester?.name}` : ''}</div>
                <div className="mt-4 flex flex-col gap-2 max-h-[52vh] overflow-y-auto">
                  {toSubmit.map((t) => {
                    const n = filesFor(t, 'attach').length;
                    const c = String(t.draft.concept || '').replace(/\s+/g, ' ').trim();
                    return (
                      <div key={t.id} className="rounded-xl bg-gray-50 px-4 py-3 text-sm flex gap-3">
                        <span className="w-6 h-6 rounded-lg bg-white border border-gray-200 text-[11px] font-bold text-gray-500 flex items-center justify-center flex-none mt-0.5">{tickets.indexOf(t) + 1}</span>
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-gray-900 truncate" title={itemName(t.draft)}>{itemName(t.draft)}</div>
                          <div className="text-[11px] text-gray-400 mt-0.5">{BOARD_LABEL[t.board]}{t.draft.deadline ? ` · due ${t.draft.deadline}` : ''}{!share && t.draft.assignee?.length ? ` · ${t.draft.assignee.join(', ')}` : ''}{n ? ` · ${n} file${n === 1 ? '' : 's'}` : ''}</div>
                          {c && <div className="text-xs text-gray-600 mt-1 line-clamp-2">{c}</div>}
                        </div>
                        <span className="flex-none mt-1">
                          {t.status === 'submitting' ? <Loader2 size={15} className="animate-spin text-[#0808f8]" /> : t.created ? <CheckCircle2 size={15} className="text-emerald-500" /> : t.status === 'error' ? <AlertTriangle size={15} className="text-red-500" /> : null}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
            <div className="flex justify-end gap-2 mt-5">
              <button type="button" disabled={submitting} onClick={() => setConfirm(false)} className="text-sm font-semibold px-4 py-2.5 rounded-xl text-gray-600 hover:bg-gray-100">Keep editing</button>
              <button type="button" disabled={submitting} onClick={() => submitList(toSubmit)} className="text-sm font-semibold px-5 py-2.5 rounded-xl text-white flex items-center gap-2" style={{ background: '#0808f8' }}>
                {submitting && <Loader2 size={14} className="animate-spin" />}
                {toSubmit.length === 1 ? 'Yes, create it' : submitting ? `Creating ${toSubmit.filter(t => t.created).length + 1} of ${toSubmit.length}…` : `Yes, create all ${toSubmit.length}`}
              </button>
            </div>
          </div>
        </div>, document.body)}
    </div>
  );
}
