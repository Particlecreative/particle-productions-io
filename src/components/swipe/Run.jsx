import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { motion, useMotionValue, useTransform, animate, AnimatePresence } from 'motion/react';
import { ArrowLeft, ExternalLink, Loader2, RotateCcw, Undo2, X, Check, ArrowUp, ImagePlus, Hammer, Eye, Wand2, AlertTriangle } from 'lucide-react';
import { swipeApi } from '../../lib/swipeService';
import { shown } from '../../lib/archived';
import { useSwipeNav } from './nav';
import EnginePicker from './EnginePicker';
import CloneView from './CloneView';

const KILL_REASONS = ['off-brand', 'weak hook', 'wrong product', 'seen it'];
const reduce = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** A Swipe image (needs the sign-in header, so it's fetched as a blob). */
function useAuthImage(id) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (!id) { setUrl(null); return undefined; }
    let gone = false; let made = null;
    const t = localStorage.getItem('cp_auth_token');
    fetch(`/api/swipe/images/${id}`, { headers: t ? { Authorization: `Bearer ${t}` } : {} })
      .then(r => (r.ok ? r.blob() : null)).then(b => { if (b && !gone) { made = URL.createObjectURL(b); setUrl(made); } }).catch(() => null);
    return () => { gone = true; if (made) URL.revokeObjectURL(made); };
  }, [id]);
  return url;
}

const KIND = { reference: 'Like the reference', house: 'Our own ad', competitor: 'From a competitor' };
const shortSection = (name = '') => { const parts = String(name).split('|').map(x => x.trim()).filter(Boolean); return parts.length > 2 ? parts[parts.length - 2] : parts.join(' · '); };
/** Where a card's layout comes from, in words. */
function sourceOf(card) {
  const on = card.house?.name ? ` · on our “${shortSection(card.house.name)}”` : '';
  if (card.kind === 'house') return `copied from “${shortSection(card.house?.name)}”`;
  if (card.kind === 'competitor') return `after ${card.competitor?.advertiser || 'a competitor'}’s winning ad${on}`;
  if (card.kind === 'reference') return `after the brief’s reference${on}`;
  return `${(card.archetype || '').replace(/_/g, ' ')} · ${String(card.template || '').replace(/_/g, ' ')}`;
}
/** An "our own" card's face: the copied designer ad with the new copy and photo. */
function HousePreview({ preview }) {
  const photo = useAuthImage(preview.image_id);
  return <CloneView preview={preview} photo={photo} />;
}

/** The card's 4:5 frame, drawn from the same layer list the Figma plugin draws. */
function MiniAd({ layers = [], imageId }) {
  const img = useAuthImage(imageId);
  return (
    <svg viewBox="0 0 1080 1350" className="w-full h-full block" aria-hidden>
      {layers.map((l, i) => {
        if (l.kind === 'safe') return null;
        if (l.kind === 'rect' && l.image && img) return <image key={i} href={img} x={l.x} y={l.y} width={l.w} height={l.h} preserveAspectRatio="xMidYMid slice" />;
        if (l.kind === 'rect') return (
          <g key={i}><rect x={l.x} y={l.y} width={l.w} height={l.h} rx={l.radius || 0} fill={l.fill} opacity={l.opacity ?? 1} />
            {l.label && <text x={l.x + l.w / 2} y={l.y + l.h / 2} textAnchor="middle" fontSize={Math.max(22, l.w * 0.06)} fill="#9AA0B4" fontFamily="Inter, sans-serif">{l.label}</text>}</g>
        );
        if (l.kind === 'scrim') return (
          <g key={i}><defs><linearGradient id={`scrim${i}`} x1="0" y1="0" x2="0" y2="1">{l.stops.map(([p, a], k) => <stop key={k} offset={p} stopColor={l.color} stopOpacity={a} />)}</linearGradient></defs>
            <rect x={0} y={0} width={l.w} height={l.h} fill={`url(#scrim${i})`} /></g>
        );
        if (l.kind === 'ellipse') return <ellipse key={i} cx={l.x + l.w / 2} cy={l.y + l.h / 2} rx={l.w / 2} ry={l.h / 2} fill={l.fill} />;
        if (l.kind === 'text') {
          const display = /Condensed/.test(l.font?.family || '');
          return (
            <foreignObject key={i} x={l.x} y={l.y} width={l.w} height={1350 - l.y}>
              <div style={{
                fontFamily: display ? '"Sofia Sans Extra Condensed", sans-serif' : 'Inter, "Neue Haas Grotesk", sans-serif', fontWeight: display ? 900 : 500,
                fontStyle: display ? 'italic' : 'normal', textTransform: display ? 'uppercase' : 'none', fontSize: l.size, lineHeight: display ? 0.92 : 1.25,
                color: l.color, textAlign: (l.align || 'LEFT').toLowerCase(), opacity: l.opacity ?? 1, letterSpacing: l.tracking ? `${l.tracking / 100}em` : undefined, wordBreak: 'break-word',
              }}>{l.text}</div>
            </foreignObject>
          );
        }
        return null;
      })}
    </svg>
  );
}

/** A card's finished picture, whole (9:16). */
function Picture({ id, alt, preview }) {
  const fetched = useAuthImage(preview ? null : id);
  const url = preview || fetched;   // preview: the local fixture's stand-in picture
  return url ? <img src={url} alt={alt} className="w-full h-full object-contain" draggable={false} /> : <div className="w-full h-full flex items-center justify-center"><Loader2 size={18} className="animate-spin text-white/60" /></div>;
}

/** One swipeable card: tilt with the drag, SHIP IT / KILL stamps fading in, flick up to remix. */
function SwipeCard({ c, top, index, total, onDecide, onRemix, dealt }) {
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const rotate = useTransform(x, [-300, 300], [-14, 14]);
  const ship = useTransform(x, [30, 160], [0, 1]);
  const kill = useTransform(x, [-160, -30], [1, 0]);
  const up = useTransform(y, [-160, -30], [1, 0]);
  const tilt = useMemo(() => ((c.id * 37) % 9) - 4, [c.id]);
  const flying = useRef(false);
  const fly = (dir) => {
    if (flying.current) return;
    flying.current = true;
    if (reduce()) { onDecide(dir); return; }
    const to = dir === 'ship' ? { x: 700, rotate: 18 } : dir === 'kill' ? { x: -700, rotate: -18 } : { y: -420 };
    if (to.x) animate(x, to.x, { type: 'spring', stiffness: 380, damping: 30 }).then(() => onDecide(dir));
    else animate(y, to.y, { type: 'spring', stiffness: 380, damping: 30 }).then(() => { animate(y, 0, { duration: 0 }); flying.current = false; onRemix(); });
  };
  useEffect(() => {
    if (!top) return undefined;
    const key = (e) => {
      if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); fly('ship'); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); fly('kill'); }
      if (e.key === 'ArrowUp') { e.preventDefault(); fly('remix'); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const depth = total - index;
  return (
    <motion.div
      className="absolute inset-0 rounded-[20px] overflow-hidden select-none"
      style={{ x: top ? x : 0, y: top ? y : 0, rotate: top ? rotate : tilt * 0.6, zIndex: depth, background: '#030B2E', boxShadow: '0 22px 50px rgba(3,11,46,.28)', touchAction: 'none', cursor: top ? 'grab' : 'default' }}
      initial={dealt || reduce() ? false : { x: 520, y: 380, rotate: tilt * 3, opacity: 0 }}
      animate={{ x: 0, y: index * -6, opacity: 1, scale: 1 - index * 0.03, transition: { type: 'spring', stiffness: 200, damping: 24, delay: dealt ? 0 : index * 0.06 } }}
      drag={top} dragElastic={0.6} dragConstraints={{ left: 0, right: 0, top: 0, bottom: 0 }}
      onDragEnd={(_, info) => {
        if (info.offset.x > 140 || info.velocity.x > 700) fly('ship');
        else if (info.offset.x < -140 || info.velocity.x < -700) fly('kill');
        else if (info.offset.y < -130 || info.velocity.y < -700) fly('remix');
      }}
      whileTap={top ? { cursor: 'grabbing' } : undefined}
      role="group" aria-roledescription="concept card" aria-label={`Concept ${index + 1}: ${c.card.name} — ${c.card.headline}`}>
      <div className="absolute inset-x-0 top-0 bottom-[118px]" style={{ background: '#05081a' }}>
        {c.house_preview ? <HousePreview preview={c.house_preview} />
          : c.card.render_id ? <Picture id={c.card.render_id} preview={c.card.render_preview} alt={`${c.card.name}, drawn`} />
          : c.card.house?.thumb ? <img src={c.card.house.thumb} alt={`Our ad: ${c.card.house.name}`} className="w-full h-full object-contain" />
          : <MiniAd layers={c.preview} imageId={c.card.image_id} />}
        {c.card.kind && <span className="absolute top-3 right-3 sw-chip !bg-white/90 !text-[#030B2E] font-semibold">{KIND[c.card.kind] || c.card.kind}</span>}
        {['queued', 'drawing'].includes(c.card.render_status) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white sw-drawing">
            <Loader2 size={22} className="animate-spin" />
            <div className="text-[13px] font-semibold">{c.card.render_status === 'queued' ? 'In line…' : `Drawing on ${c.card.render_engine?.name || 'Higgsfield'}…`}</div>
          </div>
        )}
        {c.card.render_status === 'failed' && <div className="absolute left-3 right-3 bottom-3 rounded-lg px-3 py-2 text-[12px] text-white flex gap-2 items-start" style={{ background: 'rgba(226,72,61,.92)' }}><AlertTriangle size={13} className="mt-0.5 flex-none" /> {c.card.render_error || 'The picture failed'}</div>}
        {c.card.render_id && c.card.render_engine?.name && <span className="absolute top-3 left-3 sw-chip !bg-black/55 !text-white">{c.card.render_engine.name}</span>}
      </div>
      <div className="absolute inset-x-0 bottom-0 h-[118px] px-5 py-3.5 text-white" style={{ background: '#030B2E' }}>
        <div className="sw-display text-[28px] leading-none truncate">{c.card.name}</div>
        <div className="text-[12px] mt-1.5 opacity-70 truncate">{sourceOf(c.card)}{c.card.copy_v ? ` · copy V${c.card.copy_v}` : ''}</div>
        <div className="text-[12.5px] mt-1.5 opacity-90 line-clamp-2">{c.card.source_note || c.card.why}</div>
      </div>
      {top && (
        <>
          <motion.div className="sw-stamp absolute top-8 left-6 text-[54px] px-3 border-[5px] rounded-lg -rotate-12" style={{ opacity: ship, color: '#F5EDA0', borderColor: '#F5EDA0' }}>Ship it</motion.div>
          <motion.div className="sw-stamp absolute top-8 right-6 text-[54px] px-3 border-[5px] rounded-lg rotate-12" style={{ opacity: kill, color: '#E2483D', borderColor: '#E2483D' }}>Kill</motion.div>
          <motion.div className="sw-stamp absolute top-1/3 inset-x-0 text-center text-[54px]" style={{ opacity: up, color: '#fff' }}>Remix</motion.div>
        </>
      )}
    </motion.div>
  );
}

/** A built (or building) frame on the contact sheet, at its true aspect, developing as it's built. */
function Print({ f, url, developed, safe, fileKey, nodeId, preview, imageId }) {
  const [w, h] = [f.w, f.h];
  const H = 170; const W = Math.round((w / h) * H);
  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative rounded-[2px] overflow-hidden" style={{ width: W, height: H, background: '#d9dae0', boxShadow: '0 4px 14px rgba(3,11,46,.12)',
        filter: developed ? 'none' : 'grayscale(1) blur(6px) contrast(.6)', transition: 'filter 1400ms cubic-bezier(.2,.8,.2,1)' }}>
        {url ? <img src={url} alt={f.name} className="w-full h-full object-cover" />
          : preview ? <div className="absolute inset-0 flex items-center justify-center overflow-hidden"><div style={{ width: Math.max(W, (H * 1080) / 1350), height: Math.max(H, (W * 1350) / 1080) }}><MiniAd layers={preview} imageId={imageId} /></div></div> : null}
        {safe && f.size === '900x1600' && (
          <>
            <div className="absolute inset-x-0 top-0" style={{ height: `${(224 / 1600) * 100}%`, background: 'rgba(245,237,160,.55)' }} />
            <div className="absolute inset-x-0 bottom-0" style={{ height: `${(560 / 1600) * 100}%`, background: 'rgba(245,237,160,.55)' }} />
          </>
        )}
      </div>
      <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--sw-muted)' }}>
        {f.size}
        {nodeId && <a href={`https://www.figma.com/design/${fileKey}/?node-id=${encodeURIComponent(nodeId.replace(':', '-'))}`} target="_blank" rel="noopener noreferrer" className="hover:underline inline-flex items-center gap-0.5">Figma <ExternalLink size={10} /></a>}
      </div>
    </div>
  );
}

/** /swipe/t/:id/run/:runId — the deal, the darkroom, the contact sheet. */
/** What "Build in Figma" does with each shipped card — every one goes to Figma on a Higgsfield picture (Tomer, 1 Dec 2026). */
function BuildNote({ shipped }) {
  const house = shipped.filter(c => c.card.house_ready).length;
  const drawn = shipped.filter(c => c.card.render_id && !c.card.house_ready).length;
  const plain = shipped.length - drawn - house;
  const s = (n) => (n === 1 ? '' : 's');
  return (
    <div className="sw-note text-[13px] max-w-[48ch] text-left flex flex-col gap-1.5">
      <div>Each card goes to Figma on a Higgsfield picture, with the copy as live text in this page’s own fonts and the real product cutout:</div>
      {house > 0 && <div>• <b>{house}</b> of our own ad{s(house)}: the designer’s frame copied layer by layer — same bands, fonts, icons and real product — with the new copy and the new Higgsfield photo.</div>}
      {drawn > 0 && <div>• <b>{drawn}</b> drawn card{s(drawn)}: the picture is split into a clean background (one more picture each) and text layers. The original sits hidden on top to compare.</div>}
      {plain > 0 && <div>• <b>{plain}</b> card{s(plain)} not drawn yet: Higgsfield makes a background photo of the card’s scene on the engine picked at the top (one picture each).</div>}
    </div>
  );
}

const OLD = !shown('swipe-cards');   // the card builder was put away on 31 Dec 2026: its runs open to read, nothing more

export default function Run({ notify, overview }) {
  const { id, runId } = useParams();
  const go = useSwipeNav();
  const [run, setRun] = useState(null);
  const [error, setError] = useState(null);
  const [killing, setKilling] = useState(null);   // concept just killed → ask why
  const [remix, setRemix] = useState(null);       // concept flipped to its hooks
  const [history, setHistory] = useState([]);     // decided ids, for undo
  const [thumbs, setThumbs] = useState({});
  const [safe, setSafe] = useState(false);
  const [regen, setRegen] = useState(null);       // { cid, prompt }
  const [busy, setBusy] = useState(false);
  const [choice, setChoice] = useState(null);      // the picture engine for this run (Higgsfield, live)
  const [redraw, setRedraw] = useState(null);      // { c, prompt } — redraw one card
  const [drawing, setDrawing] = useState(false);
  const dealtKey = `sw_dealt_${runId}`;
  const dealt = useRef((() => { try { return sessionStorage.getItem(dealtKey) === '1'; } catch { return false; } })());

  // the engine picked with the deal is where this run's picker starts
  const dealtWith = run?.target?.choice?.model ? JSON.stringify(run.target.choice) : '';
  useEffect(() => { if (dealtWith) setChoice(c => c || JSON.parse(dealtWith)); }, [dealtWith]);
  const load = useCallback(() => swipeApi.run(runId).then((r) => { setRun(r); setError(null); return r; }).catch(setError), [runId]);
  useEffect(() => { load(); }, [load]);
  const working = run && !OLD && (['QUEUED', 'DEALING', 'BUILDING', 'CHECKING'].includes(run.status) || run.build?.ops?.some(o => !o.done) || regen?.waiting || run.concepts?.some(c => ['queued', 'drawing'].includes(c.card.render_status)));
  useEffect(() => { if (!working) return undefined; const t = setInterval(load, 2500); return () => clearInterval(t); }, [working, load]);
  useEffect(() => {
    if (run?.status !== 'DEALT' || dealt.current) return undefined;
    const t = setTimeout(() => { dealt.current = true; try { sessionStorage.setItem(dealtKey, '1'); } catch { /* private */ } }, 1200);
    return () => clearTimeout(t);
  }, [run?.status, dealtKey]);
  useEffect(() => {
    if (!regen?.waiting || !run) return;
    const v = run.concepts.filter(c => c.decision === 'ship').findIndex(c => c.id === regen.cid) + 1;
    const ops = (run.build?.ops || []).filter(o => o.v === v);
    if (ops.length && ops.every(o => o.done)) { setRegen(null); notify(ops[ops.length - 1].ok === false ? `The image swap failed: ${ops[ops.length - 1].error}` : `New image in V${v} — swapped in Figma too`, ops[ops.length - 1].ok === false); }
  }, [run, regen, notify]);
  const builtKey = run?.build?.built ? `${run.build.built.frame_ids.length}:${run.build.ops?.filter(o => o.done).length}` : '';
  useEffect(() => { if (builtKey) swipeApi.runThumbs(runId).then(r => setThumbs(r.thumbs || {})).catch(() => null); }, [builtKey, runId]);

  const decide = async (c, decision, extra = {}) => {
    try {
      const r = await swipeApi.decide(runId, { concept_id: c.id, decision, ...extra });
      setRun(r);
      if (decision === 'ship' || decision === 'kill') setHistory(h => [...h, c.id]);
      if (decision === 'kill') setKilling(c);
    } catch (e) { notify(e.message, true); }
  };
  const undo = async () => {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory(h => h.slice(0, -1)); setKilling(null);
    try { setRun(await swipeApi.decide(runId, { concept_id: last, decision: 'undo' })); } catch (e) { notify(e.message, true); }
  };
  useEffect(() => {
    const key = (e) => { if (!OLD && (e.key === 'z' || e.key === 'Z') && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) undo(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const build = async () => {
    setBusy(true);
    try { setRun(await swipeApi.build(runId, { choice })); } catch (e) { notify(e.message, true); } finally { setBusy(false); }
  };
  const regenerate = async (pick) => {
    if (!regen?.prompt?.trim()) return;
    try { const r = await swipeApi.regenerate(runId, regen.cid, regen.prompt, pick || choice); notify(r.note); setRegen({ ...regen, waiting: true }); setTimeout(() => setRegen(null), 150000); }
    catch (e) { notify(e.message, true); }
  };
  // draw the cards as finished ads on the chosen engine (all that have no picture, or one with a new scene)
  const draw = async (pick, { ids, prompt } = {}) => {
    setDrawing(true);
    try { setRun(await swipeApi.render(runId, { choice: pick, ...(ids ? { concept_ids: ids } : {}), ...(prompt ? { prompt } : {}) })); setRedraw(null); }
    catch (e) { notify(e.message, true); } finally { setDrawing(false); }
  };

  if (error) return <div className="sw-panel p-4 text-sm" style={{ color: 'var(--sw-kill)' }}>{error.message}</div>;
  if (!run) return <div className="sw-panel p-10 text-center"><Loader2 className="animate-spin inline" size={18} /></div>;

  const deck = run.concepts.filter(c => !c.decision);
  const shipped = run.concepts.filter(c => c.decision === 'ship');
  const killed = run.concepts.filter(c => c.decision === 'kill');
  const sizes = 3;
  const title = run.ticket?.name || 'Ticket';
  const head = (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className="sw-btn ghost small" onClick={() => go(`/swipe/t/${id}`)}><ArrowLeft size={13} /> Ticket</button>
      <div className="min-w-0">
        <div className="sw-label truncate">{title}</div>
        <div className="sw-display text-[34px] leading-none">{run.status === 'DEALT' ? (deck.length ? 'The deal' : 'Ready to build') : run.status === 'DONE' ? 'Contact sheet' : ['BUILDING', 'CHECKING'].includes(run.status) ? 'Darkroom' : run.status === 'FAILED' ? 'Stopped' : 'Dealing…'}</div>
      </div>
      <span className="ml-auto flex items-center gap-2 text-[12px]" style={{ color: 'var(--sw-muted)' }}>
        {run.credits?.claude_usd != null && <span className="sw-chip">Claude ~{Math.round(run.credits.claude_usd * 100)}¢</span>}
        {OLD ? <span className="sw-chip">First Swipe · to read only</span> : <span className="sw-chip">{run.mode === 'on_air' ? 'On Air' : 'Rehearsal'}</span>}
      </span>
    </div>
  );
  const steps = (
    <details className="sw-panel px-4 py-3 text-[13px]" open={run.status === 'FAILED'}>
      <summary className="cursor-pointer font-medium">Step by step ({run.steps?.length || 0})</summary>
      <ol className="mt-2 flex flex-col gap-1" style={{ color: 'var(--sw-muted)' }}>
        {(run.steps || []).map((s, i) => <li key={i}>{new Date(s.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} · {s.text}</li>)}
      </ol>
    </details>
  );

  // ── kept to read ──
  if (OLD && !run.build) {
    return (
      <div className="flex flex-col gap-4">{head}
        <div className="sw-note">This run is from the first Swipe, the one with cards. It stays here to read. For new versions, press Make drafts on the ticket.</div>
        {run.status === 'FAILED' && <div className="sw-panel px-4 py-3 text-[13px]" style={{ color: 'var(--sw-kill)' }}>{run.error}</div>}
        <div className="grid gap-5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))' }}>
          {run.concepts.map((c) => (
            <div key={c.id} className="flex flex-col gap-1.5">
              <div className="relative" style={{ aspectRatio: '900 / 1866' }}><SwipeCard c={c} top={false} index={0} total={1} dealt /></div>
              <div className="sw-note">{c.decision === 'ship' ? 'Kept' : c.decision === 'kill' ? `Dropped${c.kill_reason ? `: ${c.kill_reason}` : ''}` : 'Not decided'}</div>
            </div>
          ))}
        </div>
        {!run.concepts.length && <div className="sw-panel p-6 text-center sw-note">This run has no cards.</div>}
        {steps}
      </div>
    );
  }

  // ── dealing ──
  if (['QUEUED', 'DEALING'].includes(run.status)) {
    return (
      <div className="flex flex-col gap-4">{head}
        <div className="sw-panel p-10 flex flex-col items-center gap-5">
          <div className="relative w-[200px] h-[250px]">
            {[0, 1, 2, 3].map(i => (
              <motion.div key={i} className="absolute inset-0 rounded-[20px]" style={{ background: i % 2 ? '#0808F8' : '#030B2E', boxShadow: '0 12px 30px rgba(3,11,46,.2)' }}
                animate={reduce() ? {} : { rotate: [0, (i - 1.5) * 7, 0], x: [0, (i - 1.5) * 26, 0] }} transition={{ duration: 1.6, repeat: Infinity, delay: i * 0.12, ease: 'easeInOut' }} />
            ))}
          </div>
          <div className="text-[15px] font-medium">Claude is reading the brief, the copy and the team’s 2026 layouts…</div>
          <div className="sw-note">About 30 seconds.</div>
        </div>
        {steps}
      </div>
    );
  }

  // ── the deal ──
  if (run.status === 'DEALT') {
    const top = deck[0];
    const undrawn = run.concepts.filter(c => !c.card.render_id && !c.card.house_ready && c.decision !== 'kill' && !['queued', 'drawing'].includes(c.card.render_status));
    const anyDrawn = run.concepts.some(c => c.card.render_id || c.card.house_ready || ['queued', 'drawing'].includes(c.card.render_status));
    return (
      <div className="flex flex-col gap-4">{head}
        <div className="flex flex-col gap-1.5">
          <EnginePicker value={choice} onChange={setChoice} count={undrawn.length} notify={notify} admin
            goLabel={undrawn.length ? `Draw ${undrawn.length} card${undrawn.length === 1 ? '' : 's'}` : 'All drawn'} disabled={!undrawn.length} busy={drawing} onGo={(pick) => draw(pick)} />
          <div className="sw-note text-[12px]">{anyDrawn ? 'Each card is drawn as a finished ad — the product from its own sheet, the type like this page’s hand-made ads. Swipe on the pictures; the shipped ones are rebuilt as layers in Figma.' : 'Draw the cards as finished ads to swipe on real pictures (the product from its sheet, the type like this page’s own ads) — or swipe the layout cards as they are.'}</div>
        </div>
        <div className="grid gap-5 items-start" style={{ gridTemplateColumns: 'minmax(160px, 220px) minmax(320px, 1fr) minmax(160px, 220px)' }}>
          {/* the kill pile */}
          <div className="flex flex-col gap-2">
            <div className="sw-label">Killed ({killed.length})</div>
            {killed.map(c => (
              <button key={c.id} type="button" className="sw-panel px-3 py-2 text-left text-[13px] opacity-70 hover:opacity-100" onClick={() => decide(c, 'undo')} title="Back in the deck">
                <div className="font-semibold truncate line-through">{c.card.name}</div>
                <div className="sw-note">{c.kill_reason || 'no reason'} · put back</div>
              </button>
            ))}
          </div>

          {/* the deck */}
          <div className="flex flex-col items-center gap-4">
            {deck.length ? (
              <>
                <div className={`relative ${anyDrawn ? '' : 'w-full max-w-[400px]'}`} style={anyDrawn ? { aspectRatio: '900 / 1866', height: 'min(660px, calc(100vh - 480px))', minHeight: 440, maxWidth: '100%' } : { aspectRatio: '1080 / 1468' }} role="list" aria-label={`${deck.length} concepts left`}>
                  <AnimatePresence>
                    {deck.slice(0, 4).reverse().map((c) => {
                      const i = deck.indexOf(c);
                      return <SwipeCard key={c.id} c={c} top={i === 0} index={i} total={deck.length} dealt={dealt.current} onDecide={(d) => decide(c, d)} onRemix={() => setRemix(c)} />;
                    })}
                  </AnimatePresence>
                </div>
                <div className="flex items-center gap-3">
                  <button type="button" className="sw-btn ghost" style={{ color: 'var(--sw-kill)', borderColor: 'rgba(226,72,61,.4)' }} onClick={() => decide(top, 'kill')}><X size={16} /> Kill <kbd className="sw-note text-[10px]">←</kbd></button>
                  <button type="button" className="sw-btn ghost" onClick={() => setRemix(top)}><ArrowUp size={16} /> Remix <kbd className="sw-note text-[10px]">↑</kbd></button>
                  <button type="button" className="sw-btn" onClick={() => decide(top, 'ship')}><Check size={16} /> Ship it <kbd className="text-[10px] opacity-70">→</kbd></button>
                </div>
                {top && <button type="button" className="sw-pill !py-1 !text-[12px]" disabled={['queued', 'drawing'].includes(top.card.render_status)} onClick={() => setRedraw({ c: top, prompt: top.card.image_prompt || '' })}><Wand2 size={12} /> {top.card.render_id ? 'Redraw this card' : 'Draw just this card'}</button>}
                <div className="sw-note flex items-center gap-3">
                  <span>Card {run.concepts.length - deck.length + 1} of {run.concepts.length}</span>
                  {history.length > 0 && <button type="button" className="inline-flex items-center gap-1 hover:underline" onClick={undo}><Undo2 size={12} /> Undo (Z)</button>}
                </div>
                {killing && (
                  <div className="flex flex-wrap items-center gap-2 text-[13px]">
                    <span className="sw-note">Why kill “{killing.card.name}”?</span>
                    {KILL_REASONS.map(r => <button key={r} type="button" className="sw-pill !py-1" onClick={() => { decide(killing, 'kill', { kill_reason: r }); setKilling(null); }}>{r}</button>)}
                    <button type="button" className="sw-note hover:underline" onClick={() => setKilling(null)}>skip</button>
                  </div>
                )}
              </>
            ) : (
              <div className="sw-panel w-full max-w-[520px] p-7 flex flex-col items-center text-center gap-3">
                <div className="sw-stamp text-[44px]" style={{ color: shipped.length ? 'var(--sw-ink)' : 'var(--sw-kill)' }}>{shipped.length ? 'Ship it' : 'All killed'}</div>
                <div className="text-[16px]">{shipped.length ? <><b>{shipped.length}</b> concept{shipped.length === 1 ? '' : 's'} to build. <b>{shipped.length * sizes}</b> frames across {sizes} sizes.</> : 'Put a card back from the pile, or deal again from the ticket.'}</div>
                {shipped.length > 0 && (
                  <>
                    <BuildNote shipped={shipped} />
                    <button type="button" className="sw-btn" onClick={build} disabled={busy}>{busy ? <Loader2 size={15} className="animate-spin" /> : <Hammer size={15} />} Build in Figma</button>
                    <div className="sw-note">Rehearsal: it goes to the Captain Caption test file, on a 🧪 copy of the page.</div>
                  </>
                )}
              </div>
            )}
          </div>

          {/* the tray */}
          <div className="flex flex-col gap-2">
            <div className="sw-label">Shipped ({shipped.length})</div>
            {shipped.map((c, i) => (
              <div key={c.id} className="sw-panel px-3 py-2 text-[13px] flex gap-2.5 items-center">
                {c.card.render_id && <div className="w-[34px] h-[60px] rounded-[4px] overflow-hidden flex-none bg-black"><Picture id={c.card.render_id} preview={c.card.render_preview} alt="" /></div>}
                <div className="min-w-0"><div className="font-semibold truncate">V{i + 1} · {c.card.name}</div>
                  <div className="sw-note truncate">{c.card.headline}</div></div>
              </div>
            ))}
          </div>
        </div>

        {redraw && (
          <div className="sw-sheet-back" onClick={() => setRedraw(null)}>
            <div className="sw-sheet !max-w-[640px]" onClick={e => e.stopPropagation()} role="dialog" aria-label="Redraw this card">
              <div className="sw-stamp text-[30px]" style={{ color: 'var(--sw-ink)' }}>{redraw.c.card.render_id ? 'Redraw' : 'Draw'} “{redraw.c.card.name}”</div>
              <div className="sw-note mt-1">The scene (the copy, colours and product stay the card’s):</div>
              <textarea className="sw-input w-full mt-2 text-[13px]" rows={4} value={redraw.prompt} onChange={e => setRedraw({ ...redraw, prompt: e.target.value })} autoFocus />
              <div className="mt-3"><EnginePicker compact value={choice} onChange={setChoice} count={1} goLabel={redraw.c.card.render_id ? 'Redraw' : 'Draw'} busy={drawing} notify={notify}
                onGo={(pick) => draw(pick, { ids: [redraw.c.id], prompt: redraw.prompt.trim() !== (redraw.c.card.image_prompt || '').trim() ? redraw.prompt : null })} /></div>
            </div>
          </div>
        )}
        {remix && (
          <div className="sw-sheet-back" onClick={() => setRemix(null)}>
            <motion.div className="sw-sheet" initial={reduce() ? false : { rotateY: 90 }} animate={{ rotateY: 0 }} transition={{ type: 'spring', stiffness: 380, damping: 30 }} onClick={e => e.stopPropagation()} role="dialog" aria-label="Remix the hook">
              <div className="sw-stamp text-[32px]" style={{ color: 'var(--sw-ink)' }}>Remix</div>
              <div className="sw-note">Same layout (“{remix.card.name}”), another hook:</div>
              <div className="flex flex-col gap-2 mt-3">
                {[remix.card.headline, ...(remix.card.alt_hooks || [])].map((h, i) => (
                  <button key={i} type="button" className="sw-panel text-left px-4 py-3 hover:border-[var(--sw-signal)]" disabled={i === 0}
                    onClick={async () => { await decide(remix, 'remix', { hook: h }); setRemix(null); notify('Hook swapped — swipe it again'); }}>
                    <div className="sw-display text-[22px] leading-tight" style={{ color: 'var(--sw-ink)' }}>{h}</div>
                    {i === 0 && <div className="sw-note">current</div>}
                  </button>
                ))}
              </div>
            </motion.div>
          </div>
        )}
        {steps}
      </div>
    );
  }

  // ── darkroom / contact sheet ──
  const b = run.build;
  const frames = b?.frames || [];
  const byV = [...new Set(frames.map(f => f.v))].sort((x, y) => x - y);
  const sizeRows = [...new Set(frames.map(f => f.size))];
  const builtFrames = b?.built?.frames || [];
  const nodeFor = (f) => builtFrames.find(x => x.v === f.v && x.size === f.size)?.id;
  const developed = (f) => run.status === 'DONE' || frames.indexOf(f) < (b?.progress?.done || 0);
  const waitingPlugin = !OLD && run.status === 'BUILDING' && b && !b.claimed_at;
  return (
    <div className="flex flex-col gap-4">{head}
      {run.status === 'FAILED' && <div className="sw-panel px-4 py-3 text-[13px]" style={{ color: 'var(--sw-kill)' }}>{run.error}</div>}
      {run.status === 'BUILDING' && !b && (() => {
        // what it's doing right now, and for how long (Tomer, 1 Dec 2026: "stuck for very long time" — it was cleaning pictures)
        const last = (run.steps || [])[run.steps.length - 1];
        const mins = last?.at ? Math.max(0, Math.round((Date.now() - new Date(last.at).getTime()) / 60000)) : 0;
        return (
          <div className="sw-panel px-4 py-3 text-[13px] flex items-start gap-2"><Loader2 size={14} className="animate-spin mt-0.5 flex-none" />
            <div><div>{last?.text || 'Preparing the build…'}{mins >= 1 ? ` · ${mins} min` : ''}</div>
              <div className="sw-note text-[12px] mt-0.5">Cleaning the drawn pictures takes Higgsfield 1–3 minutes (all at once); our own ads are copied from Figma in about a minute. A picture that takes longer than 3 minutes is skipped and that card builds from its layout.</div></div>
          </div>
        );
      })()}
      {b && <div className="text-[13px]" style={{ color: 'var(--sw-muted)' }}>Building in <b style={{ color: 'var(--sw-text)' }}>{b.file_name}</b> › {b.page_name}. Nothing goes to Monday.</div>}
      {waitingPlugin && (
        <div className="sw-panel p-4 text-[13px] flex flex-col gap-2" style={{ borderColor: 'var(--sw-safe)', background: 'color-mix(in srgb, var(--sw-safe) 30%, var(--sw-panel))' }}>
          <div className="font-semibold text-[14px]">Waiting for the Swipe plugin in the test file</div>
          <ol className="list-decimal pl-5 flex flex-col gap-0.5">
            <li>Open <a className="underline" href={`https://www.figma.com/design/${b.file_key}/`} target="_blank" rel="noopener noreferrer">{b.file_name}</a> in the Figma desktop app.</li>
            <li>Plugins → Development → <b>Swipe builder</b>. (First time: Plugins → Development → Import plugin from manifest → the CP folder › figma-plugin › swipe-builder › manifest.json.)</li>
            <li>{overview?.plugin?.key ? 'Paste the plugin key once (Backpanel → Connections).' : 'Make a plugin key in Backpanel → Connections and paste it into the plugin once.'} It builds by itself from then on — leave it open.</li>
          </ol>
        </div>
      )}
      {b && (
        <div className="sw-panel p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="sw-h2">{b.section.name}</div>
            <span className="ml-auto flex items-center gap-2">
              {run.status === 'DONE' && <button type="button" className={`sw-pill ${safe ? 'on' : ''}`} onClick={() => setSafe(v => !v)}><Eye size={13} /> Safe zones</button>}
              {run.status === 'DONE' && <a className="sw-btn small" href={`https://www.figma.com/design/${b.file_key}/?node-id=${encodeURIComponent(String(b.built?.section_id || '').replace(':', '-'))}`} target="_blank" rel="noopener noreferrer">Open test file <ExternalLink size={12} /></a>}
            </span>
          </div>
          <div className="flex gap-6 overflow-x-auto pb-2">
            {byV.map(v => {
              const c = shipped[v - 1];
              const pending = b.ops?.some(o => o.v === v && !o.done);
              return (
                <div key={v} className="flex flex-col gap-3 flex-none">
                  <div className="max-w-[260px]">
                    <div className="sw-label">V{v}</div>
                    <div className="sw-display text-[22px] leading-tight truncate" style={{ color: 'var(--sw-ink)' }}>{c?.card.name}</div>
                    {run.status === 'DONE' && c && !OLD && (
                      regen?.cid === c.id && !regen.waiting ? (
                        <div className="flex flex-col gap-1.5 mt-2">
                          <textarea className="sw-input text-[13px]" rows={4} value={regen.prompt} onChange={e => setRegen({ ...regen, prompt: e.target.value })} autoFocus />
                          <EnginePicker compact value={choice} onChange={setChoice} count={1} goLabel="Regenerate" notify={notify} onGo={(pick) => regenerate(pick)} />
                          <button type="button" className="sw-btn ghost small self-start" onClick={() => setRegen(null)}>Cancel</button>
                          <div className="sw-note text-[11px]">One 9:16 picture{c.card.render_id ? ' — an edit of its clean background, so the copy keeps its place' : ''}; it replaces this variation’s background in all 3 sizes, in Swipe and in Figma.</div>
                        </div>
                      ) : (
                        <button type="button" className="sw-pill !py-1 !text-[12px] mt-2" disabled={pending || (regen?.cid === c.id && regen.waiting)} onClick={() => setRegen({ cid: c.id, prompt: c.card.image_prompt || '' })}>
                          {pending || (regen?.cid === c.id && regen.waiting) ? <><Loader2 size={12} className="animate-spin" /> New image coming…</> : <><ImagePlus size={12} /> {c.card.image_id ? 'Regenerate image' : 'Add an image'}</>}
                        </button>
                      )
                    )}
                  </div>
                  <div className="flex items-end gap-3">
                    {sizeRows.map(sz => { const f = frames.find(x => x.v === v && x.size === sz); return f ? <Print key={sz} f={f} url={thumbs[nodeFor(f)]} developed={developed(f)} safe={safe} fileKey={b.file_key} nodeId={nodeFor(f)} preview={c?.preview} imageId={c?.card.image_id} /> : null; })}
                  </div>
                </div>
              );
            })}
          </div>
          {frames.some(f => f.issues?.length) && <div className="sw-note text-[12px]">Safe zones: {frames.flatMap(f => f.issues.map(i => `${f.size} V${f.v} ${i.layer} ${i.px}px into the ${i.side}`)).slice(0, 4).join(' · ')}</div>}
          {run.status === 'DONE' && !OLD && <div className="flex gap-2"><button type="button" className="sw-btn ghost small" onClick={build}><RotateCcw size={12} /> Build again</button></div>}
        </div>
      )}
      {steps}
    </div>
  );
}
