// Team Weekly (Tomer, 25 Nov 2026: "see the latest Creative Weeklys — team version — no editing permission"). The team deck
// of each week; opens in the presenter view (read-only). The server only gives the Creative team team decks.
// 29 Nov 2026: every week has a cover made of what the team shipped, past weeks sit in a grid, and "Jump to my slide"
// opens the deck on your own work.
import { useEffect, useState } from 'react';
import { Presentation, Loader2, Play, Film, PenTool, CircleCheck, UserRound } from 'lucide-react';
import CreativeShell from '../../components/creative-team/CreativeShell';
import { creativeApi } from '../../lib/creativeReportService';
import { studioApi } from '../../lib/studioService';
import { meApi } from '../../lib/meService';

const weekLabel = (r) => r.week_label || (r.week_start ? `Week of ${new Date(`${String(r.week_start).slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}` : 'Week');
const coverUrls = (r) => (r.cover?.fixture || (r.cover?.ids || []).map(id => `/api/creative-reports/m/${r.id}/item/${encodeURIComponent(id)}/thumb?mt=${encodeURIComponent(r.cover.token)}`));

/** A mosaic of the week's delivered work; pictures that don't load quietly drop out. */
function Mosaic({ r, count = 6, className = '' }) {
  const [gone, setGone] = useState({});
  const urls = coverUrls(r).filter(u => !gone[u]).slice(0, count);
  if (!urls.length) return null;
  return (
    <div className={`grid grid-cols-3 gap-1.5 ${className}`} aria-hidden="true">
      {urls.map(u => (
        <span key={u} className="relative aspect-[4/5] rounded-lg overflow-hidden bg-white/10">
          <img src={u} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover" onError={() => setGone(g => ({ ...g, [u]: true }))} />
        </span>
      ))}
    </div>
  );
}

export default function TeamWeekly() {
  const [list, setList] = useState(null);
  const [err, setErr] = useState(null);
  const [me, setMe] = useState(null);
  useEffect(() => {
    meApi.pageView('Team Weekly');
    creativeApi.list().then(r => setList((r.reports || []).filter(x => x.deck === 'team').sort((a, b) => String(b.week_start).localeCompare(String(a.week_start)))))
      .catch(e => setErr(e.message));
    studioApi.myTasks().then(d => setMe(d?.me?.id || null)).catch(() => setMe(null));
  }, []);
  const [latest, ...older] = list || [];
  const present = (r, mine) => `/creative-reports/${r.id}/present${mine && me ? `?person=${encodeURIComponent(me)}` : ''}`;
  return (
    <CreativeShell eyebrow="Creative Weekly" title="Team Weekly" sub="The team’s week — what we shipped, what’s next, who’s on what. Every Sunday.">
      {err && <div className="text-red-600 text-sm">{err}</div>}
      {!list && !err && <div className="py-20 text-center text-gray-400"><Loader2 className="inline animate-spin" /></div>}
      {list && !list.length && <div className="rounded-3xl border border-dashed border-gray-200 py-16 text-center text-gray-500">No team weekly yet — it’s made on Sunday.</div>}
      {latest && (
        <div className="rounded-3xl p-6 sm:p-7 text-white relative overflow-hidden shadow-lg flex flex-col md:flex-row gap-6" style={{ background: 'linear-gradient(135deg,#030b2e 0%,#1a1f6b 55%,#0808f8 100%)' }}>
          <div className="flex-1 min-w-0 relative z-[1]">
            <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-white/60">Latest</div>
            <div className="mt-1 text-[34px] sm:text-[44px] font-black uppercase leading-none" style={{ fontFamily: '"Sofia Sans Extra Condensed", sans-serif' }}>{weekLabel(latest)}</div>
            <div className="mt-3 flex flex-wrap gap-2 text-[13px]">
              <span className="flex items-center gap-1.5 bg-white/10 rounded-full px-3 py-1"><CircleCheck size={13} /> {latest.totals?.delivered ?? 0} delivered</span>
              <span className="flex items-center gap-1.5 bg-white/10 rounded-full px-3 py-1"><Film size={13} /> {latest.totals?.video ?? 0} video</span>
              <span className="flex items-center gap-1.5 bg-white/10 rounded-full px-3 py-1"><PenTool size={13} /> {latest.totals?.design ?? 0} design</span>
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              <a href={present(latest)} className="inline-flex items-center gap-2 bg-white text-[#030b2e] font-bold text-sm px-4 py-2.5 rounded-xl hover:scale-[1.02] transition-transform"><Play size={15} /> Watch it</a>
              {me && <a href={present(latest, true)} className="inline-flex items-center gap-2 border border-white/30 font-semibold text-sm px-4 py-2.5 rounded-xl hover:bg-white/10"><UserRound size={15} /> Jump to my slide</a>}
            </div>
          </div>
          <a href={present(latest)} className="md:w-[300px] flex-none relative z-[1]" aria-label={`Watch ${weekLabel(latest)}`}><Mosaic r={latest} /></a>
          <Presentation size={180} className="absolute -right-6 -bottom-8 text-white/[0.05]" />
        </div>
      )}
      {older.length > 0 && (
        <>
          <div className="mt-8 mb-3 text-[12px] font-bold uppercase tracking-[0.16em] text-gray-400">Past weeks</div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {older.map(r => (
              <div key={r.id} className="group rounded-2xl border border-gray-200 bg-white overflow-hidden hover:border-[#0808f8]/40 hover:shadow-md transition-all">
                <a href={present(r)} className="block p-3 pb-0" style={{ background: 'linear-gradient(180deg,#030b2e, #0d1a6e)' }}>
                  <Mosaic r={r} className="pb-3" />
                  {!coverUrls(r).length && <div className="h-24 flex items-center justify-center text-white/30"><Presentation size={36} /></div>}
                </a>
                <div className="p-4">
                  <a href={present(r)} className="font-bold text-[#030b2e] hover:text-[#0808f8]">{weekLabel(r)}</a>
                  <div className="text-[12.5px] text-gray-500 mt-1">{r.totals?.delivered ?? 0} delivered · {r.totals?.video ?? 0} video · {r.totals?.design ?? 0} design</div>
                  {me && <a href={present(r, true)} className="mt-2 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#0808f8] hover:underline"><UserRound size={13} /> My slide</a>}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </CreativeShell>
  );
}
