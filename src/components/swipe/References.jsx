import { useEffect, useRef, useState } from 'react';
import { ImageOff, Plus, X, Loader2, AlertTriangle, Link2, ExternalLink } from 'lucide-react';
import { swipeApi } from '../../lib/swipeService';

/** An image from the Swipe API (it needs the sign-in header, so it's fetched as a blob). */
export function AuthImg({ src, alt, className }) {
  const [url, setUrl] = useState(null);
  const [bad, setBad] = useState(false);
  useEffect(() => {
    let gone = false; let made = null;
    const t = localStorage.getItem('cp_auth_token');
    fetch(src, { headers: t ? { Authorization: `Bearer ${t}` } : {} })
      .then(r => (r.ok ? r.blob() : Promise.reject())).then(b => { if (!gone) { made = URL.createObjectURL(b); setUrl(made); } })
      .catch(() => !gone && setBad(true));
    return () => { gone = true; if (made) URL.revokeObjectURL(made); };
  }, [src]);
  if (bad) return <span className={`${className} flex items-center justify-center`} style={{ background: 'var(--sw-card)' }}><ImageOff size={14} style={{ color: 'var(--sw-faint)' }} /></span>;
  return url ? <img src={url} alt={alt} className={className} /> : <span className={className} style={{ background: 'var(--sw-card)' }} />;
}

/** Shrink a photo in the browser to ≤ 2000 px JPEG, so any upload fits. → { name, mime, base64 } */
function shrink(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 2000 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const data = c.toDataURL('image/jpeg', 0.88);
      URL.revokeObjectURL(img.src);
      resolve({ name: file.name, mime: 'image/jpeg', base64: data.split(',')[1] });
    };
    img.onerror = () => reject(new Error('That file isn’t an image Swipe can read'));
    img.src = URL.createObjectURL(file);
  });
}

const Card = ({ thumb, chip, title, sub, href, onRemove }) => (
  <div className="flex items-center gap-3 rounded-xl p-2 hover:bg-[var(--sw-card)] group">
    {thumb}
    <span className="min-w-0 flex-1">
      <span className="sw-chip">{chip}</span>
      <span className="block text-[13px] font-semibold mt-1 truncate">{title}</span>
      {sub && <span className="block sw-note text-[12px] line-clamp-2">{sub}</span>}
    </span>
    {href && <a href={href} target="_blank" rel="noopener noreferrer" className="sw-note hover:text-[var(--sw-text)]" aria-label="Open"><ExternalLink size={13} /></a>}
    {onRemove && <button type="button" onClick={onRemove} className="sw-note hover:text-[var(--sw-kill)] opacity-0 group-hover:opacity-100" aria-label="Remove"><X size={14} /></button>}
  </div>
);

/**
 * The ticket's references, wherever they are: files on Monday, image links in the brief (Facebook Ad Library …),
 * Upspring ads, and ones added here. Drop an image or paste a link to add one (kept in Swipe; Monday isn't written).
 */
export default function References({ t, onChange, notify }) {
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState('');
  const [over, setOver] = useState(false);
  const input = useRef(null);
  const add = async (body) => {
    setBusy(true);
    try { onChange(await swipeApi.addReference(t.id, body)); setLink(''); notify('Reference added — the deal will use it'); } catch (e) { notify(e.message, true); } finally { setBusy(false); }
  };
  const files = async (list) => { for (const f of Array.from(list || []).slice(0, 3)) { try { await add(await shrink(f)); } catch (e) { notify(e.message, true); } } };
  const thumb = (node) => <span className="w-14 h-20 rounded-[2px] overflow-hidden flex-none">{node}</span>;
  const any = t.references?.length || t.linked?.length || t.upspring?.length || t.added?.length;
  return (
    <div className="flex flex-col gap-2"
      onDragOver={(e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); setOver(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); }}
      onDrop={(e) => { e.preventDefault(); setOver(false); files(e.dataTransfer.files); }}>
      {t.missing_files?.length > 0 && (
        <div className="rounded-xl px-3 py-2 text-[12.5px] flex items-start gap-2 sw-warn">
          <AlertTriangle size={14} className="flex-none mt-0.5" />
          <span>The brief mentions <b>{t.missing_files.join(', ')}</b>, but it isn’t attached on Monday. Drop the file below (or add it to Relevant Files on Monday) so the deal can see it.</span>
        </div>
      )}
      {(t.references || []).map(r => <Card key={`m${r.id}`} thumb={thumb(<a href={r.url} target="_blank" rel="noopener noreferrer"><img src={r.url} alt={r.name} className="w-full h-full object-cover" /></a>)} chip="Monday" title={r.name} />)}
      {(t.linked || []).map(l => (
        <Card key={l.url} thumb={thumb(l.ok ? <AuthImg src={`/api/swipe/link-image?u=${encodeURIComponent(l.url)}`} alt={l.host} className="w-full h-full object-cover" /> : <span className="w-full h-full flex items-center justify-center" style={{ background: 'var(--sw-card)' }}><Link2 size={14} style={{ color: 'var(--sw-faint)' }} /></span>)}
          chip="Link in the brief" title={l.host || 'link'} sub={l.ok ? 'Used as a reference' : `Not used: ${l.error}`} href={l.url} />
      ))}
      {(t.upspring || []).map(u => (
        <Card key={`u${u.id}`} thumb={thumb(u.thumbnail_url ? <img src={u.thumbnail_url} alt={u.title || u.id} className="w-full h-full object-cover" /> : null)}
          chip={`Upspring${u.media_type === 'video' ? ' · video' : ''}`} title={u.advertiser || u.id} sub={u.error ? `Couldn’t read it: ${u.error}` : u.title || u.hook || ''} href={u.link} />
      ))}
      {(t.added || []).map(r => (
        <Card key={`a${r.id}`} thumb={thumb(<AuthImg src={`/api/swipe/references/${r.id}/image`} alt={r.name} className="w-full h-full object-cover" />)}
          chip="Added in Swipe" title={r.name} sub={r.created_by ? `by ${r.created_by}` : ''} href={r.kind === 'url' ? r.url : null}
          onRemove={async () => { try { onChange(await swipeApi.removeReference(t.id, r.id)); } catch (e) { notify(e.message, true); } }} />
      ))}
      {!any && !t.missing_files?.length && <div className="sw-note flex items-center gap-1.5"><ImageOff size={14} /> No reference on the ticket.</div>}

      <div className={`rounded-xl border-2 border-dashed px-3 py-2.5 flex flex-col gap-2 transition-colors ${over ? 'border-[var(--sw-signal)] bg-[color-mix(in_srgb,var(--sw-signal)_6%,transparent)]' : 'border-[var(--sw-line)]'}`}>
        <div className="flex items-center gap-2 text-[13px]">
          <button type="button" className="sw-btn ghost small" onClick={() => input.current?.click()} disabled={busy}>{busy ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />} Add a reference</button>
          <span className="sw-note text-[12px]">or drop an image here</span>
          <input ref={input} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { files(e.target.files); e.target.value = ''; }} />
        </div>
        <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (link.trim()) add({ link: link.trim() }); }}>
          <input className="sw-input flex-1 !py-1.5 text-[13px]" value={link} onChange={e => setLink(e.target.value)} placeholder="…or paste an Upspring or image link" aria-label="Reference link" />
          <button type="submit" className="sw-btn small" disabled={busy || !link.trim()}>Add</button>
        </form>
      </div>
    </div>
  );
}
