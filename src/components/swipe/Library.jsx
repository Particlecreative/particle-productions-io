import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { swipeApi } from '../../lib/swipeService';

const STATUS = { built: 'Built', learning: 'Learning', off: 'Off' };

/** /swipe/library — the layouts the team used in 2026, recognised from section names, with real past sections. */
export default function Library() {
  const [lib, setLib] = useState(null);
  const [error, setError] = useState(null);
  const [thumbs, setThumbs] = useState({});

  useEffect(() => { swipeApi.library().then(setLib).catch(setError); }, []);
  useEffect(() => {
    if (!lib) return;
    const byFile = {};
    for (const a of lib.archetypes) for (const e of a.examples) (byFile[e.file_key] ||= []).push(e.id);
    Object.entries(byFile).forEach(([file, ids]) => {
      for (let i = 0; i < ids.length; i += 12) {
        swipeApi.thumbs(file, ids.slice(i, i + 12)).then(r => setThumbs(t => ({ ...t, ...r.thumbs }))).catch(() => null);
      }
    });
  }, [lib]);

  if (error) return <div className="sw-panel p-4 text-sm" style={{ color: 'var(--sw-kill)' }}>{error.message}</div>;
  if (!lib) return <div className="sw-panel p-10 text-center"><Loader2 className="animate-spin inline" size={18} /></div>;
  if (!lib.version) return <div className="sw-panel p-6 sw-note">The library fills in after the first crawl of the MEDIA files (backpanel → Learned structure).</div>;

  const max = Math.max(...lib.archetypes.map(a => a.count), 1);
  return (
    <div className="flex flex-col gap-4">
      <p className="sw-note max-w-[72ch]">Read from {lib.sections} section names in the 2026 MEDIA files. {lib.unclassified} didn’t read as any of these by name — the deal still learns from them. Nothing is <b>Built</b> yet: templates come in the next build phase.</p>
      <div className="sw-wall">
        {lib.archetypes.map(a => (
          <article key={a.key} className="sw-arch">
            <div className="flex items-start gap-2">
              <h3 className="sw-display sw-arch-name">{a.name}</h3>
              <span className={`sw-status ${a.status} ml-auto`}>{STATUS[a.status] || a.status}</span>
            </div>
            <div className="sw-thumbs">
              {[0, 1, 2].map(i => {
                const e = a.examples[i];
                const url = e && thumbs[e.id];
                return (
                  <div key={i} className="sw-print" title={e ? `${e.page} · ${e.name}` : ''}>
                    {url ? <img src={url} alt={e.name} loading="lazy" /> : null}
                  </div>
                );
              })}
            </div>
            <div>
              <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--sw-card)' }}>
                <div className="h-full rounded-full" style={{ width: `${(a.count / max) * 100}%`, background: 'var(--sw-ink)' }} />
              </div>
              <div className="flex justify-between mt-1.5 text-[12px]" style={{ color: 'var(--sw-muted)' }}>
                <span>{a.count} section{a.count === 1 ? '' : 's'} in 2026 · {Math.round(a.share * 100)}%</span>
                <span>{a.win_rate == null ? 'AfterLife: soon' : `${Math.round(a.win_rate * 100)}% win`}</span>
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
