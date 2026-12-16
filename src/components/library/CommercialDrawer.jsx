import { useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { X, Download, Copy, Check, Loader2, Play, ExternalLink, Tv, Smartphone, Music, Film, Globe, FolderOpen, Link2, ChevronRight } from 'lucide-react';
import { download, libraryApi } from '../../lib/libraryService';
import { MediaLightbox } from '../studio/TaskThumb';
import { posterOf, Poster, fmtSize, sourceOf } from './parts';
import { onAir, previewOf, aspectsOf } from './Catalog';

const ASPECT_BOX = { '9:16': [9, 16], '4:5': [4, 5], '1:1': [1, 1], '16:9': [16, 9] };
const ASPECT_USE = { '9:16': 'Stories, Reels, Shorts', '4:5': 'Feed', '1:1': 'Feed (square)', '16:9': 'YouTube, landscape' };
const shortDate = (d) => (d ? new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');

/** A labelled button: Download the file (it stays in Dropbox / Drive; we hand you a direct link). */
function DownloadButton({ item, onError, primary }) {
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" disabled={busy} className={`trk-btn !py-1.5 !text-[12px] ${primary ? 'primary' : ''}`}
      onClick={async () => { setBusy(true); try { await download(item); } catch (e) { onError?.(e.message); } finally { setBusy(false); } }}>
      {busy ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />} Download
    </button>
  );
}
function CopyLinkButton({ url, label = 'Copy link' }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="trk-btn !py-1.5 !text-[12px]" title={url} aria-label={label}
      onClick={() => navigator.clipboard?.writeText(url).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }).catch(() => {})}>
      {done ? <Check size={13} style={{ color: '#2fd38a' }} /> : <Copy size={13} />} {done ? 'Copied' : label}
    </button>
  );
}
const LinkOut = ({ href, icon: Icon = ExternalLink, children }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="trk-btn !py-1.5 !text-[12px]"><Icon size={13} />{children}</a>
);
function AspectShape({ aspect }) {
  const [w, h] = ASPECT_BOX[aspect] || [16, 9];
  const k = 22 / Math.max(w, h);
  return <span className="inline-block rounded-[3px] flex-none" style={{ width: w * k, height: h * k, border: '1.5px solid currentColor', opacity: 0.8 }} />;
}
function Section({ icon: Icon, title, hint, children, right }) {
  return (
    <section className="trk-section">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 mb-3">
        <Icon size={15} className="trk-muted self-center" />
        <h3 className="text-[16px] font-bold">{title}</h3>
        {hint && <span className="text-[12px] trk-dim">{hint}</span>}
        {right && <span className="ml-auto">{right}</span>}
      </div>
      {children}
    </section>
  );
}

/** The commercial, playing: a web copy (the TV master itself is usually a multi-GB ProRes). */
function Player({ e }) {
  const clip = previewOf(e);
  const poster = posterOf([...(clip ? [clip] : []), ...e.items, ...e.digital]) || e.items[0] || { file_kind: 'video' };
  const [src, setSrc] = useState(null);
  const [state, setState] = useState('idle');
  const play = async () => {
    setState('loading');
    try { const r = await libraryApi.downloadUrl(clip.id); setSrc(r?.url || null); setState(r?.url ? 'playing' : 'failed'); } catch { setState('failed'); }
  };
  return (
    <div className="mt-5 relative w-full aspect-video rounded-2xl overflow-hidden" style={{ background: '#030b2e' }}>
      {src
        ? <video src={src} controls autoPlay playsInline className="absolute inset-0 w-full h-full object-contain bg-black" onError={() => { setSrc(null); setState('failed'); }} />
        : <Poster item={poster} className="absolute inset-0 w-full h-full" icon={Film} />}
      {!src && clip && state !== 'failed' && (
        <button type="button" onClick={play} className="absolute inset-0 flex items-center justify-center group" aria-label={`Watch ${e.title}`} style={{ background: 'rgba(3,11,46,.25)' }}>
          <span className="flex items-center gap-2 px-5 py-3 rounded-full bg-white text-[#030b2e] font-bold text-[14px] shadow-xl group-hover:scale-105 transition-transform">
            {state === 'loading' ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} fill="currentColor" />} Watch
          </span>
        </button>
      )}
      {!src && (!clip || state === 'failed') && (
        <span className="absolute left-3 bottom-3 text-[12px] px-3 py-1.5 rounded-full" style={{ background: 'rgba(3,11,46,.8)' }}>
          {state === 'failed' ? 'Couldn’t play it here — download it below.' : 'No web copy to play — download the file below.'}
        </span>
      )}
    </div>
  );
}

/** One market's TV file: market, code, landing page — Download / Copy link. (A CP-added master: its file name.) */
function TvFileRow({ it, onError }) {
  if (!it.market && !it.code && !it.landing_url) {
    return (
      <div className="trk-glass px-3.5 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-semibold truncate" title={it.file_name || it.title}>{it.file_name || it.title}</span>
          <span className="block text-[11px] trk-dim">{[it.specs?.aspect, it.ext?.toUpperCase(), fmtSize(it.size_bytes), sourceOf(it.url)].filter(Boolean).join(' · ')}</span>
        </span>
        <span className="flex items-center gap-1.5 flex-none">
          <DownloadButton item={it} onError={onError} primary />
          <CopyLinkButton url={it.url} />
        </span>
      </div>
    );
  }
  return (
    <div className="trk-glass px-3.5 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-2">
      <span className="flex items-center gap-2 w-[70px] flex-none">
        {it.on_air && <span className="w-2 h-2 rounded-full flex-none" style={{ background: '#2fd38a' }} title="On air" />}
        <span className="text-[14px] font-bold">{it.market || 'File'}</span>
      </span>
      <span className="min-w-[110px] flex-none">
        <span className="block trk-label !text-[10px]">Promo code</span>
        <span className="text-[13px] font-mono">{it.code || '—'}</span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block trk-label !text-[10px]">Landing page</span>
        {it.landing_url
          ? <a href={it.landing_url} target="_blank" rel="noopener noreferrer" className="trk-link text-[13px] inline-flex items-center gap-1 max-w-full"><Globe size={12} className="flex-none" /><span className="truncate">{it.vanity || it.landing_url}</span></a>
          : <span className="text-[13px] trk-dim">{it.vanity || '—'}</span>}
      </span>
      <span className="text-[11px] trk-dim flex-none">{[it.ext?.toUpperCase(), fmtSize(it.size_bytes), sourceOf(it.url)].filter(Boolean).join(' · ')}</span>
      <span className="flex items-center gap-1.5 flex-none">
        <DownloadButton item={it} onError={onError} primary />
        <CopyLinkButton url={it.url} />
      </span>
    </div>
  );
}

/** One digital file: its size (9:16 …), what it's for — Watch / Download. */
function DigitalFile({ it, title, onWatch, onError }) {
  const a = it.specs?.aspect;
  return (
    <div className="flex items-center gap-3 rounded-xl px-3 py-2" style={{ background: 'rgba(255,255,255,.04)', border: '1px solid var(--trk-line)' }}>
      <span className="w-6 flex justify-center flex-none trk-muted">{a ? <AspectShape aspect={a} /> : <Film size={16} />}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-bold">{a || it.file_name || title}{it.specs?.language && <span className="trk-chip gray !text-[10px] !px-1.5 !py-0 ml-2">{it.specs.language}</span>}</span>
        <span className="block text-[11px] trk-dim truncate">{[a && ASPECT_USE[a], fmtSize(it.size_bytes)].filter(Boolean).join(' · ')}</span>
      </span>
      {it.file_kind === 'video' && <button type="button" className="trk-btn !py-1.5 !text-[12px]" onClick={() => onWatch(it)}><Play size={13} /> Watch</button>}
      <DownloadButton item={it} onError={onError} />
    </div>
  );
}

/** A Monday ticket's folder of digital versions (or the CP's own), its files by spot and size. */
function DigitalGroup({ ticket, files, e, commercials, canEdit, onLink, onWatch, onError }) {
  const variants = [...new Map(files.map(f => [f.specs?.variant || '', null])).keys()];
  const sorted = (list) => [...list].sort((a, b) => ['9:16', '4:5', '1:1', '16:9'].indexOf(a.specs?.aspect) - ['9:16', '4:5', '1:1', '16:9'].indexOf(b.specs?.aspect));
  const [moving, setMoving] = useState(false);
  return (
    <div className="trk-glass p-3.5">
      {ticket ? (
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-semibold truncate" title={ticket.name}>{ticket.name}</div>
            <div className="text-[11px] trk-dim">
              Monday ticket{ticket.ticket_updated_at ? ` · ${shortDate(ticket.ticket_updated_at)}` : ''}{ticket.match?.why ? ` · linked: ${ticket.match.why}` : ''}
            </div>
          </div>
          {ticket.folder_url && <LinkOut href={ticket.folder_url} icon={FolderOpen}>Dropbox folder</LinkOut>}
          {ticket.frame_url && <LinkOut href={ticket.frame_url}>Frame.io</LinkOut>}
          {ticket.monday_url && <LinkOut href={ticket.monday_url}>Monday</LinkOut>}
        </div>
      ) : (
        <div className="text-[12px] trk-dim mb-3">Added in CP</div>
      )}
      {!files.length && (
        <div className="text-[12px] trk-muted">{ticket?.error ? `${ticket.error}.` : 'The folder has no videos yet.'}</div>
      )}
      <div className="flex flex-col gap-3">
        {variants.map(v => {
          const list = sorted(files.filter(f => (f.specs?.variant || '') === v));
          return (
            <div key={v || '-'}>
              {variants.length > 1 && <div className="trk-label !text-[10px] mb-1.5">{v || 'Other'}</div>}
              <div className="flex flex-col gap-1.5">{list.map(f => <DigitalFile key={f.id} it={f} title={e.title} onWatch={onWatch} onError={onError} />)}</div>
            </div>
          );
        })}
      </div>
      {ticket && canEdit && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-[12px]">
          {!moving ? (
            <button type="button" className="trk-link" onClick={() => setMoving(true)}>Not this commercial’s? Move them…</button>
          ) : (
            <>
              <select autoFocus className="trk-input !w-auto max-w-full !py-1 !text-[12px]" defaultValue=""
                onChange={(ev) => { const v = ev.target.value; if (!v) return; setMoving(false); onLink(ticket, v === '__none' ? { groups: [] } : { groups: [v] }); }}>
                <option value="">Move these digital versions to…</option>
                {commercials.filter(c => c.gid !== e.gid).map(c => <option key={c.key} value={c.gid}>{c.label}</option>)}
                <option value="__none">— no commercial (unlink)</option>
              </select>
              <button type="button" className="trk-link" onClick={() => setMoving(false)}>Cancel</button>
            </>
          )}
          {ticket.locked && <button type="button" className="trk-link trk-dim" onClick={() => onLink(ticket, { auto: true })}>Let the sync decide again</button>}
        </div>
      )}
    </div>
  );
}

/**
 * A commercial's page (Tomer, 16 Dec 2026: "too many buttons — where do I click to do what?"). Watch it; then its files,
 * each with a labelled button: TV versions (one per market, for broadcast), digital versions (for Meta, YouTube & social —
 * from its Monday "Digital Versions" ticket), sound stems. Editors also link it to a production / move digital versions here.
 */
export default function CommercialDrawer({ e, commercials, productions, canEdit, onClose, onOpenProduction, onMove, onLink, onError }) {
  const [watch, setWatch] = useState(null);
  useEffect(() => {
    const k = (ev) => { if (ev.key === 'Escape' && !document.querySelector('[data-lightbox]')) onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const live = onAir(e);
  const play = async (it) => {
    try { const r = await libraryApi.downloadUrl(it.id); if (r?.url) setWatch({ media: { play: r.url, thumb: it.thumb_url || null, kind: 'video', source: 'dropbox', wip: false }, title: `${e.title} · ${it.specs?.aspect || ''}` }); } catch (err) { onError?.(err.message); }
  };
  // Digital versions by where they came from: each Monday ticket's folder, then the ones added in CP
  const byTicket = new Map(e.tickets.map(t => [t.id, []]));
  const cp = [];
  for (const f of e.digital) { if (f.specs?.ticket && byTicket.has(f.specs.ticket)) byTicket.get(f.specs.ticket).push(f); else if (f.specs?.ticket) { byTicket.set(f.specs.ticket, [f]); } else cp.push(f); }
  const ticketOf = (id) => e.tickets.find(t => t.id === id) || null;
  const aspects = aspectsOf(e.digital);

  return (
    <div className="fixed inset-0 z-[70] flex justify-end" onClick={onClose} style={{ background: 'rgba(3,11,46,.55)' }}>
      <aside className="trk trk-drawer h-full w-full max-w-[820px] overflow-y-auto trk-scroll" onClick={ev => ev.stopPropagation()} role="dialog" aria-label={e.title}>
        <div className="p-6 md:p-8">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <div className="trk-eyebrow">{[e.product || (e.sale ? 'Sale' : 'All products'), e.duration && `${e.duration}s`, e.production ? e.production.id : 'Before 2026'].filter(Boolean).join(' · ')}</div>
              <h2 className="trk-title text-[44px] md:text-[56px] mt-2 leading-none">{e.title}</h2>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px] trk-muted">
                {live && <span className="trk-chip green"><span className="w-1.5 h-1.5 rounded-full bg-current" />On air</span>}
                {e.notes && <span>{e.notes}</span>}
              </div>
            </div>
            <button type="button" onClick={onClose} className="trk-btn !p-2" aria-label="Close"><X size={16} /></button>
          </div>

          {!e.productionOnly && <Player e={e} />}

          {e.items.length > 0 && (
            <Section icon={Tv} title={`TV versions · ${e.items.length}`} hint="for broadcast — one file per market">
              <div className="flex flex-col gap-2">{e.items.map(it => <TvFileRow key={it.id} it={it} onError={onError} />)}</div>
            </Section>
          )}

          <Section icon={Smartphone} title={`Digital versions${e.digital.length ? ` · ${e.digital.length}` : ''}`}
            hint={aspects.length ? `for Meta, YouTube & social — ${aspects.join(', ')}` : 'for Meta, YouTube & social'}>
            <div className="flex flex-col gap-2">
              {[...byTicket.entries()].map(([tid, files]) => (
                <DigitalGroup key={tid} ticket={ticketOf(tid) || { id: tid, name: 'Monday ticket', locked: false }} files={files} e={e}
                  commercials={commercials} canEdit={canEdit} onLink={onLink} onWatch={play} onError={onError} />
              ))}
              {cp.length > 0 && <DigitalGroup ticket={null} files={cp} e={e} commercials={commercials} canEdit={false} onWatch={play} onError={onError} />}
              {!byTicket.size && !cp.length && (
                <div className="text-[13px] trk-muted">
                  No digital versions linked yet. They come from the “Digital Versions” ticket on the Video Projects board (its Dropbox column).
                </div>
              )}
            </div>
          </Section>

          {e.sound.length > 0 && (
            <Section icon={Music} title={`Sound stems · ${e.sound.length}`} hint="music, dialogue, M&E — for re-edits">
              <div className="flex flex-col gap-1.5">
                {e.sound.map(it => (
                  <div key={it.id} className="flex items-center gap-3 rounded-xl px-3 py-2" style={{ background: 'rgba(255,255,255,.04)', border: '1px solid var(--trk-line)' }}>
                    <Music size={15} className="trk-muted flex-none" />
                    <span className="min-w-0 flex-1 text-[13px] font-semibold truncate" title={it.file_name || it.title}>{it.title}</span>
                    <span className="text-[11px] trk-dim flex-none">{fmtSize(it.size_bytes)}</span>
                    <DownloadButton item={it} onError={onError} />
                  </div>
                ))}
              </div>
            </Section>
          )}

          <Section icon={Link2} title="Production">
            {e.production ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[13px] min-w-0 flex-1">{e.production.id} · {e.production.name}</span>
                <button type="button" className="trk-btn !py-1.5 !text-[12px]" onClick={() => onOpenProduction(e.production)}>All its files<ChevronRight size={13} /></button>
                <RouterLink to={`/production/${encodeURIComponent(e.production.id)}`} className="trk-btn !py-1.5 !text-[12px]"><ExternalLink size={13} /> Open in CP</RouterLink>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                <span className="trk-muted flex-1 min-w-[200px]">Before 2026 — from the TV Commercials sheet, no CP production.</span>
                {canEdit && (
                  <>
                    {(e.suggestions || []).slice(0, 1).map(sg => (
                      <button key={sg.id} type="button" className="trk-btn !py-1.5 !text-[12px]" title={sg.why || undefined} onClick={() => onMove(e, sg.id)}>Link to {sg.id} · {sg.name}</button>
                    ))}
                    <select value="" className="trk-input !w-auto max-w-[220px] !py-1 !text-[12px]" onChange={(ev) => ev.target.value && onMove(e, ev.target.value)}>
                      <option value="">{e.suggestions?.length ? 'Another production…' : 'Link to a production…'}</option>
                      {productions.map(x => <option key={x.id} value={x.id}>{x.id} · {x.name}</option>)}
                    </select>
                  </>
                )}
              </div>
            )}
          </Section>
        </div>
      </aside>
      {watch && <span data-lightbox onClick={ev => ev.stopPropagation()}><MediaLightbox media={watch.media} title={watch.title} onClose={() => setWatch(null)} /></span>}
    </div>
  );
}
