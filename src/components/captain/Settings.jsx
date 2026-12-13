import { useCallback, useEffect, useState } from 'react';
import { Loader2, Link2, Unlink, Save, ArrowRight, BellOff, Hand, ExternalLink, Plus, X, RefreshCw } from 'lucide-react';
import { captainApi } from '../../lib/captainService';

const listToText = (a) => (a || []).join(', ');
const textToList = (s) => String(s || '').split(',').map(x => x.trim()).filter(Boolean);

function Conn({ name, ok, detail, children }) {
  return (
    <div className="trk-glass p-4 flex items-start gap-3">
      <span className="cc-dot mt-1.5" style={{ background: ok ? 'var(--trk-green)' : 'var(--trk-amber)' }} />
      <div className="min-w-0 flex-1">
        <div className="font-semibold">{name}</div>
        <div className="text-[13px] trk-muted mt-0.5 break-words">{detail}</div>
        {children}
      </div>
    </div>
  );
}

/** Connections, the posting switch, scope, engines. Editing is admin-only. */
export default function CaptainSettings({ notify, isAdmin, status, reloadStatus }) {
  const [s, setS] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(null);

  const load = useCallback(async () => {
    try { const r = await captainApi.settings(); setS(r.settings); setDraft(JSON.parse(JSON.stringify(r.settings))); } catch (e) { notify(e.message, true); }
  }, [notify]);
  useEffect(() => { load(); }, [load]);

  const connectFrameio = async () => {
    setBusy('fio');
    try { const { url } = await captainApi.frameioConnect(); window.location.href = url; } catch (e) { notify(e.message, true); setBusy(null); }
  };
  const disconnectFrameio = async () => {
    if (!window.confirm('Disconnect the Captain from Frame.io? Checks will stop until it’s connected again.')) return;
    setBusy('fio');
    try { await captainApi.frameioDisconnect(); reloadStatus(); } catch (e) { notify(e.message, true); } finally { setBusy(null); }
  };
  const setPosting = async (mode) => {
    if (mode === 'live' && !window.confirm('Go live? The Captain will comment on real Frame.io videos and Figma files and post on real Monday items.')) return;
    setBusy('posting');
    try { const r = await captainApi.saveSettings({ posting: { mode } }); setS(r.settings); setDraft(JSON.parse(JSON.stringify(r.settings))); reloadStatus(); notify(`Posting: ${mode === 'test' ? 'test files only' : mode}`); } catch (e) { notify(e.message, true); } finally { setBusy(null); }
  };
  const save = async () => {
    setBusy('save');
    try {
      const r = await captainApi.saveSettings({ scope: draft.scope, triggers: draft.triggers, engines: draft.engines, auto_versions: draft.auto_versions, insights: draft.insights });
      setS(r.settings); setDraft(JSON.parse(JSON.stringify(r.settings))); notify('Settings saved');
    } catch (e) { notify(e.message, true); } finally { setBusy(null); }
  };

  const set = (path, value) => setDraft(d => {
    const next = JSON.parse(JSON.stringify(d));
    let o = next; const keys = path.split('.');
    keys.slice(0, -1).forEach(k => { o = o[k]; });
    o[keys[keys.length - 1]] = value;
    return next;
  });

  if (!s || !draft) return <div className="p-8 text-center trk-muted"><Loader2 className="inline animate-spin" size={16} /></div>;
  const fio = status?.frameio || {};
  const dirty = JSON.stringify(draft) !== JSON.stringify(s);
  return (
    <div className="space-y-6">
      <div>
        <div className="trk-label mb-2">Connections — the Captain’s own accounts</div>
        <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-3">
          <Conn name="Frame.io" ok={fio.connected && !fio.error} detail={fio.connected ? `Connected as ${fio.user_name || '…'}${fio.account_name ? ` · ${fio.account_name}` : ''}${fio.error ? ` — ${fio.error}` : ''}` : 'Not connected. Sign in with the Captain’s Adobe ID (tomer@blurrskin.com) — not your own.'}>
            {isAdmin && (
              <div className="mt-2 flex gap-2">
                <button type="button" className="trk-btn !py-1.5" onClick={connectFrameio} disabled={busy === 'fio'}>{busy === 'fio' ? <Loader2 size={13} className="animate-spin" /> : <Link2 size={13} />} {fio.connected ? 'Reconnect' : 'Connect the Captain'}</button>
                {fio.connected && <button type="button" className="trk-btn !py-1.5" onClick={disconnectFrameio} disabled={busy === 'fio'}><Unlink size={13} /> Disconnect</button>}
              </div>
            )}
          </Conn>
          <Conn name="Figma" ok={status?.figma?.connected} detail={status?.figma?.connected ? `Connected as ${status.figma.user_name}` : status?.figma?.configured ? `Token problem — ${status?.figma?.error || 'check it'}` : 'No token on the server yet.'} />
          <Conn name="Monday" ok={status?.monday?.connected} detail={status?.monday?.connected ? `Posting as ${status.monday.user_name}` : 'The Captain’s Monday token isn’t on the server yet — save it as captain-monday-token.txt on your Desktop and ask Claude to install it.'} />
          <Conn name="AI" ok={status?.gemini?.configured} detail={`Video: ${s.engines.video.model} · Design: ${s.engines.design.model}`} />
        </div>
      </div>

      <AutopilotCard s={s} isAdmin={isAdmin} notify={notify} onSaved={(next) => { setS(next); setDraft(JSON.parse(JSON.stringify(next))); reloadStatus(); }} />

      <PricesCard s={s} isAdmin={isAdmin} notify={notify} onSaved={(next) => { setS(next); setDraft(JSON.parse(JSON.stringify(next))); }} />

      <div className="trk-glass p-5">
        <div className="trk-label">Posting switch</div>
        <p className="text-[13px] trk-muted mt-1 max-w-[760px]">Where the Captain may comment. <b>Test only</b> = the Captain Caption Test folder in Frame.io and the Captain Test Figma file; everything else is checked and shown here without commenting.</p>
        <div className="mt-3 trk-seg cc-switch">
          {[['off', 'Off'], ['test', 'Test only'], ['live', 'Live']].map(([k, l]) => (
            <button key={k} type="button" className={s.posting.mode === k ? 'on' : ''} disabled={!isAdmin || busy === 'posting'} onClick={() => setPosting(k)}>{l}</button>
          ))}
        </div>
      </div>

      <div className="trk-glass p-5 grid gap-4 md:grid-cols-2">
        <div className="md:col-span-2 trk-label">What gets checked</div>
        <label className="grid gap-1"><span className="text-[13px] font-semibold">🎬 Video departments</span>
          <input className="trk-input" disabled={!isAdmin} value={listToText(draft.scope.video_departments)} onChange={(e) => set('scope.video_departments', textToList(e.target.value))} /></label>
        <label className="grid gap-1"><span className="text-[13px] font-semibold">🎨 Design departments</span>
          <input className="trk-input" disabled={!isAdmin} value={listToText(draft.scope.design_departments)} onChange={(e) => set('scope.design_departments', textToList(e.target.value))} /></label>
        <label className="grid gap-1"><span className="text-[13px] font-semibold">Title keywords (any department)</span>
          <input className="trk-input" disabled={!isAdmin} value={listToText(draft.scope.title_keywords)} onChange={(e) => set('scope.title_keywords', textToList(e.target.value))} />
          <span className="text-[12px] trk-dim">Whole word, any case — “Meta” matches “Meta Ad”, not “Metallic”. TV is always skipped.</span></label>
        <div className="grid gap-1">
          <span className="text-[13px] font-semibold">Statuses that trigger a check</span>
          <div className="text-[13px] trk-muted">🎬 1st: {listToText(draft.triggers.video.first)} · 2nd: {listToText(draft.triggers.video.second)}</div>
          <div className="text-[13px] trk-muted">🎨 1st: {listToText(draft.triggers.design.first)} · 2nd: {listToText(draft.triggers.design.second)}</div>
        </div>
        <label className="grid gap-1"><span className="text-[13px] font-semibold">🎬 Video model</span>
          <input className="trk-input" disabled={!isAdmin} value={draft.engines.video.model} onChange={(e) => set('engines.video.model', e.target.value.trim())} /></label>
        <label className="grid gap-1"><span className="text-[13px] font-semibold">🎨 Design model</span>
          <input className="trk-input" disabled={!isAdmin} value={draft.engines.design.model} onChange={(e) => set('engines.design.model', e.target.value.trim())} /></label>
        <label className="inline-flex items-center gap-2 text-[13px]"><input type="checkbox" disabled={!isAdmin} checked={!!draft.auto_versions.video} onChange={(e) => set('auto_versions.video', e.target.checked)} /> Check new video rounds automatically</label>
        <label className="inline-flex items-center gap-2 text-[13px]"><input type="checkbox" disabled={!isAdmin} checked={!!draft.auto_versions.design} onChange={(e) => set('auto_versions.design', e.target.checked)} /> Check design changes automatically</label>
        {isAdmin && (
          <div className="md:col-span-2">
            <button type="button" className="trk-btn primary" onClick={save} disabled={!dirty || busy === 'save'}>{busy === 'save' ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} Save settings</button>
          </div>
        )}
      </div>
    </div>
  );
}

const ago = (iso) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
const STATUS_TONE = { 'Approved': 'var(--trk-green)', 'Fixes Round': 'var(--trk-amber)', 'For Approval': 'var(--trk-blue, #4a55ff)' };

function Step({ tone, children }) {
  return <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[12.5px] font-semibold whitespace-nowrap" style={{ background: 'var(--trk-glass-hi)', color: tone || 'inherit' }}>{children}</span>;
}

const firstName = (n) => String(n || '').split(' ')[0];

/** Tomer, 1 Dec 2026: "notes only for Aviad, Anton and Tom's requests — the rest should be autopilot". */
function NotesOnlyFor({ list, isAdmin, busy, onChange, label = 'Notes only on tickets requested by', empty = 'nobody — he moves every ticket', addMsg = (p) => `Notes only on ${firstName(p.name)}’s tickets`, removeMsg = (p) => `${firstName(p.name)}’s tickets: he moves the status again` }) {
  const [people, setPeople] = useState(null);
  const [adding, setAdding] = useState(false);
  const open = () => { setAdding(true); if (!people) captainApi.people().then(r => setPeople(r.people || [])).catch(() => setPeople([])); };
  const ids = new Set(list.map(p => String(p.id)));
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <span className="text-[13px] font-semibold">{label}</span>
      {list.length ? list.map(p => (
        <span key={p.id} className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-1 rounded-full text-[12.5px] font-semibold" style={{ background: 'var(--trk-glass-hi)' }}>
          {p.name}
          {isAdmin && <button type="button" aria-label={`Remove ${p.name}`} className="trk-dim" disabled={busy} onClick={() => onChange(list.filter(x => String(x.id) !== String(p.id)), removeMsg(p))}><X size={12} /></button>}
        </span>
      )) : <span className="trk-muted text-[13px]">{empty}</span>}
      {isAdmin && (adding ? (
        <select autoFocus className="trk-input !py-1 text-[12.5px] !w-auto" defaultValue="" disabled={!people || busy} onBlur={() => setAdding(false)}
          onChange={(e) => { const p = (people || []).find(x => x.id === e.target.value); setAdding(false); if (p) onChange([...list, p], addMsg(p)); }}>
          <option value="" disabled>{people ? 'Pick a person…' : 'Loading people…'}</option>
          {(people || []).filter(p => !ids.has(p.id)).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      ) : <button type="button" className="trk-btn !py-1" disabled={busy} onClick={open}><Plus size={12} /> Add a person</button>)}
    </div>
  );
}

const readAgo = (iso) => {
  if (!iso) return '';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
const usd = (n) => (n == null ? '' : Math.round(n * 100) % 100 === 0 ? `$${Math.round(n)}` : `$${Number(n).toFixed(2)}`);

/**
 * Prices (Tomer, 13 Dec 2026): every price in an ad is checked against Particle's price sheet at the ticket's sale %;
 * a wrong one gets a note on the file and a Monday update tagging the designer / editor + the people listed here.
 * "Check a whole campaign" runs the same check over every ticket of a campaign in any status (dry run first).
 */
function PricesCard({ s, isAdmin, notify, onSaved }) {
  const pl = s.price_list || { url: null, enabled: true, ping: [] };
  const [info, setInfo] = useState(null);
  const [url, setUrl] = useState(pl.url || '');
  const [busy, setBusy] = useState(null);
  const [showList, setShowList] = useState(false);
  const [match, setMatch] = useState('New Year 2027');
  const [job, setJob] = useState(null);
  const load = useCallback((fresh = false) => captainApi.priceList(fresh).then(setInfo).catch(e => setInfo({ error: e.message, products: [] })), []);
  useEffect(() => { load(); }, [load, pl.url]);
  useEffect(() => { setUrl(pl.url || ''); }, [pl.url]);
  const save = async (patch, msg) => {
    setBusy(Object.keys(patch)[0]);
    try { const r = await captainApi.saveSettings({ price_list: { ...pl, ...patch } }); onSaved(r.settings); notify(msg); load(true); } catch (e) { notify(e.message, true); } finally { setBusy(null); }
  };
  const pingNames = (pl.ping || []).map(p => firstName(p.name)).join(', ').replace(/, ([^,]*)$/, ' and $1');
  const run = async (dry) => {
    const m = match.trim();
    if (!dry && !window.confirm(`Check every “${m}” ticket and, for each wrong price:\n\n• leave a note on the Figma / Frame.io file\n• post a Monday update tagging the designer or editor${pingNames ? ` and ${pingNames}` : ''}\n\nNo statuses move. Notes he already left aren’t posted again.`)) return;
    setBusy(dry ? 'dry' : 'live');
    try {
      const { id } = await captainApi.priceSweep({ match: m, dry });
      let j = { state: 'running', done: 0, total: null, match: m, dry };
      setJob(j);
      while (j.state === 'running') {
        await new Promise(r => setTimeout(r, 2500));
        j = await captainApi.priceSweepStatus(id);
        setJob(j);
      }
      if (j.state === 'error') notify(j.error, true);
      else notify(dry ? `Dry run done — ${j.result.totals.wrong_prices} wrong price${j.result.totals.wrong_prices === 1 ? '' : 's'} found` : `Done — notes left and people tagged on ${j.result.totals.with_wrong_prices} ticket${j.result.totals.with_wrong_prices === 1 ? '' : 's'}`);
    } catch (e) { notify(e.message, true); } finally { setBusy(null); }
  };
  const r = job?.result;
  const wrong = (r?.items || []).filter(i => i.issues?.length);
  const fine = (r?.items || []).filter(i => !i.issues?.length && !i.skipped && !i.error);
  const skipped = (r?.items || []).filter(i => i.skipped || i.error);
  return (
    <div className="trk-glass p-5">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="trk-label">💲 Prices — checked against the price sheet</div>
          <p className="text-[13px] trk-muted mt-1 max-w-[780px]">On every check he reads each price in the ad and compares it with the sheet at the ticket’s sale % (from the brief — “25% off”, or a code like NEWYEAR25). <b>The crossed-out price must be the full price</b> (or a bundle’s compare-at price); <b>the sale price is the full price minus the %</b>, in cents ($51.75) or whole dollars ($52) — both pass. A wrong price gets a note on the file and a Monday update tagging the designer or editor{pingNames ? <> and <b>{pingNames}</b></> : ''}. No AI cost — it’s plain math.</p>
        </div>
        <div className="trk-seg cc-switch">
          {[[true, 'On'], [false, 'Off']].map(([k, l]) => (
            <button key={String(k)} type="button" className={(pl.enabled !== false) === k ? 'on' : ''} disabled={!isAdmin || !!busy} onClick={() => save({ enabled: k }, k ? 'Prices are checked on every check' : 'Price check off')}>{l}</button>
          ))}
        </div>
      </div>

      <div className="mt-4 grid gap-2">
        <span className="text-[13px] font-semibold">The price sheet (Google Sheet, “Anyone with the link can view”)</span>
        <div className="flex gap-2 flex-wrap">
          <input className="trk-input flex-1 min-w-[280px]" disabled={!isAdmin} placeholder="https://docs.google.com/spreadsheets/d/…" value={url} onChange={(e) => setUrl(e.target.value)} />
          {isAdmin && url.trim() !== (pl.url || '') && <button type="button" className="trk-btn primary !py-1.5" disabled={!!busy} onClick={() => save({ url: url.trim() }, 'Price sheet saved')}>{busy === 'url' ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />} Save</button>}
          {pl.url && <a className="trk-btn !py-1.5" href={pl.url} target="_blank" rel="noreferrer"><ExternalLink size={13} /> Open</a>}
          {pl.url && <button type="button" className="trk-btn !py-1.5" disabled={busy === 'read'} onClick={async () => { setBusy('read'); await load(true); setBusy(null); }}>{busy === 'read' ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} Read now</button>}
        </div>
        <div className="text-[13px]">
          {!info ? <span className="trk-muted">…</span>
            : info.products?.length ? <span><b>{info.products.length} products</b> <span className="trk-muted">· read {readAgo(info.fetched_at)}{info.from === 'saved' ? ' (the last good copy — the sheet couldn’t be read just now)' : ''}</span> · <button type="button" className="underline" onClick={() => setShowList(v => !v)}>{showList ? 'Hide prices' : 'Show prices'}</button></span>
              : <span style={{ color: 'var(--trk-amber)' }}>{info.error || 'No price sheet yet'}</span>}
          {info?.error && info.products?.length ? <span className="trk-muted"> · {info.error}</span> : null}
        </div>
        {showList && info?.products?.length > 0 && (
          <div className="overflow-x-auto mt-1">
            <table className="text-[12.5px] w-full">
              <thead><tr className="trk-dim text-left"><th className="py-1 pr-3">Product</th><th className="pr-3">Price</th><th className="pr-3">25% off</th><th className="pr-3">Compare-at</th><th className="pr-3">Subscription</th></tr></thead>
              <tbody>{info.products.map(p => <tr key={p.name} className="border-t" style={{ borderColor: 'var(--trk-line)' }}><td className="py-1 pr-3 font-semibold">{p.name}</td><td className="pr-3">{usd(p.price)}</td><td className="pr-3">{usd(p.sale25)}</td><td className="pr-3">{usd(p.original)}</td><td className="pr-3">{usd(p.subscription)}</td></tr>)}</tbody>
            </table>
          </div>
        )}
      </div>

      <NotesOnlyFor list={pl.ping || []} isAdmin={isAdmin} busy={!!busy} label="Also tag on a wrong price" empty="only the designer / editor"
        addMsg={(p) => `${firstName(p.name)} is tagged on wrong prices`} removeMsg={(p) => `${firstName(p.name)} isn’t tagged on wrong prices any more`}
        onChange={(next, msg) => save({ ping: next }, msg)} />

      {isAdmin && (
        <div className="mt-5 pt-4 border-t" style={{ borderColor: 'var(--trk-line)' }}>
          <div className="text-[13px] font-semibold">Check a whole campaign — every ticket with this in its name, in any status (Review, Quality Check, Completed…)</div>
          <div className="mt-2 flex gap-2 flex-wrap items-center">
            <input className="trk-input !w-[240px]" value={match} onChange={(e) => setMatch(e.target.value)} placeholder="New Year 2027" />
            <button type="button" className="trk-btn !py-1.5" disabled={!!busy || match.trim().length < 3 || !info?.products?.length} onClick={() => run(true)}>{busy === 'dry' ? <Loader2 size={13} className="animate-spin" /> : null} Dry run — report only</button>
            <button type="button" className="trk-btn primary !py-1.5" disabled={!!busy || match.trim().length < 3 || !info?.products?.length} onClick={() => run(false)}>{busy === 'live' ? <Loader2 size={13} className="animate-spin" /> : null} Check &amp; ping</button>
            {job?.state === 'running' && <span className="text-[13px] trk-muted">{job.total ? `${job.done} / ${job.total} tickets…` : 'Finding the tickets…'}</span>}
          </div>
          {r && (
            <div className="mt-3 text-[13px]">
              <div><b>{r.totals.wrong_prices} wrong price{r.totals.wrong_prices === 1 ? '' : 's'}</b> on {r.totals.with_wrong_prices} of {r.totals.checked} checked tickets · {r.totals.skipped} without a file yet{r.totals.errors ? ` · ${r.totals.errors} couldn’t be read` : ''}{r.totals.not_read ? ` · ${r.totals.not_read} video version${r.totals.not_read === 1 ? '' : 's'} he hasn’t read yet` : ''}{r.dry ? ' — dry run, nothing posted' : ''}</div>
              {wrong.map(i => (
                <div key={i.id} className="mt-2 p-3 rounded-lg" style={{ background: 'var(--trk-glass-hi)' }}>
                  <div className="font-semibold">{i.discipline === 'video' ? '🎬' : '🎨'} <a className="underline" href={i.monday_url} target="_blank" rel="noreferrer">{i.name}</a> <span className="trk-muted font-normal">· {i.status}{i.person ? ` · ${i.person}` : ''}{i.ping?.posted ? ' · tagged on Monday' : ''}</span></div>
                  {i.issues.map((x, n) => <div key={n} className="mt-1">{x.where ? <span className="trk-muted">{x.where}: </span> : null}<b>{x.found}</b>{x.fix ? <> → <b>{x.fix}</b></> : ' (please check)'} <span className="trk-muted">— {x.note}</span></div>)}
                  {i.issues[0]?.rule && <div className="mt-1 trk-dim text-[12px]">Price sheet: {[...new Set(i.issues.map(x => x.rule))].join(' | ')}</div>}
                </div>
              ))}
              {fine.length > 0 && <details className="mt-2"><summary className="cursor-pointer trk-muted">{fine.length} ticket{fine.length === 1 ? '' : 's'} with the right prices</summary>{fine.map(i => <div key={i.id} className="mt-1">{i.discipline === 'video' ? '🎬' : '🎨'} {i.name} <span className="trk-muted">· {i.status}{i.pct ? ` · ${i.pct}% off` : ' · no sale % found'}{i.seen?.length ? ` · prices: ${i.seen.join(' ')}` : ' · no prices in it'}{i.products?.length ? ` · ${i.products.join(', ')}` : ''}{i.not_read?.length ? ` · not read yet: ${i.not_read.join(', ')}` : ''}</span></div>)}</details>}
              {skipped.length > 0 && <details className="mt-2"><summary className="cursor-pointer trk-muted">{skipped.length} not checked</summary>{skipped.map(i => <div key={i.id} className="mt-1">{i.name} <span className="trk-muted">· {i.status || ''} · {i.skipped || i.error}</span></div>)}</details>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The Captain on his own (Tomer, 16 Nov 2026): he sees a ticket enter a review status, checks it and moves it on —
 * quietly. The rules are spelled out here in plain words, next to the switch.
 */
function AutopilotCard({ s, isAdmin, notify, onSaved }) {
  const a = s.autopilot || { mode: 'off', notes_only: false, notes_only_for: [], first_clean_to: 'Approved', max_rounds: 3, start_delay_min: 3, test_items: [] };
  const notesOnly = a.notes_only === true;   // notes only on every ticket
  const listed = a.notes_only_for || [];      // notes only on tickets these people requested
  const listedNames = listed.map(p => firstName(p.name)).join(', ').replace(/, ([^,]*)$/, ' and $1');
  const [busy, setBusy] = useState(null);
  const [tests, setTests] = useState((a.test_items || []).join('\n'));
  const [log, setLog] = useState(null);
  useEffect(() => { captainApi.autopilot().then(setLog).catch(() => setLog({ recent: [], needs_person: [] })); }, [a.mode]);
  const save = async (patch, msg) => {
    setBusy(Object.keys(patch)[0]);
    try {
      const r = await captainApi.saveSettings({ autopilot: { ...a, ...patch } });
      onSaved(r.settings);
      const n = r.catchup?.queued;
      notify(n ? `${msg} — starting with the ${n} ticket${n === 1 ? '' : 's'} already waiting in review` : msg);
      captainApi.autopilot().then(setLog).catch(() => {});
      return r;
    } catch (e) { notify(e.message, true); return null; } finally { setBusy(null); }
  };
  const setMode = async (mode) => {
    const w = log?.waiting || 0;
    if (mode === 'live' && !window.confirm(`Turn Captain Caption on for every ticket in scope?\n\nHe starts right away with the ${w} ticket${w === 1 ? '' : 's'} already waiting in Review, Quality Check and For Approval — then every new one — ${notesOnly ? 'and leaves his notes on each. The status stays for a person to move.' : `and moves each to Fixes Round or Approved on his own${listed.length ? ` (on ${listedNames}’s tickets he only leaves notes)` : ''}.`}`)) return;
    if (mode === 'test' && !String(tests).trim()) { notify('Add a test ticket first (a Monday link or item ID)', true); return; }
    const r = await save({ mode, test_items: String(tests).split(/[\n,]+/).map(x => x.trim()).filter(Boolean) }, mode === 'off' ? 'Autopilot off — nothing moves on its own' : mode === 'test' ? 'Autopilot on for the test tickets' : 'Autopilot is live 🧑‍✈️');
    // editors only see his comments when Posting is Live
    if (r && mode === 'live' && r.settings?.posting?.mode !== 'live' && window.confirm('Also set Posting to Live, so editors and designers see his comments on Frame.io and Figma?')) {
      try { const p = await captainApi.saveSettings({ posting: { mode: 'live' } }); onSaved(p.settings); notify('Posting is live — his comments go on the real videos and designs'); } catch (e) { notify(e.message, true); }
    }
  };
  const catchUp = async () => {
    setBusy('catchup');
    try { const r = await captainApi.autopilotBackfill(); notify(r.queued ? `Reviewing the ${r.queued} ticket${r.queued === 1 ? '' : 's'} waiting now — a few minutes` : 'Nothing new to review — he already decided on everything waiting'); captainApi.autopilot().then(setLog).catch(() => {}); } catch (e) { notify(e.message, true); } finally { setBusy(null); }
  };
  const t = s.triggers || {};
  const postingNote = s.posting?.mode === 'live' ? null
    : s.posting?.mode === 'test' ? 'Posting is on “Test only”, so his comments land only in the test files — set Posting to Live so editors see what to fix.'
      : 'Posting is off, so editors won’t see his comments — set Posting to Live.';
  return (
    <div className="trk-glass p-5">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="trk-label">🧑‍✈️ Autopilot — the Captain reviews tickets on his own{notesOnly ? '' : ' and moves them'}</div>
          <p className="text-[13px] trk-muted mt-1 max-w-[760px]">When a ticket reaches a review status he checks it {a.start_delay_min || 3} minutes later{notesOnly ? <> and leaves his notes. <b>The status stays where it is</b> — the editor, the designer and the requester move it.</> : <> and moves it to the next step himself{listed.length ? <> — except tickets requested by <b>{listedNames}</b>: on those he only leaves notes and the status stays for a person.</> : '.'}</>} Quietly: <b>no Monday updates, no @mentions</b> — his comments go on the video or design, where the problem is (one exception: a wrong price, see Prices below). When someone replies to one of his comments to correct him, he drops that note from then on.</p>
        </div>
        <div className="trk-seg cc-switch">
          {[['off', 'Off'], ['test', 'Test tickets'], ['live', 'Live']].map(([k, l]) => (
            <button key={k} type="button" className={a.mode === k ? 'on' : ''} disabled={!isAdmin || !!busy} onClick={() => setMode(k)}>{busy === 'mode' && a.mode !== k ? '…' : l}</button>
          ))}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <span className="text-[13px] font-semibold">After his review</span>
        <div className="trk-seg cc-switch w-fit">
          {[[false, 'He moves the status'], [true, 'Notes only — on every ticket']].map(([k, l]) => (
            <button key={String(k)} type="button" className={notesOnly === k ? 'on' : ''} disabled={!isAdmin || !!busy}
              onClick={() => save({ notes_only: k }, k ? 'Notes only on every ticket — people move the status' : 'He moves tickets to Fixes Round / Approved again')}>{l}</button>
          ))}
        </div>
      </div>
      {!notesOnly && <NotesOnlyFor list={listed} isAdmin={isAdmin} busy={!!busy} onChange={(next, msg) => save({ notes_only_for: next }, msg)} />}

      {/* the flow, as a picture */}
      {notesOnly ? (
        <div className="mt-4 flex items-center gap-2 flex-wrap text-[13px]">
          <span className="w-[86px] trk-dim text-[12px] uppercase tracking-wide">Every review</span>
          <Step>🎬 {[...(t.video?.first || ['Review']), ...(t.video?.second || ['For Approval'])].join(' / ')} · 🎨 {[...(t.design?.first || ['Quality Check']), ...(t.design?.second || ['For Approval'])].join(' / ')}</Step>
          <ArrowRight size={14} className="trk-dim" />
          <Step>🧑‍✈️ notes on the video / design</Step>
          <ArrowRight size={14} className="trk-dim" />
          <Step tone={STATUS_TONE['For Approval']}>the status stays — a person moves it</Step>
        </div>
      ) : (
      <div className="mt-4 grid gap-2.5 text-[13px]">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="w-[86px] trk-dim text-[12px] uppercase tracking-wide">1st review</span>
          <Step>🎬 {(t.video?.first || ['Review']).join(' / ')} · 🎨 {(t.design?.first || ['Quality Check']).join(' / ')}</Step>
          <ArrowRight size={14} className="trk-dim" />
          <span className="trk-muted">must-fix?</span>
          <Step tone={STATUS_TONE['Fixes Round']}>yes → Fixes Round</Step>
          <Step tone={STATUS_TONE[a.first_clean_to]}>no → {a.first_clean_to}</Step>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <span className="w-[86px] trk-dim text-[12px] uppercase tracking-wide">2nd review</span>
          <Step>{(t.video?.second || ['For Approval']).join(' / ')} <span className="trk-dim font-normal ml-1">(after the fixes)</span></Step>
          <ArrowRight size={14} className="trk-dim" />
          <span className="trk-muted">all must-fixes fixed?</span>
          <Step tone={STATUS_TONE['Approved']}>yes → Approved</Step>
          <Step tone={STATUS_TONE['Fixes Round']}>no → Fixes Round</Step>
        </div>
        {listed.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap">
            <span className="w-[86px] trk-dim text-[12px] uppercase tracking-wide">Requested by</span>
            <Step>{listedNames}</Step>
            <ArrowRight size={14} className="trk-dim" />
            <Step>🧑‍✈️ notes on the video / design</Step>
            <ArrowRight size={14} className="trk-dim" />
            <Step tone={STATUS_TONE['For Approval']}>the status stays — a person moves it</Step>
          </div>
        )}
      </div>
      )}

      <ul className="mt-4 grid gap-1.5 text-[13px] max-w-[820px]">
        <li>✅ <b>A must-change is a must.</b> Only must-fixes hold a ticket back. His “please check” notes stay as comments for the editor to judge — they never block, and anything you mark “not a typo” doesn’t count.</li>
        <li>💬 <b>Corrections stick.</b> Reply to one of his comments on Frame.io or Figma (anything but “fixed / done / תוקן”) and that note is marked “not a typo”: it never comes back on a later round and the Brain learns from it.</li>
        {!notesOnly && <li><Hand size={13} className="inline -mt-0.5 mr-1" />After <b>{a.max_rounds || 3} reviews</b> that still have must-fixes he stops moving it and leaves it for a person (listed below).</li>}
        <li><BellOff size={13} className="inline -mt-0.5 mr-1" />If a ticket moves on before he gets to it, is out of scope, has no file yet or can’t be opened, he leaves it alone.</li>
      </ul>
      {a.mode !== 'off' && postingNote && <p className="mt-3 text-[13px]" style={{ color: 'var(--trk-amber)' }}>{postingNote}</p>}
      {log?.waiting > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px]">
          <span>🕐 <b>{log.waiting} ticket{log.waiting === 1 ? '' : 's'}</b> waiting in review right now{log.waiting_by ? <span className="trk-muted"> — {Object.entries(log.waiting_by).map(([k, v]) => `${v} in ${k}`).join(' · ')}</span> : null}.</span>
          {a.mode === 'off'
            ? <span className="trk-muted">He starts with these the moment you turn him on.</span>
            : isAdmin && <button type="button" className="trk-btn !py-1" disabled={busy === 'catchup'} onClick={catchUp}>{busy === 'catchup' ? <Loader2 size={12} className="animate-spin" /> : null} Review them now</button>}
        </div>
      )}

      <div className="mt-4 grid md:grid-cols-2 gap-4">
        <div className={`grid gap-1.5 ${notesOnly ? 'opacity-50' : ''}`} title={notesOnly ? 'Only when he moves the status' : undefined}>
          <span className="text-[13px] font-semibold">A clean first review goes to</span>
          <div className="trk-seg cc-switch w-fit">
            {[['Approved', 'Approved'], ['For Approval', 'For Approval — a person approves']].map(([k, l]) => (
              <button key={k} type="button" className={a.first_clean_to === k ? 'on' : ''} disabled={!isAdmin || !!busy} onClick={() => save({ first_clean_to: k }, `A clean first review now goes to ${k}`)}>{l}</button>
            ))}
          </div>
        </div>
        <label className="grid gap-1.5">
          <span className="text-[13px] font-semibold">Test tickets <span className="trk-dim font-normal">(Monday links or item IDs, one per line)</span></span>
          <textarea className="trk-input min-h-[64px] text-[12.5px]" disabled={!isAdmin} value={tests} onChange={(e) => setTests(e.target.value)} placeholder="https://particle-for-men.monday.com/boards/5433027071/pulses/…" />
          {isAdmin && a.mode === 'test' && <button type="button" className="trk-btn !py-1 w-fit" disabled={!!busy} onClick={() => save({ test_items: String(tests).split(/[\n,]+/).map(x => x.trim()).filter(Boolean) }, 'Test tickets saved')}><Save size={12} /> Save test tickets</button>}
        </label>
      </div>

      {log && (log.needs_person.length > 0 || log.recent.length > 0) && (
        <div className="mt-5 grid lg:grid-cols-2 gap-4">
          {log.needs_person.length > 0 && (
            <div>
              <div className="text-[12px] uppercase tracking-wide trk-dim mb-2">Waiting for a person</div>
              <div className="grid gap-2">{log.needs_person.map(r => <Decision key={`${r.board_id}:${r.item_id}`} r={r} />)}</div>
            </div>
          )}
          {log.recent.length > 0 && (
            <div>
              <div className="text-[12px] uppercase tracking-wide trk-dim mb-2">His latest decisions</div>
              <div className="grid gap-2">{log.recent.slice(0, 8).map(r => <Decision key={`${r.board_id}:${r.item_id}`} r={r} />)}</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Decision({ r }) {
  const to = r.last?.to;
  return (
    <a href={r.url} target="_blank" rel="noopener noreferrer" className="block rounded-xl px-3 py-2.5 hover:brightness-110" style={{ background: 'var(--trk-glass-hi)' }}>
      <div className="flex items-center gap-2 min-w-0">
        <span>{r.discipline === 'design' ? '🎨' : '🎬'}</span>
        <span className="font-semibold text-[13px] truncate min-w-0">{r.item_name}</span>
        <ExternalLink size={11} className="trk-dim flex-none" />
        <span className="ml-auto text-[11.5px] trk-dim whitespace-nowrap">{ago(r.updated_at)}</span>
      </div>
      <div className="text-[12.5px] trk-muted mt-1 flex items-center gap-1.5 flex-wrap">
        <span>{r.last?.from}</span><ArrowRight size={11} />
        <b style={{ color: to ? STATUS_TONE[to] : 'var(--trk-amber)' }}>{to || 'left for a person'}</b>
        <span className="trk-dim">· {r.last?.why?.replace(/^Review \d+: /, '')}</span>
      </div>
    </a>
  );
}
