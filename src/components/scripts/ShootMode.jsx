import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Clapperboard, Loader2, RefreshCw, Wand2, Lock, LockOpen, ChevronUp, ChevronDown, Pencil, Printer, Download,
  LayoutGrid, ListOrdered, AlertTriangle, X, Check, Film, Users, Package, Smartphone, CheckCircle2, Images,
} from 'lucide-react';
import EnginePicker from '../swipe/EnginePicker';
import FramePins from './comments/FramePins';
import ShootRefs from './ShootRefs';
import { scriptEngineApi, scriptsCall, readChoice, writeChoice } from '../../lib/scriptEngines';
import { toast } from '../../lib/toast';

// Shoot Mode (Tomer, 1 Dec 2026): the script broken into the shots you'll film, a storyboard frame per shot, and a shot
// list in shooting order for the shoot day. Runs on its own for new scripts; existing scripts turn it on with one click.

const SIZE = { EWS: 'Extreme wide', WS: 'Wide', MWS: 'Medium wide', MS: 'Medium', MCU: 'Medium close-up', CU: 'Close-up', ECU: 'Extreme close-up', INSERT: 'Insert' };
const SIZES = Object.keys(SIZE);
const ANGLES = ['eye level', 'low angle', 'high angle', 'top down', 'over the shoulder', 'POV', 'dutch angle'];
const MOVES = ['static', 'push in', 'pull out', 'pan left', 'pan right', 'tilt up', 'tilt down', 'track left', 'track right', 'handheld', 'gimbal follow', 'crane up', 'crane down', 'orbit', 'zoom in', 'zoom out'];
const secs = (n) => (n >= 60 ? `${Math.floor(n / 60)}:${String(Math.round(n % 60)).padStart(2, '0')}` : `${Math.round(n * 10) / 10}s`);
const plain = (h) => String(h || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

/** The camera move as an arrow over the frame (never baked into the picture). */
function MoveArrow({ move }) {
  if (!move || move === 'static') return null;
  const s = { stroke: '#fff', strokeWidth: 2.2, fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' };
  const halo = { ...s, stroke: 'rgba(0,0,0,.45)', strokeWidth: 4.5 };
  const both = (d) => <><path d={d} {...halo} /><path d={d} {...s} /></>;
  const arrows = {
    'push in': 'M12 10 L24 18 M24 12 L24 18 L18 18 M88 10 L76 18 M76 12 L76 18 L82 18 M12 46 L24 38 M24 44 L24 38 L18 38 M88 46 L76 38 M76 44 L76 38 L82 38',
    'zoom in': 'M12 10 L24 18 M24 12 L24 18 L18 18 M88 10 L76 18 M76 12 L76 18 L82 18 M12 46 L24 38 M24 44 L24 38 L18 38 M88 46 L76 38 M76 44 L76 38 L82 38',
    'pull out': 'M24 18 L12 10 M12 16 L12 10 L18 10 M76 18 L88 10 M88 16 L88 10 L82 10 M24 38 L12 46 M12 40 L12 46 L18 46 M76 38 L88 46 M88 40 L88 46 L82 46',
    'zoom out': 'M24 18 L12 10 M12 16 L12 10 L18 10 M76 18 L88 10 M88 16 L88 10 L82 10 M24 38 L12 46 M12 40 L12 46 L18 46 M76 38 L88 46 M88 40 L88 46 L82 46',
    'pan left': 'M70 28 L30 28 M38 21 L30 28 L38 35', 'track left': 'M70 28 L30 28 M38 21 L30 28 L38 35 M70 34 L44 34',
    'pan right': 'M30 28 L70 28 M62 21 L70 28 L62 35', 'track right': 'M30 28 L70 28 M62 21 L70 28 L62 35 M30 34 L56 34',
    'tilt up': 'M50 44 L50 12 M43 19 L50 12 L57 19', 'crane up': 'M50 44 L50 12 M43 19 L50 12 L57 19 M44 44 L56 44',
    'tilt down': 'M50 12 L50 44 M43 37 L50 44 L57 37', 'crane down': 'M50 12 L50 44 M43 37 L50 44 L57 37 M44 12 L56 12',
    orbit: 'M28 34 C28 20 72 20 72 34 M66 28 L72 34 L76 27',
    'gimbal follow': 'M26 40 L70 18 M62 17 L70 18 L67 26',
    handheld: 'M30 30 Q35 24 40 30 T50 30 T60 30 T70 30',
  };
  const d = arrows[move];
  if (!d) return null;
  return <svg viewBox="0 0 100 56" className="absolute inset-0 w-full h-full pointer-events-none" aria-hidden>{both(d)}</svg>;
}

function Chip({ children, tone = 'gray' }) {
  const tones = { gray: 'bg-gray-100 text-gray-600', dark: 'bg-black/60 text-white', indigo: 'bg-indigo-50 text-indigo-700', amber: 'bg-amber-50 text-amber-700' };
  return <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${tones[tone]}`}>{children}</span>;
}

/** One storyboard panel. */
function Panel({ shot, aspect, working, readOnly, onRedraw, onEdit, onLock, onMove, first, last, shotDone, pins }) {
  const f = shot.frame || {};
  const drawing = f.drawing || (working && !f.url && !f.error);
  return (
    <figure className="group rounded-2xl border border-gray-200/70 bg-white shadow-sm overflow-hidden flex flex-col">
      <div className="relative bg-gray-100" style={{ aspectRatio: aspect === '9:16' ? '9 / 16' : '16 / 9' }}>
        {f.url ? <img src={f.url} alt={`Shot ${shot.code}: ${shot.action}`} loading="lazy" className="absolute inset-0 w-full h-full object-cover" />
          : <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-gray-400 text-xs">
              {drawing ? <><Loader2 size={18} className="animate-spin" /> Drawing…</> : f.error ? <><AlertTriangle size={18} className="text-amber-500" /><span className="px-4 text-center">{f.error}</span></> : <><Film size={18} /> No frame yet</>}
            </div>}
        {f.url && f.drawing && <div className="absolute inset-0 bg-white/50 flex items-center justify-center"><Loader2 size={18} className="animate-spin text-gray-600" /></div>}
        <MoveArrow move={shot.move} />
        <span className="absolute top-2 left-2 rounded-lg bg-black/70 text-white text-xs font-bold px-2 py-0.5 tracking-wide">{shot.code}</span>
        <span className="absolute top-2 right-2 rounded-lg bg-black/55 text-white text-[11px] font-medium px-1.5 py-0.5">{secs(shot.duration)}</span>
        {f.locked && <span className="absolute top-9 right-2 rounded-full bg-white/90 p-1" title="Locked — kept when the script is broken down again"><Lock size={11} className="text-gray-700" /></span>}
        {f.url && pins && <FramePins overlay size="sm" togglePosition="bottom-right" comments={pins.comments || []} shotId={shot.id} sceneId={shot.scene_id} imageUrl={f.url}
          canComment={!readOnly} activeCommentId={pins.focusId} onCreate={pins.onCreate} onOpenThread={pins.onOpenThread} />}
        {shotDone && <span className="absolute top-9 left-2 rounded-lg bg-emerald-600 text-white text-[10px] font-semibold px-1.5 py-0.5 flex items-center gap-1" title="Ticked on set"><CheckCircle2 size={10} /> Shot</span>}
        {!readOnly && (
          <div className="absolute bottom-2 left-2 flex gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
            <button type="button" onClick={onRedraw} title="Redraw this frame" className="rounded-lg bg-white/95 p-1.5 shadow-sm hover:bg-white"><Wand2 size={13} /></button>
            <button type="button" onClick={onEdit} title="Edit shot" className="rounded-lg bg-white/95 p-1.5 shadow-sm hover:bg-white"><Pencil size={13} /></button>
            <button type="button" onClick={onLock} title={f.locked ? 'Unlock frame' : 'Lock frame'} className="rounded-lg bg-white/95 p-1.5 shadow-sm hover:bg-white">{f.locked ? <LockOpen size={13} /> : <Lock size={13} />}</button>
            <button type="button" disabled={first} onClick={() => onMove(-1)} title="Move earlier" className="rounded-lg bg-white/95 p-1.5 shadow-sm hover:bg-white disabled:opacity-40"><ChevronUp size={13} /></button>
            <button type="button" disabled={last} onClick={() => onMove(1)} title="Move later" className="rounded-lg bg-white/95 p-1.5 shadow-sm hover:bg-white disabled:opacity-40"><ChevronDown size={13} /></button>
          </div>
        )}
      </div>
      <figcaption className="p-3 flex flex-col gap-1.5 text-[13px]">
        <div className="flex flex-wrap gap-1"><Chip>{SIZE[shot.size] || shot.size}</Chip><Chip>{shot.angle}</Chip>{shot.move !== 'static' && <Chip tone="indigo">{shot.move}</Chip>}{shot.lens && <Chip>{shot.lens}</Chip>}{shot.product && <Chip tone="amber"><Package size={10} /> product</Chip>}</div>
        <p className="text-gray-900 font-medium leading-snug">{shot.action}</p>
        {shot.audio && <p className="text-indigo-700 italic leading-snug">“{shot.audio}”</p>}
        {shot.super && <p className="text-[11px] uppercase tracking-wide text-gray-500">Super: {shot.super}</p>}
      </figcaption>
    </figure>
  );
}

function EditShot({ shot, setups, onSave, onClose }) {
  const [s, setS] = useState({ ...shot, cast: (shot.cast || []).join(', '), props: (shot.props || []).join(', ') });
  const set = (k) => (e) => setS(x => ({ ...x, [k]: e.target.value }));
  const field = 'w-full rounded-xl border border-gray-200 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-indigo-200';
  const save = () => onSave({ ...shot, ...s, duration: Math.max(0.5, Number(s.duration) || shot.duration), cast: s.cast.split(',').map(x => x.trim()).filter(Boolean), props: s.props.split(',').map(x => x.trim()).filter(Boolean) });
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-auto p-6" onClick={e => e.stopPropagation()} onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') save(); if (e.key === 'Escape') onClose(); }}>
        <div className="flex items-center justify-between mb-4"><h3 className="text-base font-semibold text-gray-900">Shot {shot.code}</h3><button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100" aria-label="Close"><X size={16} /></button></div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-3">
          <label className="text-xs text-gray-500">Code<input className={field} value={s.code} onChange={set('code')} /></label>
          <label className="text-xs text-gray-500">Size<select className={field} value={s.size} onChange={set('size')}>{SIZES.map(k => <option key={k} value={k}>{SIZE[k]}</option>)}</select></label>
          <label className="text-xs text-gray-500">Angle<select className={field} value={s.angle} onChange={set('angle')}>{ANGLES.map(a => <option key={a}>{a}</option>)}</select></label>
          <label className="text-xs text-gray-500">Move<select className={field} value={s.move} onChange={set('move')}>{MOVES.map(m => <option key={m}>{m}</option>)}</select></label>
          <label className="text-xs text-gray-500">Lens<input className={field} value={s.lens} onChange={set('lens')} /></label>
          <label className="text-xs text-gray-500">Seconds<input className={field} type="number" step="0.5" min="0.5" value={s.duration} onChange={set('duration')} /></label>
          <label className="text-xs text-gray-500 col-span-2">Set-up<select className={field} value={s.setup} onChange={set('setup')}>{setups.map(x => <option key={x.id} value={x.id}>{x.id} · {x.location}</option>)}</select></label>
        </div>
        <label className="block text-xs text-gray-500 mb-3">Action<textarea className={field} rows={2} value={s.action} onChange={set('action')} /></label>
        <label className="block text-xs text-gray-500 mb-3">VO / dialogue over the shot<textarea className={field} rows={2} value={s.audio} onChange={set('audio')} /></label>
        <div className="grid sm:grid-cols-2 gap-3 mb-3">
          <label className="text-xs text-gray-500">On-screen text<input className={field} value={s.super} onChange={set('super')} /></label>
          <label className="text-xs text-gray-500">Cast (comma separated)<input className={field} value={s.cast} onChange={set('cast')} /></label>
          <label className="text-xs text-gray-500">Props<input className={field} value={s.props} onChange={set('props')} /></label>
          <label className="text-xs text-gray-500">Wardrobe<input className={field} value={s.wardrobe} onChange={set('wardrobe')} /></label>
        </div>
        <label className="block text-xs text-gray-500 mb-3">What the frame shows (used when it's redrawn)<textarea className={field} rows={3} value={s.frame_prompt} onChange={set('frame_prompt')} /></label>
        <label className="block text-xs text-gray-500 mb-4">Notes (lighting, art, VFX)<input className={field} value={s.notes} onChange={set('notes')} /></label>
        <label className="flex items-center gap-2 text-sm text-gray-700 mb-5"><input type="checkbox" checked={!!s.product} onChange={e => setS(x => ({ ...x, product: e.target.checked }))} className="accent-indigo-600" /> The product is in this shot</label>
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-gray-200 text-sm text-gray-600 hover:bg-gray-50">Cancel</button><button type="button" onClick={save} className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700">Save shot</button></div>
      </div>
    </div>
  );
}

/** A print-ready board + shot list (the browser's Save as PDF). */
function printBoard(script, shoot, scenes) {
  const esc = (t) => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const bySetup = new Map((shoot.setups || []).map(s => [s.id, s]));
  const tall = shoot.aspect === '9:16';
  const panels = scenes.map((sc, i) => {
    const shots = (shoot.shots || []).filter(s => s.scene_id === sc.id);
    if (!shots.length) return '';
    return `<h2>Scene ${i + 1}${sc.location ? ` · ${esc(plain(sc.location))}` : ''}</h2><div class="grid">${shots.map(s => `<div class="p"><div class="f">${s.frame?.url ? `<img src="${esc(s.frame.url)}">` : ''}<b>${esc(s.code)}</b></div><div class="m">${esc(SIZE[s.size] || s.size)} · ${esc(s.angle)}${s.move !== 'static' ? ` · ${esc(s.move)}` : ''}${s.lens ? ` · ${esc(s.lens)}` : ''} · ${esc(secs(s.duration))}</div><div class="a">${esc(s.action)}</div>${s.audio ? `<div class="v">“${esc(s.audio)}”</div>` : ''}${s.super ? `<div class="s">SUPER: ${esc(s.super)}</div>` : ''}</div>`).join('')}</div>`;
  }).join('');
  const list = (shoot.setups || []).map(st => {
    const shots = (shoot.shots || []).filter(s => s.setup === st.id);
    if (!shots.length) return '';
    return `<h3>Set-up ${esc(st.id)} · ${esc(st.location)} <span>~${st.minutes} min</span></h3><p class="d">${esc(st.description)}</p><table><tr><th>Shot</th><th>Size / angle / move</th><th>Action</th><th>Cast</th><th>Props / wardrobe</th><th>Sec</th></tr>${shots.map(s => `<tr><td><b>${esc(s.code)}</b></td><td>${esc(SIZE[s.size] || s.size)}, ${esc(s.angle)}${s.move !== 'static' ? `, ${esc(s.move)}` : ''}${s.lens ? `, ${esc(s.lens)}` : ''}</td><td>${esc(s.action)}${s.notes ? `<br><i>${esc(s.notes)}</i>` : ''}</td><td>${esc((s.cast || []).join(', '))}</td><td>${esc([...(s.props || []), s.wardrobe].filter(Boolean).join(', '))}</td><td>${esc(secs(s.duration))}</td></tr>`).join('')}</table>`;
  }).join('');
  void bySetup;
  const total = (shoot.shots || []).reduce((n, s) => n + (Number(s.duration) || 0), 0);
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(script.title)} — storyboard</title><style>
  @page { size: A4 landscape; margin: 12mm; } body { font: 11px/1.4 -apple-system, Inter, Arial, sans-serif; color: #111; }
  h1 { font-size: 20px; margin: 0 0 2px; } .sub { color: #666; margin-bottom: 14px; } h2 { font-size: 13px; margin: 14px 0 6px; border-bottom: 1px solid #ddd; padding-bottom: 3px; }
  .grid { display: grid; grid-template-columns: repeat(${tall ? 5 : 3}, 1fr); gap: 10px; } .p { break-inside: avoid; }
  .f { position: relative; aspect-ratio: ${tall ? '9/16' : '16/9'}; background: #eee; border-radius: 6px; overflow: hidden; } .f img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .f b { position: absolute; top: 4px; left: 4px; background: rgba(0,0,0,.75); color: #fff; padding: 1px 6px; border-radius: 4px; font-size: 10px; }
  .m { color: #555; font-size: 10px; margin: 4px 0 2px; } .a { font-weight: 600; } .v { color: #4338ca; font-style: italic; } .s { color: #777; font-size: 9px; text-transform: uppercase; }
  .list { break-before: page; } h3 { font-size: 13px; margin: 14px 0 2px; } h3 span { color: #777; font-weight: 400; } .d { color: #666; margin: 0 0 4px; }
  table { width: 100%; border-collapse: collapse; } th, td { border-bottom: 1px solid #e5e5e5; text-align: left; padding: 4px 6px; vertical-align: top; } th { font-size: 9px; text-transform: uppercase; color: #777; }
  </style></head><body><h1>${esc(script.title)}</h1><div class="sub">${(shoot.shots || []).length} shots · ${(shoot.setups || []).length} set-ups · ${secs(total)} · ${shoot.style === 'photo' ? 'photo-real' : 'sketch'} storyboard</div>${panels}<div class="list"><h1>Shot list — shooting order</h1>${list}</div></body></html>`;
  const w = window.open('', '_blank');
  if (!w) { toast.error('Allow pop-ups to print the storyboard'); return; }
  w.document.write(html); w.document.close();
  w.onload = () => setTimeout(() => w.print(), 300);
}

function csvList(script, shoot) {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const setups = new Map((shoot.setups || []).map(s => [s.id, s]));
  const order = (shoot.setups || []).map(s => s.id);
  const rows = [...(shoot.shots || [])].sort((a, b) => order.indexOf(a.setup) - order.indexOf(b.setup) || a.order - b.order);
  const lines = [['Set-up', 'Location', 'Shot', 'Size', 'Angle', 'Move', 'Lens', 'Action', 'VO / dialogue', 'Super', 'Cast', 'Props', 'Wardrobe', 'Seconds', 'Product', 'Notes'].map(q).join(',')];
  for (const s of rows) lines.push([s.setup, setups.get(s.setup)?.location, s.code, SIZE[s.size] || s.size, s.angle, s.move, s.lens, s.action, s.audio, s.super, (s.cast || []).join('; '), (s.props || []).join('; '), s.wardrobe, s.duration, s.product ? 'yes' : '', s.notes].map(q).join(','));
  const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${(script.title || 'script').replace(/[^\w-]+/g, '_')}_shot_list.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/**
 * script: the script ({ id, title, scenes }) · readOnly · photos(): { cast_photos, product_photos } from the editor's
 * wizard (optional) · user (for the admin-only engine refresh).
 */
export default function ShootMode({ script, readOnly = false, photos, user, pins, onShoot, onStarted }) {
  const scriptId = script?.id;
  const scenes = useMemo(() => script?.scenes || [], [script?.scenes]);
  const [shoot, setShoot] = useState(null);
  const [view, setViewState] = useState(() => { try { return localStorage.getItem('shoot_view') || 'board'; } catch { return 'board'; } });
  const setView = (v) => { setViewState(v); try { localStorage.setItem('shoot_view', v); } catch { /* */ } };
  const [choice, setChoiceState] = useState(readChoice);
  const setChoice = (c) => { setChoiceState(c); writeChoice(c); };
  const [style, setStyle] = useState('sketch');
  const [aspect, setAspect] = useState('16:9');
  const [editing, setEditing] = useState(null);
  const [redraw, setRedraw] = useState(null);   // { shot, prompt }
  const [starting, setStarting] = useState(false);
  const [showRefs, setShowRefs] = useState(false);
  const saveT = useRef(null);
  const onShootRef = useRef(onShoot);
  onShootRef.current = onShoot;
  const setRefs = (refs) => setShoot((cur) => { const next = { ...(cur || {}), refs }; onShootRef.current?.(next); return next; });

  const load = useCallback(async () => {
    if (!scriptId) return;
    try { const s = await scriptsCall(`/${scriptId}/shoot`); setShoot(s); onShootRef.current?.(s); if (s.style) setStyle(s.style); if (s.aspect) setAspect(s.aspect); }
    catch (e) { setShoot({ enabled: false, error: e.message }); }
  }, [scriptId]);
  useEffect(() => { setShoot(null); load(); }, [load]);
  const working = ['breaking', 'drawing'].includes(shoot?.status) || (shoot?.shots || []).some(s => s.frame?.drawing);
  useEffect(() => { if (!working) return undefined; const t = setInterval(load, 3000); return () => clearInterval(t); }, [working, load]);

  const save = (next) => {
    setShoot(next);
    clearTimeout(saveT.current);
    saveT.current = setTimeout(() => scriptsCall(`/${scriptId}/shoot`, { method: 'PUT', body: { shots: next.shots, setups: next.setups, style: next.style, aspect: next.aspect } }).catch(e => toast.error(e.message)), 600);
  };
  const extra = () => { try { return photos ? photos() : {}; } catch { return {}; } };
  const start = async (pick) => {
    setStarting(true);
    try { await scriptsCall(`/${scriptId}/shoot/run`, { method: 'POST', body: { draw: true, style, aspect, choice: pick || choice } }); toast.success('Breaking the script into shots — the frames follow'); await load(); onStarted?.(); }
    catch (e) { toast.error(e.message); } finally { setStarting(false); }
  };
  const drawMissing = async (pick, ids = null) => {
    try { await scriptsCall(`/${scriptId}/shoot/frames`, { method: 'POST', body: { style, aspect, choice: pick || choice, shot_ids: ids, ...extra() } }); toast.success(ids ? `Redrawing ${ids.length} frame${ids.length === 1 ? '' : 's'}` : 'Drawing the missing frames'); await load(); }
    catch (e) { toast.error(e.message); }
  };
  const redrawOne = async () => {
    const { shot, prompt } = redraw; setRedraw(null);
    try { await scriptsCall(`/${scriptId}/shoot/shots/${shot.id}/frame`, { method: 'POST', body: { prompt: prompt?.trim() && prompt.trim() !== shot.frame_prompt ? prompt.trim() : undefined, style, aspect, choice, ...extra() } }); await load(); }
    catch (e) { toast.error(e.message); }
  };

  if (!scriptId) return null;
  if (!shoot) return <div className="p-10 flex justify-center"><Loader2 size={20} className="animate-spin text-gray-400" /></div>;

  const shots = shoot.shots || [];
  const setups = shoot.setups || [];
  const status = shoot.status;
  const sceneNo = new Map(scenes.map((s, i) => [s.id, i + 1]));
  const total = shots.reduce((n, s) => n + (Number(s.duration) || 0), 0);
  const drawn = shots.filter(s => s.frame?.url).length;
  const minutes = setups.reduce((n, s) => n + (Number(s.minutes) || 0), 0);
  const est = Math.max(3, Math.round(scenes.length * 2.6));

  // ── not on yet (existing scripts: "a button to click to enable") ──
  if (!shoot.enabled && !shots.length && status !== 'breaking') {
    return (
      <div className="p-4 md:p-8">
        <div className="max-w-3xl mx-auto rounded-3xl border border-gray-200/70 bg-white shadow-sm p-8">
          <div className="flex items-center gap-3 mb-3"><span className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center"><Clapperboard size={22} /></span><div><h2 className="text-xl font-semibold tracking-tight text-gray-900">Draw the storyboard</h2><p className="text-sm text-gray-500">Shoot Mode — the script as the shots you'll film, a frame for each.</p></div></div>
          <ul className="text-sm text-gray-600 space-y-1.5 my-5">
            <li>• Claude breaks every scene into camera shots — size, angle, movement, lens, action, VO and timing.</li>
            <li>• Each shot gets a frame, with the same people throughout and the real product where it's in shot. The frames also fill the Scenes view.</li>
            <li>• A shot list in shooting order, grouped by set-up, with cast, props and wardrobe — ready for the shoot day.</li>
          </ul>
          {!scenes.length ? <p className="text-sm text-amber-700 bg-amber-50 rounded-xl px-4 py-3">Add some scenes first — Shoot Mode breaks the scenes into shots.</p> : readOnly ? null : (
            <div className="flex flex-col gap-3">
              <div>
                <p className="text-sm font-medium text-gray-800 mb-2">How should the frames look?</p>
                <div className="grid grid-cols-2 gap-2 max-w-md">
                  {[['sketch', 'Drawn', 'Pencil storyboard sketches — fast to read, clearly a plan.'], ['photo', 'Photo-real', 'Looks like stills from the finished ad.']].map(([k, l, d]) => (
                    <button key={k} type="button" onClick={() => setStyle(k)} aria-pressed={style === k}
                      className={`text-left rounded-2xl border px-3.5 py-2.5 transition-colors ${style === k ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-200 bg-white text-gray-700 hover:border-gray-300'}`}>
                      <span className="block text-sm font-semibold">{l}</span><span className={`block text-[11.5px] leading-snug ${style === k ? 'text-white/70' : 'text-gray-500'}`}>{d}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-gray-500">Shape:</span>
                {['16:9', '9:16'].map(k => <button key={k} type="button" onClick={() => setAspect(k)} className={`px-3 py-1.5 rounded-full border text-xs font-medium ${aspect === k ? 'bg-gray-900 text-white border-gray-900' : 'bg-white border-gray-200 text-gray-600 hover:border-gray-300'}`}>{k}</button>)}
              </div>
              <div>
                <p className="text-sm font-medium text-gray-800 mb-1">References <span className="font-normal text-gray-400">— optional</span></p>
                <p className="text-xs text-gray-500 mb-2">Add the product, the people and a look, and every frame follows them. Saved with the script for the whole team.</p>
                <ShootRefs compact scriptId={scriptId} refs={shoot.refs} onChange={setRefs} />
              </div>
              <EnginePicker api={scriptEngineApi} value={choice} onChange={setChoice} count={est} goLabel="Draw the storyboard" busy={starting} onGo={(pick) => start(pick)}
                admin={user?.role === 'Admin' || user?.role === 'Super Admin'} notify={(m, bad) => (bad ? toast.error(m) : toast.info(m))} sizeNote="Live from Higgsfield. The price is for about one frame per shot." />
              <p className="text-xs text-gray-400">About {est} shots for {scenes.length} scenes — the price is an estimate. New scripts turn this on by themselves.</p>
            </div>
          )}
          {shoot.error && <p className="mt-4 text-xs text-rose-600">{shoot.error}</p>}
        </div>
      </div>
    );
  }

  const moveShot = (shot, dir) => {
    const list = [...shots]; const i = list.findIndex(s => s.id === shot.id); const j = i + dir;
    if (j < 0 || j >= list.length || list[j].scene_id !== shot.scene_id) return;
    [list[i], list[j]] = [list[j], list[i]];
    save({ ...shoot, shots: list.map((s, k) => ({ ...s, order: k })) });
  };
  const toggleLock = (shot) => save({ ...shoot, shots: shots.map(s => (s.id === shot.id ? { ...s, frame: { ...(s.frame || {}), locked: !s.frame?.locked } } : s)) });
  const setStyleSaved = (k) => { setStyle(k); save({ ...shoot, style: k }); };
  const setAspectSaved = (k) => { setAspect(k); save({ ...shoot, aspect: k }); };

  return (
    <div className="p-4 md:p-6 flex flex-col gap-4">
      {/* header */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-0.5 bg-gray-100 rounded-xl p-0.5">
          {[['board', LayoutGrid, 'Frames'], ['list', ListOrdered, 'Shot list']].map(([k, Icon, l]) => <button key={k} type="button" onClick={() => setView(k)} className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${view === k ? 'bg-white shadow-sm text-gray-900' : 'text-gray-500 hover:text-gray-700'}`}><Icon size={13} /> {l}</button>)}
        </div>
        <div className="text-xs text-gray-500 flex flex-wrap items-center gap-x-3 gap-y-1">
          <span><b className="text-gray-800">{shots.length}</b> shots</span><span><b className="text-gray-800">{setups.length}</b> set-ups</span><span><b className="text-gray-800">{secs(total)}</b> on screen</span>{minutes > 0 && <span>~<b className="text-gray-800">{Math.round(minutes / 6) / 10}h</b> to shoot</span>}<span>{drawn}/{shots.length} frames</span>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {!readOnly && <div className="flex items-center gap-0.5 bg-gray-100 rounded-xl p-0.5" title="How new frames look — redraw a frame to change an existing one">{[['sketch', 'Drawn'], ['photo', 'Photo-real']].map(([k, l]) => <button key={k} type="button" onClick={() => setStyleSaved(k)} aria-pressed={style === k} className={`px-2.5 py-1.5 rounded-lg text-xs font-medium ${style === k ? 'bg-white shadow-sm text-gray-900' : 'text-gray-500'}`}>{l}</button>)}</div>}
          <button type="button" onClick={() => setShowRefs(v => !v)} aria-expanded={showRefs} title="Product photos, people and a look for the frames"
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium ${showRefs ? 'border-indigo-300 bg-indigo-50 text-indigo-700' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'}`}>
            <Images size={13} /> References{(() => { const n = ['product', 'people', 'look'].reduce((k, x) => k + (shoot.refs?.[x]?.length || 0), 0); return n ? ` · ${n}` : ''; })()}
          </button>
          {!readOnly && <div className="flex items-center gap-0.5 bg-gray-100 rounded-xl p-0.5">{['16:9', '9:16'].map(k => <button key={k} type="button" onClick={() => setAspectSaved(k)} className={`px-2.5 py-1.5 rounded-lg text-xs font-medium ${aspect === k ? 'bg-white shadow-sm text-gray-900' : 'text-gray-500'}`}>{k}</button>)}</div>}
          <a href={`/scripts/${scriptId}/set`} target="_blank" rel="noopener noreferrer" title="The shot list for the shoot day, on a phone — tick shots as they're filmed" className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-200 bg-white text-xs font-medium text-gray-700 hover:bg-gray-50"><Smartphone size={13} /> On set</a>
          <button type="button" onClick={() => printBoard(script, { ...shoot, aspect }, scenes)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-200 bg-white text-xs font-medium text-gray-700 hover:bg-gray-50"><Printer size={13} /> PDF</button>
          <button type="button" onClick={() => csvList(script, shoot)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-200 bg-white text-xs font-medium text-gray-700 hover:bg-gray-50"><Download size={13} /> CSV</button>
          {!readOnly && <button type="button" disabled={working} onClick={() => { if (window.confirm('Break the script into shots again? Unlocked frames are redrawn; locked frames are kept when their shot comes back.')) start(); }} className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-200 bg-white text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"><RefreshCw size={13} /> Re-break</button>}
        </div>
      </div>

      {showRefs && (
        <div className="rounded-2xl bg-gray-50 p-3 ring-1 ring-inset ring-gray-200/70">
          <ShootRefs compact scriptId={scriptId} refs={shoot.refs} onChange={setRefs} readOnly={readOnly} castNames={(shoot.cast || []).map(c => c.name).filter(Boolean)} product={shoot.product || ''} />
          <p className="mt-2 text-[11px] text-gray-500">New and redrawn frames use these. To update frames already drawn, redraw them (or Re-break).</p>
        </div>
      )}

      {/* status */}
      {(working || shoot.step || shoot.stale || status === 'failed') && (
        <div className={`rounded-2xl px-4 py-3 text-sm flex items-start gap-3 ${status === 'failed' ? 'bg-rose-50 text-rose-700' : shoot.stale && !working ? 'bg-amber-50 text-amber-800' : 'bg-indigo-50 text-indigo-800'}`}>
          {working ? <Loader2 size={16} className="animate-spin mt-0.5 flex-none" /> : <AlertTriangle size={16} className="mt-0.5 flex-none" />}
          <div className="flex-1">
            <div>{status === 'failed' ? `The breakdown failed: ${shoot.error || 'try again'}` : shoot.step || (shoot.stale ? 'The script changed since this breakdown.' : '')}</div>
            {shoot.progress?.total > 0 && working && <div className="mt-2 h-1.5 rounded-full bg-white/70 overflow-hidden"><div className="h-full bg-indigo-500 transition-all" style={{ width: `${Math.round((shoot.progress.done / shoot.progress.total) * 100)}%` }} /></div>}
          </div>
          {!working && !readOnly && shoot.stale && <button type="button" onClick={() => start()} className="px-3 py-1 rounded-lg bg-white text-xs font-semibold">Re-break</button>}
          {!working && !readOnly && drawn < shots.length && !shoot.stale && status !== 'failed' && <button type="button" onClick={() => drawMissing()} className="px-3 py-1 rounded-lg bg-white text-xs font-semibold">Draw frames</button>}
        </div>
      )}

      {!readOnly && shots.length > 0 && drawn < shots.length && !working && (
        <EnginePicker compact api={scriptEngineApi} value={choice} onChange={setChoice} count={shots.length - drawn} goLabel={`Draw ${shots.length - drawn} frame${shots.length - drawn === 1 ? '' : 's'}`} onGo={(pick) => drawMissing(pick)}
          admin={user?.role === 'Admin' || user?.role === 'Super Admin'} notify={(m, bad) => (bad ? toast.error(m) : toast.info(m))} sizeNote="Live from Higgsfield. Prices are per frame." />
      )}

      {status === 'breaking' && !shots.length && (
        <div className={`grid gap-4 ${aspect === '9:16' ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5' : 'sm:grid-cols-2 lg:grid-cols-3'}`}>
          {Array.from({ length: 6 }).map((_, i) => <div key={i} className="rounded-2xl border border-gray-200/70 bg-white overflow-hidden animate-pulse"><div className="bg-gray-100" style={{ aspectRatio: aspect === '9:16' ? '9/16' : '16/9' }} /><div className="p-3 space-y-2"><div className="h-3 bg-gray-100 rounded w-1/2" /><div className="h-3 bg-gray-100 rounded" /></div></div>)}
        </div>
      )}

      {/* the board, scene by scene */}
      {view === 'board' && shots.length > 0 && scenes.map((sc) => {
        const list = shots.filter(s => s.scene_id === sc.id);
        if (!list.length) return null;
        const len = list.reduce((n, s) => n + (Number(s.duration) || 0), 0);
        return (
          <section key={sc.id}>
            <div className="flex items-baseline gap-2 mb-2"><h3 className="text-sm font-semibold text-gray-900">Scene {sceneNo.get(sc.id)}</h3>{plain(sc.location) && <span className="text-xs uppercase tracking-wide text-gray-500">{plain(sc.location)}</span>}<span className="text-xs text-gray-400">{list.length} shot{list.length === 1 ? '' : 's'} · {secs(len)}</span></div>
            <div className={`grid gap-4 ${aspect === '9:16' ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5' : 'sm:grid-cols-2 lg:grid-cols-3'}`}>
              {list.map((s, i) => <Panel key={s.id} shot={s} aspect={aspect} working={working} readOnly={readOnly} first={i === 0} last={i === list.length - 1} shotDone={!!shoot.set_ticks?.[s.id]?.done} pins={pins}
                onRedraw={() => setRedraw({ shot: s, prompt: s.frame_prompt })} onEdit={() => setEditing(s)} onLock={() => toggleLock(s)} onMove={(d) => moveShot(s, d)} />)}
            </div>
          </section>
        );
      })}

      {/* the shot list, in shooting order */}
      {view === 'list' && shots.length > 0 && (
        <div className="flex flex-col gap-4">
          {setups.map(st => {
            const list = shots.filter(s => s.setup === st.id);
            if (!list.length) return null;
            return (
              <section key={st.id} className="rounded-2xl border border-gray-200/70 bg-white shadow-sm overflow-hidden">
                <div className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-baseline gap-x-3 gap-y-1"><span className="text-sm font-semibold text-gray-900">Set-up {st.id} · {st.location}</span><span className="text-xs text-gray-500">{st.description}</span><span className="ml-auto text-xs text-gray-500">{list.length} shots · ~{st.minutes} min</span></div>
                <div className="overflow-x-auto">
                  <table className="w-full text-[13px]">
                    <thead><tr className="text-left text-[11px] uppercase tracking-wide text-gray-400"><th className="px-4 py-2 font-medium">Shot</th><th className="px-2 py-2 font-medium">Frame</th><th className="px-2 py-2 font-medium">Camera</th><th className="px-2 py-2 font-medium">Action</th><th className="px-2 py-2 font-medium">Cast</th><th className="px-2 py-2 font-medium">Props / wardrobe</th><th className="px-4 py-2 font-medium text-right">Sec</th></tr></thead>
                    <tbody>
                      {list.map(s => (
                        <tr key={s.id} className="border-t border-gray-100 align-top hover:bg-gray-50/60 cursor-pointer" onClick={() => !readOnly && setEditing(s)}>
                          <td className="px-4 py-2.5 font-semibold text-gray-900 whitespace-nowrap">{s.code}{s.product && <Package size={11} className="inline ml-1 text-amber-600" />}</td>
                          <td className="px-2 py-2.5"><div className="w-20 rounded-md overflow-hidden bg-gray-100" style={{ aspectRatio: aspect === '9:16' ? '9/16' : '16/9' }}>{s.frame?.url && <img src={s.frame.url} alt="" className="w-full h-full object-cover" loading="lazy" />}</div></td>
                          <td className="px-2 py-2.5 text-gray-600 whitespace-nowrap">{SIZE[s.size] || s.size}<br /><span className="text-gray-400">{s.angle}{s.move !== 'static' ? ` · ${s.move}` : ''}{s.lens ? ` · ${s.lens}` : ''}</span></td>
                          <td className="px-2 py-2.5 text-gray-800 min-w-[220px]">{s.action}{s.audio && <div className="text-indigo-700 italic">“{s.audio}”</div>}{s.notes && <div className="text-xs text-gray-400">{s.notes}</div>}</td>
                          <td className="px-2 py-2.5 text-gray-600">{(s.cast || []).join(', ') || '—'}</td>
                          <td className="px-2 py-2.5 text-gray-600">{[...(s.props || []), s.wardrobe].filter(Boolean).join(', ') || '—'}</td>
                          <td className="px-4 py-2.5 text-right text-gray-600">{secs(s.duration)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            );
          })}
          {shoot.cast?.length > 0 && (
            <section className="rounded-2xl border border-gray-200/70 bg-white shadow-sm p-4">
              <h3 className="text-sm font-semibold text-gray-900 mb-2 flex items-center gap-1.5"><Users size={14} /> Cast</h3>
              <ul className="grid sm:grid-cols-2 gap-2 text-[13px]">{shoot.cast.map(c => <li key={c.name}><b className="text-gray-900">{c.name}</b> <span className="text-gray-600">— {c.description}</span></li>)}</ul>
            </section>
          )}
        </div>
      )}

      {editing && <EditShot shot={editing} setups={setups} onClose={() => setEditing(null)} onSave={(s) => { save({ ...shoot, shots: shots.map(x => (x.id === s.id ? s : x)) }); setEditing(null); }} />}
      {redraw && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setRedraw(null)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-6" onClick={e => e.stopPropagation()}>
            <h3 className="text-base font-semibold text-gray-900 mb-1">Redraw shot {redraw.shot.code}</h3>
            <p className="text-xs text-gray-500 mb-3">Change what the frame shows, or keep it and draw it again. {style === 'photo' ? 'Photo-real' : 'Drawn'} style, with the board's references.</p>
            <textarea autoFocus rows={4} value={redraw.prompt} onChange={e => setRedraw(r => ({ ...r, prompt: e.target.value }))} onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') redrawOne(); }} className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-indigo-200 mb-4" />
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setRedraw(null)} className="px-4 py-2 rounded-xl border border-gray-200 text-sm text-gray-600">Cancel</button><button type="button" onClick={redrawOne} className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 flex items-center gap-1.5"><Check size={14} /> Redraw</button></div>
          </div>
        </div>
      )}
    </div>
  );
}
