import { useEffect, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Loader2, RotateCcw, Layers, AlertTriangle, ImageOff } from 'lucide-react';
import { swipeApi } from '../../lib/swipeService';
import { useSwipeNav } from './nav';
import MiniMap from './MiniMap';
import References from './References';
import { destLine } from './Tickets';
import EnginePicker from './EnginePicker';

/** A frame drawn at its true aspect ratio, like a print. */
function Print({ w, h, size = 64, children }) {
  const r = w / h;
  return <div className="sw-print flex-none" style={{ width: r >= 1 ? size : size * r, height: r >= 1 ? size / r : size }}>{children}</div>;
}

/** /swipe/t/:id — three columns: the brief, the evidence, the destination. */
export default function Ticket({ notify, isAdmin }) {
  const { id } = useParams();
  const { state } = useLocation();
  const go = useSwipeNav();
  const [t, setT] = useState(null);
  const [error, setError] = useState(null);
  const [view, setView] = useState('row');
  const [picking, setPicking] = useState(false);
  const [pages, setPages] = useState(null);
  const row = state?.row;
  const [dealing, setDealing] = useState(false);
  const [choice, setChoice] = useState(null);   // the picture engine — picked here, before the deal (Tomer, 1 Dec 2026)
  const deal = async (pick) => {
    setDealing(true);
    try { const r = await swipeApi.deal(id, { choice: pick }); go(`/swipe/t/${id}/run/${r.id}`); } catch (e) { notify(e.message, true); setDealing(false); }
  };

  useEffect(() => { setT(null); swipeApi.ticket(id).then(setT).catch(setError); }, [id]);

  const d = t?.destination;
  const save = async (body) => {
    try { setT(await swipeApi.setDestination(id, body)); notify('Saved — Swipe learns from the change'); } catch (e) { notify(e.message, true); }
  };
  const reset = async () => { try { setT(await swipeApi.resetDestination(id)); notify('Back to Swipe’s own pick'); } catch (e) { notify(e.message, true); } };
  const openPicker = async () => {
    setPicking(true);
    if (!pages) { try { const s = await swipeApi.structure(); setPages(s.files); } catch (e) { notify(e.message, true); } }
  };

  const title = (t?.products || row?.products || []).join(' + ') || 'Ticket';
  const concept = d?.parts?.concept || row?.destination?.parts?.concept || t?.name || row?.name || '';
  const copy = (t?.supporting || '').trim();

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3" style={{ viewTransitionName: `sw-t-${id}` }}>
        <button type="button" className="sw-btn ghost small" onClick={() => go('/swipe')}><ArrowLeft size={13} /> Tickets</button>
        <div className="min-w-0">
          <div className="sw-label">{title}{t?.campaigns?.length ? ` · ${t.campaigns.join(', ')}` : ''}</div>
          <div className="sw-display text-[36px] leading-none truncate" style={{ color: 'var(--sw-ink)' }}>{concept || '…'}</div>
        </div>
        <span className="ml-auto flex items-center gap-2">
          {t?.url && <a className="sw-btn ghost small" href={t.url} target="_blank" rel="noopener noreferrer">Monday <ExternalLink size={12} /></a>}
          <span className="flex flex-col items-end gap-1" title={d?.route?.inbox ? 'Pick a page first' : 'Claude deals 4–8 concept cards; each is drawn as a finished ad on this engine'}>
            <EnginePicker compact value={choice} onChange={setChoice} count={6} goLabel="Deal & draw" busy={dealing} disabled={!t || !d?.route || d.route.inbox} notify={notify} admin={isAdmin} onGo={(pick) => deal(pick)} />
            <span className="sw-note text-[11px]">Claude deals 4–8 cards, each drawn on this engine · the price is for about 6</span>
          </span>
        </span>
      </div>

      {error && <div className="sw-panel p-4 text-sm" style={{ color: 'var(--sw-kill)' }}>{error.message}</div>}
      {!t && !error && <div className="sw-panel p-10 text-center"><Loader2 className="animate-spin inline" size={18} /></div>}

      {t && (
        <div className="sw-ticket">
          {/* the brief — untouched */}
          <section className="sw-panel sw-col">
            <h3 className="sw-h2">Brief</h3>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
              <dt className="sw-label">Status</dt><dd>{t.status || '—'}</dd>
              <dt className="sw-label">Designer</dt><dd>{(t.designer?.names || []).join(', ') || <span className="sw-note">not assigned — named SWIPE until someone is</span>}</dd>
              <dt className="sw-label">Requested by</dt><dd>{(t.requested_by || []).join(', ') || '—'}</dd>
              <dt className="sw-label">Deadline</dt><dd>{t.deadline || '—'}</dd>
              <dt className="sw-label">Copies</dt><dd>{d?.variants} <span className="sw-note">({d?.variants_from})</span></dd>
              <dt className="sw-label">Sizes</dt><dd>{(t.sizes || []).join(', ') || '—'}{t.other_sizes ? ` · ${t.other_sizes}` : ''}</dd>
            </dl>
            {copy && (<><div className="sw-label">Supporting text</div><div className="sw-copy">{copy}</div></>)}
            {t.concept && (<><div className="sw-label">Concept</div><div className="sw-copy">{t.concept}</div></>)}
            {t.brief?.text && (<><div className="sw-label">First update{t.brief.by ? ` · ${t.brief.by}` : ''}</div><div className="sw-copy text-[14px]">{t.brief.text}</div></>)}
            {t.runs?.length > 0 && (
              <>
                <div className="sw-label">Earlier deals</div>
                <ul className="flex flex-col gap-1 text-[13px]">
                  {t.runs.map(r => <li key={r.id}><button type="button" className="hover:underline" onClick={() => go(`/swipe/t/${id}/run/${r.id}`)}>{new Date(r.started_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · {r.status.toLowerCase()} · {r.started_by || '—'}</button></li>)}
                </ul>
              </>
            )}
          </section>

          {/* the evidence */}
          <section className="sw-panel sw-col">
            <h3 className="sw-h2">Evidence</h3>
            <div className="sw-label">References</div>
            <References t={t} onChange={setT} notify={notify} />
            {t.evidence?.match ? (
              <>
                <div className="sw-label">2026 archetype it matches</div>
                <div className="flex items-center gap-3">
                  <Print w={1200} h={1200} size={56}><div className="w-full h-full flex items-center justify-center"><Layers size={16} style={{ color: 'var(--sw-faint)' }} /></div></Print>
                  <div className="min-w-0">
                    <div className="sw-display text-[24px]" style={{ color: 'var(--sw-ink)' }}>{t.evidence.match.name}</div>
                    {t.evidence.match.example && <div className="sw-note truncate" title={t.evidence.match.example.name}>{t.evidence.match.example.page} · {t.evidence.match.example.name}</div>}
                  </div>
                </div>
              </>
            ) : <div className="sw-note">No archetype matched by name yet — the deal will propose some.</div>}
            <div className="sw-label">Upspring winners</div>
            <div className="sw-note">Swipe pulls 3–6 winners (Particle’s own first, then competitors) when it deals concepts.</div>
          </section>

          {/* the destination */}
          <section className="sw-panel sw-col sw-dest">
            <div className="flex items-center gap-2">
              <h3 className="sw-h2">Destination</h3>
              {d?.route && !d.route.inbox && <span className="sw-chip">{Math.round(d.route.confidence * 100)}% · {d.route.rule === 'override' ? 'your pick' : `rule ${d.route.rule}`}</span>}
              <span className="ml-auto flex items-center gap-1">
                {d?.page?.nodes?.length > 0 && (
                  <span className="sw-nav" style={{ padding: 2 }}>
                    <a href="#row" className={view === 'row' ? 'on' : ''} onClick={(e) => { e.preventDefault(); setView('row'); }}>Row</a>
                    <a href="#page" className={view === 'page' ? 'on' : ''} onClick={(e) => { e.preventDefault(); setView('page'); }}>Page</a>
                  </span>
                )}
              </span>
            </div>
            <div className="text-[14px]">{destLine(d)}</div>
            <div className="sw-note">{d?.route?.reason}{d?.slot?.reason ? ` · ${d.slot.reason}` : ''}</div>
            {d?.route?.inbox && (
              <div className="sw-panel px-3 py-2 text-[13px] flex items-start gap-2 sw-warn" style={{ border: 0 }}>
                <AlertTriangle size={14} className="flex-none mt-0.5" /> Swipe never makes a page on its own. {isAdmin ? 'Pick one below, or add the page in Figma and re-crawl.' : 'An admin picks the page.'}
              </div>
            )}
            {d?.page?.nodes && <MiniMap nodes={d.page.nodes} slot={d.slot} view={view} canDrag={isAdmin} onDrop={(slot) => save({ file_key: d.route.file_key, page_id: d.route.page_id, slot })} />}
            {isAdmin && (
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="sw-btn ghost small" onClick={openPicker}>Pick another page…</button>
                {d?.route?.rule === 'override' && <button type="button" className="sw-btn ghost small" onClick={reset}><RotateCcw size={12} /> Swipe’s pick</button>}
                {d?.figma_url && d.figma_url !== '#' && <a className="sw-btn ghost small" href={d.figma_url} target="_blank" rel="noopener noreferrer">Open page in Figma <ExternalLink size={12} /></a>}
                {isAdmin && d?.page?.nodes && <span className="sw-note">Drag the yellow outline to move it.</span>}
              </div>
            )}
            {picking && (
              <div className="flex flex-wrap items-center gap-2">
                <select className="sw-input text-[13px] flex-1 min-w-[220px]" defaultValue="" onChange={(e) => { const [file_key, page_id] = e.target.value.split('|'); if (page_id) { setPicking(false); save({ file_key, page_id }); } }}>
                  <option value="">{pages ? 'Choose a page…' : 'Loading pages…'}</option>
                  {(pages || []).map(f => (
                    <optgroup key={f.file_key} label={f.name}>
                      {f.pages.map(p => <option key={p.page_id} value={`${f.file_key}|${p.page_id}`}>{p.group ? `${p.group} › ` : ''}{p.label}</option>)}
                    </optgroup>
                  ))}
                </select>
                <button type="button" className="sw-btn ghost small" onClick={() => setPicking(false)}>Cancel</button>
              </div>
            )}
            {d?.section_name && (
              <>
                <div className="sw-label">Section</div>
                <div className="text-[14px] font-medium break-words">{d.section_name}</div>
                <div className="sw-label">{d.frames.length} frames · {d.variants} cop{d.variants === 1 ? 'y' : 'ies'} × {d.sizes.length} sizes · {d.layout.width} × {d.layout.height} px</div>
                <div className="flex items-end gap-1.5 flex-wrap">
                  {d.sizes.map(s => { const [w, h] = s.split('x').map(Number); return <div key={s} className="flex flex-col items-center gap-1"><Print w={w} h={h} size={34} /><span className="sw-note text-[11px]">{s}</span></div>; })}
                </div>
                <ul className="sw-names">{d.frames.map(f => <li key={f.name} title={f.name}>{f.name}</li>)}</ul>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
