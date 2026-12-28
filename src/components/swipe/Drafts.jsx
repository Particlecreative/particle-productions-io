import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Loader2, Check, X, Shuffle, PenLine, ImagePlus, Send, AlertTriangle, Undo2, Info, Camera } from 'lucide-react';
import { swipeApi } from '../../lib/swipeService';
import { useSwipeNav } from './nav';
import Run from './Run';
import { renderDraft, mergeChecks, sizeLabel, photoFacts } from './design/engine';
import { LAYOUTS, LAYOUT_KEYS } from './design/layouts';
import { fontsFor, fontsReady } from './design/fonts';
import './design/drafts.css';

const SHOT_LABEL = { lifestyle: 'lifestyle', problem: 'problem shot', product: 'product shot' };

/**
 * SWIPE 🃏 — the new ticket screen (Tomer, 13 Dec 2026: "make it smarter and easier to use… it's too messy and not
 * clear"). Three steps: the brief is read → pick the drafts you like → send them to Figma. Every draft is laid out,
 * measured and checked right here at every size the ticket needs; only a draft that passes every check can be kept,
 * and what's kept is exactly what Figma gets. No jargon: no deal, kill, darkroom or lanes.
 */

/** /swipe/t/:id/run/:runId — the drafts screen for new runs, the old card table for runs made before 13 Dec 2026. */
export default function RunRoute(props) {
  const { runId } = useParams();
  const [kind, setKind] = useState(null);
  useEffect(() => { setKind(null); swipeApi.run(runId).then(r => setKind(r.kind || 'deal')).catch(() => setKind('deal')); }, [runId]);
  if (!kind) return <div className="sw-panel p-10 text-center"><Loader2 className="animate-spin inline" size={18} /></div>;
  return kind === 'drafts' ? <Drafts {...props} /> : <Run {...props} />;
}

/** A Swipe image (needs the sign-in header, so it's fetched as a blob). The local preview hands a plain src. */
function useAuthImage(id, src) {
  const [url, setUrl] = useState(src || null);
  useEffect(() => {
    if (src) { setUrl(src); return undefined; }
    if (!id) { setUrl(null); return undefined; }
    let gone = false; let made = null;
    const t = localStorage.getItem('cp_auth_token');
    fetch(`/api/swipe/images/${id}`, { headers: t ? { Authorization: `Bearer ${t}` } : {} })
      .then(r => (r.ok ? r.blob() : null)).then((b) => { if (b && !gone) { made = URL.createObjectURL(b); setUrl(made); } }).catch(() => null);
    return () => { gone = true; if (made) URL.revokeObjectURL(made); };
  }, [id, src]);
  return url;
}

const BUSY = ['QUEUED', 'READING', 'PHOTOS', 'BUILDING'];
const STATUS = {
  QUEUED: 'Starting…', READING: 'Reading the brief…', PHOTOS: 'Making the photos on Higgsfield…', READY: 'Drafts ready',
  BUILDING: 'Sending to Figma…', CHECKING: 'Built — one thing to look at', DONE: 'Built in Figma', FAILED: 'Something failed',
};
const FIELDS = [['hl', 'Headline'], ['sub', 'Subtitle'], ['cta', 'Button'], ['offer', 'Offer'], ['eyebrow', 'Small line on top'], ['trust', 'Trust line']];
const FRAME_H = 300;
const LAYOUT_FAILS = ['fits', 'overlap', 'size', 'safe'];

function Drafts({ notify }) {
  const { id, runId } = useParams();
  const go = useSwipeNav();
  const [run, setRun] = useState(null);
  const [error, setError] = useState(null);
  const [edits, setEdits] = useState({});          // draft id → { layout?, words? } not yet kept
  const [results, setResults] = useState({});      // draft id → { size → result }
  const [showChecks, setShowChecks] = useState(false);
  const [big, setBig] = useState(null);            // the draft shown large
  const [photoFor, setPhotoFor] = useState(null);  // the draft getting a new photo
  const [sendOpen, setSendOpen] = useState(false);
  const [fontsOk, setFontsOk] = useState(false);
  const focus = useRef(0);

  const load = useCallback(() => swipeApi.run(runId).then((r) => { setRun(r); setError(null); return r; }).catch(setError), [runId]);
  // the draft's Particle Life switch: a new photo in the studio's own look (or back to the usual engine)
  const switchLife = async (d) => {
    const next = !d.particle_life;
    try {
      setRun(await swipeApi.draftPhoto(run.id, d.id, { particle_life: next, choice: run.target?.choice || null }));
      notify(next ? `Making a ${run.particle_life?.name || 'Particle Life'} photo — the real bottle goes beside the words` : 'Making a new photo with the usual engine');
    } catch (e) { notify(e.message, true); }
  };
  useEffect(() => { load(); }, [load]);
  const busy = run && (BUSY.includes(run.status) || run.drafts?.some(d => ['queued', 'drawing'].includes(d.photo_status)));
  useEffect(() => {
    if (!busy) return undefined;
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [busy, load]);

  const fonts = useMemo(() => fontsFor(run?.house), [run?.house]);
  useEffect(() => { let on = true; fontsReady(fonts).then(() => on && setFontsOk(true)); return () => { on = false; }; }, [fonts]);

  const drafts = run?.drafts || [];
  const kept = drafts.filter(d => d.decision === 'ship');
  const sizes = run?.sizes || [];
  const page = run?.target?.route;

  const act = async (d, body) => {
    try { setRun(await swipeApi.decideDraft(run.id, d.id, body)); } catch (e) { notify(e.message, true); }
  };
  const keep = async (d) => {
    const r = results[d.id] || {};
    if (!sizes.every(s => r[s]?.ok)) { notify('Only a draft that passes every check can be kept', true); return; }
    const e = edits[d.id] || {};
    await act(d, { action: 'keep', layout: e.layout || d.layout, words: { ...d.words, ...(e.words || {}) }, checks_ok: true,
      measured: Object.fromEntries(sizes.map(s => [s, r[s].figma])) });
    setEdits(x => { const n = { ...x }; delete n[d.id]; return n; });
  };
  const change = (d, patch) => {
    setEdits(x => ({ ...x, [d.id]: { ...(x[d.id] || {}), ...patch, words: { ...(x[d.id]?.words || {}), ...(patch.words || {}) } } }));
    if (d.decision === 'ship') act(d, { action: 'undo' });   // a kept draft that changes has to be kept again
  };
  const onResult = useCallback((did, size, res) => setResults(x => ({ ...x, [did]: { ...(x[did] || {}), [size]: res } })), []);

  // ← drop · → keep, on the draft you last touched
  useEffect(() => {
    const key = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) || big || photoFor || sendOpen) return;
      const d = drafts[focus.current]; if (!d) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); keep(d); focus.current = Math.min(drafts.length - 1, focus.current + 1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); act(d, { action: 'drop' }); focus.current = Math.min(drafts.length - 1, focus.current + 1); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  const send = async () => {
    setSendOpen(false);
    try { await swipeApi.build(run.id, {}); await load(); notify('Sent — the Swipe plugin in Figma picks it up'); } catch (e) { notify(e.message, true); }
  };

  if (error) return <div className="sw-panel p-4 text-sm" style={{ color: 'var(--sw-kill)' }}>{error.message}</div>;
  if (!run) return <div className="sw-panel p-10 text-center"><Loader2 className="animate-spin inline" size={18} /></div>;

  const t = run.ticket || {};
  const b = run.brief || {};
  const reading = ['QUEUED', 'READING'].includes(run.status);
  const built = run.build?.built;
  const stepNow = built || run.status === 'BUILDING' ? 3 : reading ? 1 : 2;
  const lastSteps = (run.steps || []).slice(-3);
  const concept = String(t.name || '').split('|').map(x => x.trim()).filter(Boolean).slice(-1)[0] || 'Drafts';
  const frames = kept.length * sizes.length;

  return (
    <div className={`swd ${showChecks ? 'swd-show-checks' : ''}`}>
      <div className="flex flex-wrap items-end gap-3 mb-4">
        <button type="button" className="sw-btn ghost small" onClick={() => go(`/swipe/t/${id}`)}><ArrowLeft size={13} /> Ticket</button>
        <div className="min-w-0">
          <div className="sw-label">{(t.products || []).join(' + ') || 'Ticket'}{t.campaigns?.length ? ` · ${t.campaigns.join(', ')}` : ''}</div>
          <h1 className="sw-display swd-title">{concept}</h1>
        </div>
        <div className="flex flex-wrap gap-1.5 pb-1">
          <span className="sw-chip"><b>{drafts.length || '…'}</b>&nbsp;version{drafts.length === 1 ? '' : 's'}</span>
          <span className="sw-chip"><b>{sizes.map(sizeLabel).join(' + ')}</b></span>
          {(t.requested_by || []).length > 0 && <span className="sw-chip">asked by&nbsp;<b>{t.requested_by.join(', ')}</b></span>}
        </div>
        {t.url && <a className="sw-btn ghost small ml-auto" href={t.url} target="_blank" rel="noopener noreferrer">Monday <ExternalLink size={12} /></a>}
      </div>

      <ol className="swd-steps" aria-label="Steps">
        <li className={stepNow > 1 ? 'done' : 'now'}><i>{stepNow > 1 ? <Check size={13} /> : reading ? <Loader2 size={13} className="animate-spin" /> : 1}</i><span><b>Brief read</b><small>{reading ? STATUS[run.status] : 'Swipe pulled the words, product and look'}</small></span></li>
        <li className={stepNow === 2 ? 'now' : stepNow > 2 ? 'done' : ''}><i>{stepNow > 2 ? <Check size={13} /> : 2}</i><span><b>Pick the drafts you like</b><small>{run.status === 'PHOTOS' ? 'photos are coming in…' : 'every draft is already checked'}</small></span></li>
        <li className={stepNow === 3 ? (built ? 'done' : 'now') : ''}><i>{built ? <Check size={13} /> : 3}</i><span><b>Send to Figma</b><small>{page ? `${page.page_label || page.file_name} · next free spot` : 'pick the page on the ticket screen'}</small></span></li>
      </ol>

      {run.status === 'FAILED' && <div className="sw-panel swd-alert"><AlertTriangle size={15} /> {run.error || 'It failed'} — go back to the ticket and make the drafts again.</div>}

      <div className="swd-layout">
        <aside className="sw-panel swd-brief">
          <h3>What Swipe read in the brief</h3>
          <div className="sw-note">Words come from the brief, word for word. Change any of them on a draft.</div>
          <Fact k="Product">{(t.products || []).join(' + ') || '—'}{run.cutouts?.length ? <div className="swd-ok">real cut-out of the bottle ready</div> : <div className="sw-note">photos show it from the product sheet{run.particle_life?.ready ? ` — ${run.particle_life.name} photos go without it until the bottle has a cut-out (Backpanel → Pictures)` : ''}</div>}</Fact>
          {run.particle_life?.ready && <Fact k="Photo look"><b>{run.particle_life.name}</b> for lifestyle photos — our own look, trained on our hand-made ads; problem and product photos use the usual engine. Each draft has a switch.</Fact>}
          <Fact k="Headlines">
            {drafts.length ? <div className="swd-copyv">{drafts.map(d => <span key={d.id} className="contents"><span className="n">V{d.v}</span><span className="h">{d.words?.hl}{d.from_brief?.hl === false && <span className="swd-tag">from the brief’s text</span>}</span></span>)}</div> : <span className="sw-note">{reading ? 'reading…' : '—'}</span>}
          </Fact>
          {b.versions !== undefined || b.cta ? (
            <Fact k="On every version">
              {b.eyebrow && <div>Small line: <b>{b.eyebrow}</b></div>}
              {b.offer && <div>Offer: <b>{b.offer}</b></div>}
              {b.trust && <div>Trust line: <b>{b.trust}</b></div>}
              <div>Button: <b>{b.cta}</b>{!b.cta_from_brief && <span className="swd-tag">added by Swipe</span>}</div>
            </Fact>
          ) : null}
          {b.look && <Fact k="Look">{b.look}</Fact>}
          <Fact k="Prices">{priceSummary(drafts)}</Fact>
          <Fact k="Fonts">{fonts.headline.family} {fonts.headline.style} + {fonts.body.family} {fonts.body.style}<div className="sw-note">{fonts.from_page ? 'read from this page’s own ads' : 'Swipe’s defaults (the page wasn’t read)'}{fonts.body.stand_in && fonts.body.stand_in !== fonts.body.family ? ` · shown here in ${fonts.body.stand_in} (same widths); Figma gets the real font` : ''}</div></Fact>
          <Fact k="Goes to">{page ? <><b>{page.page_label}</b> · {page.file_name}</> : <span>No page yet — <button type="button" className="swd-link" onClick={() => go(`/swipe/t/${id}`)}>pick it on the ticket</button></span>}</Fact>
          {b.notes?.length > 0 && <Fact k="Worth knowing"><ul className="swd-notes">{b.notes.map((n, i) => <li key={i}>{n}</li>)}</ul></Fact>}
        </aside>

        <main className="min-w-0">
          <div className="swd-bar">
            <h2>{drafts.length ? `${drafts.length} draft${drafts.length === 1 ? '' : 's'}` : 'Drafts'}</h2>
            <span className="sw-note">{drafts.length ? 'Keep the ones you like — ← drop · → keep' : STATUS[run.status]}</span>
            <label className="swd-switch"><input type="checkbox" checked={showChecks} onChange={e => setShowChecks(e.target.checked)} /> Show what was measured</label>
          </div>
          {!drafts.length && (
            <div className="sw-panel swd-wait">
              <Loader2 size={18} className="animate-spin" />
              <div><b>{STATUS[run.status]}</b>{lastSteps.map((s, i) => <div key={i} className="sw-note">{s.text}</div>)}</div>
            </div>
          )}
          {drafts.map((d, i) => (
            <DraftCard key={d.id} d={d} index={i} run={run} fonts={fonts} fontsOk={fontsOk} edit={edits[d.id]} result={results[d.id]}
              onResult={onResult} onFocus={() => { focus.current = i; }}
              onKeep={() => keep(d)} onDrop={() => act(d, { action: d.decision === 'kill' ? 'undo' : 'drop' })} onUndo={() => act(d, { action: 'undo' })}
              onChange={patch => change(d, patch)} onBig={() => setBig(d)} onPhoto={() => setPhotoFor(d)} onLife={() => switchLife(d)} notify={notify} />
          ))}
        </main>
      </div>

      <div className="swd-foot">
        <div className="in">
          {built ? (
            <span><b className="swd-ok">✓ Built in Figma</b> — {run.build.file_name} › {run.build.page_name}{run.status === 'CHECKING' ? ' · one check to look at (see the log on the old screen)' : ''}</span>
          ) : run.status === 'BUILDING' ? (
            <span className="flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> {run.build?.claimed_at ? 'The Swipe plugin is drawing it…' : 'Waiting for the Swipe plugin — open it in the test file in Figma'}</span>
          ) : (
            <span className="sw-note">{kept.length ? `${kept.length} kept · ${frames} frame${frames === 1 ? '' : 's'} (${sizes.map(sizeLabel).join(' + ')}) will be built${page ? ` on the ${page.page_label} page` : ''}` : 'Nothing kept yet'}</span>
          )}
          <button type="button" className="sw-btn swd-send" disabled={!kept.length || !page || run.status === 'BUILDING'} title={!page ? 'Pick the page on the ticket screen first' : ''} onClick={() => setSendOpen(true)}>
            <Send size={14} /> {kept.length ? `Send ${kept.length} to Figma` : 'Send to Figma'}
          </button>
        </div>
      </div>

      {big && <Lightbox d={big} run={run} fonts={fonts} edit={edits[big.id]} result={results[big.id]} onClose={() => setBig(null)} />}
      {photoFor && <PhotoDialog d={photoFor} run={run} onClose={() => setPhotoFor(null)} onDone={(r) => { setRun(r); setPhotoFor(null); }} notify={notify} />}
      {sendOpen && (
        <div className="swd-modal" role="dialog" aria-modal="true" onClick={() => setSendOpen(false)}>
          <div className="box" onClick={e => e.stopPropagation()}>
            <h3>Send {kept.length} draft{kept.length === 1 ? '' : 's'} to Figma</h3>
            <ol>
              <li>Each draft goes in as editable layers, copied 1:1 from what you see: same fonts, sizes and line breaks. Nothing is guessed from a picture.</li>
              <li>{run.mode === 'on_air' ? 'It lands' : 'Rehearsal: it lands in the Captain Caption test file, on a copy of'} the <b>{page?.page_label}</b> page, in the next free spot, named the team’s way.</li>
              <li>Open the <b>Swipe builder</b> plugin in that Figma file — it draws as soon as it sees the job.</li>
            </ol>
            <div className="flex gap-2 justify-end"><button type="button" className="sw-btn ghost" onClick={() => setSendOpen(false)}>Cancel</button><button type="button" className="sw-btn" onClick={send}><Send size={14} /> Send</button></div>
          </div>
        </div>
      )}
    </div>
  );
}

function Fact({ k, children }) {
  return <div className="swd-fact"><div className="k">{k}</div><div className="v">{children}</div></div>;
}

function priceSummary(drafts) {
  const checked = drafts.map(d => d.price_check).filter(Boolean);
  if (!checked.length) return <span className="sw-note">—</span>;
  const bad = checked.filter(p => !p.ok);
  if (bad.length) return <span style={{ color: 'var(--sw-kill)' }}>{bad.length} draft{bad.length === 1 ? ' has' : 's have'} a price that doesn’t match the price sheet</span>;
  if (checked.every(p => p.none)) return <span>No price or sale in the words. <span className="sw-note">(On a sale ticket, prices are checked against the price sheet.)</span></span>;
  return <span className="swd-ok">Prices match the price sheet{checked.find(p => p.pct)?.pct ? ` at ${checked.find(p => p.pct).pct}% off` : ''}</span>;
}

/** The draft's photo, ready for the engine: its picture, where the product is, its wall colour. */
function usePhoto(d, lane = 'Particle') {
  const src = useAuthImage(d.photo_img?.id, d.photo_img?.src);
  const [facts, setFacts] = useState(null);
  useEffect(() => { let on = true; setFacts(null); if (src) photoFacts(src).then(f => on && setFacts(f)); return () => { on = false; }; }, [src]);
  if (!d.photo_img || !src || !facts) return null;
  // a Particle Life photo has no product in it: the layout stands the real bottle in (Particle ads only — SFY, GT and WAC show none)
  return { src, id: d.photo_img.src ? null : d.photo_img.id, w: d.photo_img.w || facts.w, h: d.photo_img.h || facts.h, subject: d.photo_img.subject, keep: d.photo_img.keep || [], wall: facts.wall, text_found: !!d.photo_img.text_found,
    bottle: !!d.photo_img.particle_life && (lane || 'Particle') === 'Particle' };
}
function useCutout(run) {
  const c = run.cutouts?.[0];
  const src = useAuthImage(c?.image, c?.src);
  return c && src ? { src, image: c.image, w: c.w, h: c.h } : null;
}

function DraftCard({ d, index, run, fonts, fontsOk, edit, result, onResult, onFocus, onKeep, onDrop, onChange, onBig, onPhoto, onLife, notify }) {
  const sizes = run.sizes || [];
  const layout = edit?.layout || d.layout;
  const words = useMemo(() => ({ ...d.words, ...(edit?.words || {}) }), [d.words, edit?.words]);
  const photo = usePhoto(d, run.lane);
  const cutout = useCutout(run);
  const hosts = useRef({});
  const token = useRef(0);
  const [prices, setPrices] = useState(d.price_check);
  const [editing, setEditing] = useState(false);
  const [draftWords, setDraftWords] = useState(words);
  useEffect(() => { setPrices(d.price_check); }, [d.price_check]);
  const wordsKey = JSON.stringify(words);

  useEffect(() => {
    if (!fontsOk || d.photo_status !== 'done' || !photo) return undefined;
    const my = ++token.current;
    (async () => {
      for (const size of sizes) {
        const host = hosts.current[size]; if (!host) continue;
        const [w, h] = size.split('x').map(Number);
        const opts = { size, zones: run.zones?.[size] || {}, words, photo, cutout, fonts, lane: run.lane, names: run.house?.layer_names || {}, width: Math.round(FRAME_H * w / h), extraChecks: priceCheckLine(prices) };
        let res = await renderDraft(host, { ...opts, layout });
        // a size the layout can't hold → its second-best layout, for that size only (unless a person picked the layout)
        if (!res.ok && !edit?.layout && d.alt_layout && d.alt_layout !== layout && res.checks.some(c => !c.ok && LAYOUT_FAILS.includes(c.key))) {
          const alt = await renderDraft(host, { ...opts, layout: d.alt_layout });
          if (alt.ok) res = { ...alt, fixes: [`set as “${LAYOUTS[d.alt_layout].name}” — the words didn’t fit “${LAYOUTS[layout].name}” at this size`, ...alt.fixes] };
          else await renderDraft(host, { ...opts, layout });   // neither passes: show the draft's own layout and its checks
        }
        if (my !== token.current) return;
        onResult(d.id, size, res);
      }
    })();
    return undefined;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fontsOk, d.photo_status, photo?.src, photo?.wall, photo?.bottle, layout, !!edit?.layout, wordsKey, cutout?.src, JSON.stringify(prices), sizes.join(',')]);

  const per = sizes.map(s => result?.[s]).filter(Boolean);
  const ready = per.length === sizes.length && sizes.length > 0;
  const checks = ready ? mergeChecks(per.map((r, i) => ({ size: sizes[i], checks: r.checks }))) : [];
  const failed = checks.filter(c => !c.ok);
  const fixes = ready ? per.flatMap((r, i) => r.fixes.map(f => `${sizeLabel(sizes[i])}: ${f}`)) : [];
  const keptNow = d.decision === 'ship' && !edit;
  const dropped = d.decision === 'kill';
  const photoBusy = ['queued', 'drawing'].includes(d.photo_status);

  const applyWords = async () => {
    const next = Object.fromEntries(FIELDS.map(([k]) => [k, String(draftWords[k] ?? '').trim()]));
    if (!next.hl) { notify('A draft needs a headline', true); return; }
    setEditing(false);
    onChange({ words: next });
    try { setPrices(await swipeApi.draftPrices(run.id, next)); } catch { /* the last check stays */ }
  };
  const otherLayout = () => {
    const i = LAYOUT_KEYS.indexOf(layout);
    onChange({ layout: LAYOUT_KEYS[(i + 1) % LAYOUT_KEYS.length] });
  };

  return (
    <section className={`swd-draft${keptNow ? ' kept' : ''}${dropped ? ' dropped' : ''}`} onPointerDown={onFocus} aria-label={`Version ${d.v}`}>
      <div className="swd-frames">
        {sizes.map((s) => {
          const [w, h] = s.split('x').map(Number);
          return (
            <div key={s} className="swd-frame">
              <button type="button" className="swd-host-wrap" style={{ width: Math.round(FRAME_H * w / h), height: FRAME_H }} onClick={onBig} aria-label={`Show ${sizeLabel(s)} large`}>
                <div className="swd-host" ref={(el) => { hosts.current[s] = el; }} />
                {(photoBusy || d.photo_status === 'queued' || (!photo && d.photo_status === 'done')) && <div className="swd-veil"><Loader2 size={18} className="animate-spin" /><span>{photoBusy ? 'Making the photo…' : 'Laying it out…'}</span></div>}
                {d.photo_status === 'failed' && <div className="swd-veil bad"><AlertTriangle size={16} /><span>The photo failed</span></div>}
              </button>
              <small>{sizeLabel(s)} · {w}×{h}</small>
            </div>
          );
        })}
      </div>
      <div className="swd-side">
        <div className="swd-v">VERSION {d.v}</div>
        <h4 className="sw-display">{words.hl}</h4>
        <div className="swd-look">{LAYOUTS[layout]?.name}{d.why ? ` · ${d.why}` : ''}</div>
        {d.photo_img && d.photo_status === 'done' && (
          <div className={`swd-photo-kind${d.photo_img.particle_life ? ' life' : ''}`}>
            <Camera size={12} /> {d.photo_img.particle_life ? `${run.particle_life?.name || 'Particle Life'} photo` : `Photo: ${d.photo_img.engine || 'Higgsfield'}`}{d.shot ? ` · ${SHOT_LABEL[d.shot] || d.shot}` : ''}
            {d.photo_img.particle_life && (run.lane || 'Particle') === 'Particle' && (cutout ? ' · the real bottle stands beside the words' : ' · no cut-out of the bottle yet, so no product on this one')}
          </div>
        )}
        {d.photo_img?.life_note && d.photo_status === 'done' && <div className="sw-note swd-life-note">{d.photo_img.life_note}</div>}
        {d.photo_status === 'failed' && <div className="swd-blocked"><b>No photo.</b> {d.photo_error || 'Higgsfield didn’t make it.'} Make a new one.</div>}
        {ready && (
          <ul className="swd-checks">{checks.map(c => <li key={c.key} className={c.ok ? '' : 'bad'}>{c.text}</li>)}</ul>
        )}
        {!ready && d.photo_status === 'done' && <div className="sw-note mt-2">Checking…</div>}
        {fixes.length > 0 && <div className="swd-fixes"><b>Fixed by itself:</b> {fixes.join(' · ')}</div>}
        {ready && failed.length > 0 && (
          <div className="swd-blocked"><b>Not ready to send.</b> {failed.some(c => c.key === 'fits') ? 'The words are too long for this layout — shorten them, or try another layout.' : failed.some(c => c.key === 'photo') ? 'Make a new photo — this one has words of its own.' : failed.some(c => c.key === 'prices') ? 'Fix the price in the words.' : 'Try another layout or a new photo.'}</div>
        )}
        {(edit?.words || d.edited) && <div className="sw-note mt-2"><Info size={12} className="inline -mt-0.5" /> Words changed{d.edited?.by ? ` by ${d.edited.by}` : ' here'} — not the brief’s</div>}
        {editing && (
          <div className="swd-editor">
            {FIELDS.map(([k, label]) => (
              <label key={k}><span>{label}</span><input className="sw-input" value={draftWords[k] ?? ''} onChange={e => setDraftWords(x => ({ ...x, [k]: e.target.value }))} placeholder={k === 'hl' ? '' : 'none'} /></label>
            ))}
            <div className="flex gap-2"><button type="button" className="sw-btn small" onClick={applyWords}>Update the draft</button><button type="button" className="sw-btn ghost small" onClick={() => { setEditing(false); setDraftWords(words); }}>Cancel</button></div>
          </div>
        )}
        <div className="swd-acts">
          <button type="button" className={`sw-btn ghost small${dropped ? ' on-drop' : ''}`} onClick={onDrop}>{dropped ? <><Undo2 size={13} /> Bring back</> : <><X size={13} /> Drop</>}</button>
          <button type="button" className="sw-btn ghost small" onClick={otherLayout} disabled={d.photo_status !== 'done'} title={`Next: ${LAYOUTS[LAYOUT_KEYS[(LAYOUT_KEYS.indexOf(layout) + 1) % LAYOUT_KEYS.length]].name}`}><Shuffle size={13} /> Other layout</button>
          <button type="button" className="sw-btn ghost small" onClick={() => { setDraftWords(words); setEditing(true); }}><PenLine size={13} /> Words</button>
          <button type="button" className="sw-btn ghost small" onClick={onPhoto} disabled={photoBusy}><ImagePlus size={13} /> New photo</button>
          {run.particle_life?.ready && (
            <button type="button" className={`sw-btn ghost small swd-life${d.particle_life ? ' on' : ''}`} onClick={onLife} disabled={photoBusy} aria-pressed={!!d.particle_life}
              title={d.particle_life ? 'Make a new photo with the usual engine (it can show the product from its sheet)' : `Make a new photo in ${run.particle_life.name} — our own look, no product in it; the real bottle goes beside the words (about ${run.particle_life.credits} credits)`}>
              <Camera size={13} /> {run.particle_life.name}{d.particle_life ? ' ✓' : ''}
            </button>
          )}
          <button type="button" className={`sw-btn small swd-keep${keptNow ? ' on' : ''}`} onClick={keptNow ? undefined : onKeep} disabled={!ready || failed.length > 0 || keptNow} title={failed.length ? 'Fix what’s red first' : ''}>
            <Check size={13} /> {keptNow ? 'Kept' : 'Keep'}
          </button>
        </div>
      </div>
    </section>
  );
}

function priceCheckLine(p) {
  if (!p || p.none) return [];
  if (p.ok) return [{ key: 'prices', ok: true, text: `Prices match the price sheet${p.pct ? ` (${p.pct}% off)` : ''}` }];
  return [{ key: 'prices', ok: false, text: `Price: ${(p.issues || []).map(i => `${i.found}${i.fix ? ` should be ${i.fix}` : ''}`).join(', ')} (price sheet)` }];
}

/** Every size of one draft, big. */
function Lightbox({ d, run, fonts, edit, result, onClose }) {
  const sizes = run.sizes || [];
  const photo = usePhoto(d, run.lane);
  const cutout = useCutout(run);
  const hosts = useRef({});
  const layout = edit?.layout || d.layout;
  const words = { ...d.words, ...(edit?.words || {}) };
  useEffect(() => {
    if (!photo) return;
    const ratios = sizes.map((s) => { const [w, h] = s.split('x').map(Number); return w / h; });
    const H = Math.min(window.innerHeight - 120, 980, (window.innerWidth - 80 - 22 * (sizes.length - 1)) / ratios.reduce((a, b) => a + b, 0));   // every size fits on screen
    (async () => {
      for (const size of sizes) {
        const host = hosts.current[size]; if (!host) continue;
        const [w, h] = size.split('x').map(Number);
        await renderDraft(host, { size, zones: run.zones?.[size] || {}, layout: result?.[size]?.layout || layout, words, photo, cutout, fonts, lane: run.lane, width: Math.round(H * w / h) });
      }
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photo?.src, photo?.wall, photo?.bottle, cutout?.src]);
  useEffect(() => { const k = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return (
    <div className="swd-lightbox" onClick={onClose} role="dialog" aria-modal="true" aria-label={`Version ${d.v}, every size`}>
      {sizes.map(s => <div key={s} className="swd-frame"><div className="swd-host" ref={(el) => { hosts.current[s] = el; }} /><small>{sizeLabel(s)}</small></div>)}
      {!photo && <Loader2 size={22} className="animate-spin text-white" />}
    </div>
  );
}

/** A new photo for one draft: the scene (editable), the engine the run uses, the price in credits. */
function PhotoDialog({ d, run, onClose, onDone, notify }) {
  const [scene, setScene] = useState(d.photo || '');
  const lifeReady = !!run.particle_life?.ready;
  const [life, setLife] = useState(lifeReady && !!d.particle_life);
  const [credits, setCredits] = useState(null);
  const [busy, setBusy] = useState(false);
  const choice = run.target?.choice || null;
  useEffect(() => {
    if (life) { setCredits(run.particle_life?.credits ?? null); return; }
    const c = choice || { model: 'nano_banana_pro', params: { resolution: '2k' } };
    swipeApi.quote(c.model, c.params || {}).then(q => setCredits(q.credits)).catch(() => null);
  }, [choice, life]);
  const make = async () => {
    setBusy(true);
    try { onDone(await swipeApi.draftPhoto(run.id, d.id, { prompt: scene.trim() || null, choice, ...(lifeReady ? { particle_life: life } : {}) })); notify('Making the new photo — about a minute'); } catch (e) { notify(e.message, true); setBusy(false); }
  };
  return (
    <div className="swd-modal" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="box" onClick={e => e.stopPropagation()}>
        <h3>A new photo for version {d.v}</h3>
        <div className="sw-note mb-2">Higgsfield makes one photo with no words in it, composed for “{LAYOUTS[d.layout]?.name}”, {life ? `in ${run.particle_life.name} — no product in it; the real bottle goes beside the words.` : 'with the real product from its sheet.'}</div>
        <textarea className="sw-input w-full" rows={4} value={scene} onChange={e => setScene(e.target.value)} aria-label="The scene" />
        {lifeReady && (
          <label className="swd-switch mt-2"><input type="checkbox" checked={life} onChange={e => setLife(e.target.checked)} /> In {run.particle_life.name} — our own look, trained on our hand-made ads (best for people and lifestyle; for a problem close-up, leave it off)</label>
        )}
        <div className="flex items-center gap-2 mt-3">
          <span className="sw-note">{credits != null ? `About ${credits} Higgsfield credit${credits === 1 ? '' : 's'}` : 'Uses Higgsfield credits'}</span>
          <button type="button" className="sw-btn ghost ml-auto" onClick={onClose}>Cancel</button>
          <button type="button" className="sw-btn" onClick={make} disabled={busy}>{busy ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />} Make the photo</button>
        </div>
      </div>
    </div>
  );
}
