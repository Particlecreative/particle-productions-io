import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Loader2, RefreshCw, Trash2, ArrowUp, ArrowDown, Lock, CheckCircle2, XCircle, ExternalLink } from 'lucide-react';
import { swipeApi } from '../../lib/swipeService';
import EnginePicker, { loadEngines } from './EnginePicker';
import { AuthImg } from './References';
import { shown } from '../../lib/archived';

const SECTIONS = [
  ['mode', shown('swipe-on-air') ? 'Mode' : 'Test file'], ['files', 'Files & routing'], ['structure', 'Learned structure'], ['pictures', 'Pictures'], ['templates', 'Templates'],
  ['output', 'Output rules'], ['connections', 'Connections'], ['access', 'Access & limits'], ['runs', 'Runs log'],
];
// statuses that start a Captain Caption review — the hand-off status must not be one of them
const CAPTAIN_TRIGGERS = ['quality check', 'for approval', 'review', 'in review'];
const fmt = (iso) => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const ARCHETYPES = ['Comparison', 'Quote card', 'Before & after', 'Annotated face', 'Text-led', 'Social proof', 'Model + slogan', 'Bold statement', 'Chart', 'Sale hero', 'Receipt offer', 'Amazon badge', 'Partner proof'];

/** /swipe/admin — the backpanel. Quiet, dense, list-and-detail; the studio switch is the one playful control. */
export default function Admin({ overview, reload, notify }) {
  const [params, setParams] = useSearchParams();
  const section = SECTIONS.some(s => s[0] === params.get('s')) ? params.get('s') : 'mode';
  const [settings, setSettings] = useState(null);
  const [log, setLog] = useState([]);

  const loadSettings = useCallback(() => swipeApi.settings().then(r => { setSettings(r.settings); setLog(r.switch_log); }).catch(e => notify(e.message, true)), [notify]);
  useEffect(() => { loadSettings(); }, [loadSettings]);
  const save = async (patch, ok = 'Saved') => {
    try { const r = await swipeApi.saveSettings(patch); setSettings(r.settings); notify(ok); } catch (e) { notify(e.message, true); }
  };

  return (
    <div className="sw-admin">
      <nav className="sw-side" aria-label="Backpanel">
        {SECTIONS.map(([k, label]) => <button key={k} type="button" className={section === k ? 'on' : ''} onClick={() => setParams({ s: k })}>{label}</button>)}
      </nav>
      <div className="flex flex-col gap-4 min-w-0">
        {!settings ? <div className="sw-panel p-10 text-center"><Loader2 className="animate-spin inline" size={18} /></div> : (
          <>
            {section === 'mode' && <ModeSection settings={settings} log={log} onChanged={(r) => { setSettings(r.settings); setLog(r.switch_log); reload(); }} save={save} notify={notify} />}
            {section === 'files' && <FilesSection notify={notify} />}
            {section === 'structure' && <StructureSection overview={overview} notify={notify} reload={reload} />}
            {section === 'pictures' && <PicturesSection settings={settings} save={save} notify={notify} />}
            {section === 'templates' && <TemplatesSection />}
            {section === 'output' && <OutputSection settings={settings} save={save} />}
            {section === 'connections' && <ConnectionsSection overview={overview} notify={notify} />}
            {section === 'access' && <AccessSection settings={settings} save={save} />}
            {section === 'runs' && <RunsSection />}
          </>
        )}
      </div>
    </div>
  );
}

function Panel({ title, note, children, right }) {
  return (
    <section className="sw-panel p-5 flex flex-col gap-3">
      <div className="flex items-start gap-3"><div><h3 className="sw-h2">{title}</h3>{note && <p className="sw-note mt-0.5 max-w-[72ch]">{note}</p>}</div>{right && <div className="ml-auto flex items-center gap-2">{right}</div>}</div>
      {children}
    </section>
  );
}

// ── Pictures: engines (Higgsfield, live) and how each product looks (Tomer, 1 Dec 2026) ──
function PicturesSection({ settings, save, notify }) {
  const [eng, setEng] = useState(null);
  const [prod, setProd] = useState(null);
  const [url, setUrl] = useState(settings.product_sheets_url || '');
  const loadProducts = useCallback(() => swipeApi.products().then(setProd).catch(e => notify(e.message, true)), [notify]);
  useEffect(() => { loadEngines(true).then(setEng).catch(() => null); loadProducts(); }, [loadProducts]);
  useEffect(() => {
    if (!prod?.refreshing && !eng?.refreshing) return undefined;
    const t = setInterval(() => { loadProducts(); loadEngines(true).then(setEng).catch(() => null); }, 8000);
    return () => clearInterval(t);
  }, [prod?.refreshing, eng?.refreshing, loadProducts]);
  const meta = eng?.meta;
  const refreshEngines = async () => { try { const r = await swipeApi.refreshEngines(); notify(r.note); setEng(e => ({ ...e, refreshing: true })); } catch (e) { notify(e.message, true); } };
  const refreshProducts = async () => { try { const r = await swipeApi.refreshProducts(); notify(r.note); setProd(p => ({ ...p, refreshing: true })); } catch (e) { notify(e.message, true); } };
  const pick = async (key, element_id) => { try { const r = await swipeApi.pickElement(key, element_id); setProd(p => ({ ...p, products: r.products })); notify('Saved'); } catch (e) { notify(e.message, true); } };
  return (
    <>
      <Panel title="Picture engines" note="Higgsfield’s own catalog, read every morning at 05:00 with each engine’s price per 9:16 picture. New engines appear by themselves (marked NEW for two weeks); gone ones drop out. Every Draw / Regenerate button lets the person pick, with a live price."
        right={<button type="button" className="sw-btn ghost small" onClick={refreshEngines} disabled={eng?.refreshing}><RefreshCw size={12} className={eng?.refreshing ? 'animate-spin' : ''} /> Refresh from Higgsfield</button>}>
        <div className="flex flex-wrap gap-2 text-[12px]">
          <span className="sw-chip">{eng?.engines?.length ?? '…'} engines</span>
          <span className="sw-chip">Read {fmt(meta?.refreshed_at)}{meta?.by ? ` · ${meta.by}` : ''}</span>
          {meta?.balance?.credits != null && <span className="sw-chip">Plan: {Math.round(meta.balance.credits).toLocaleString()} credits left</span>}
          {meta?.added?.length > 0 && <span className="sw-chip">New since last read: {meta.added.join(', ')}</span>}
          {meta?.gone?.length > 0 && <span className="sw-chip">Gone: {meta.gone.join(', ')}</span>}
        </div>
        <div className="flex flex-col gap-1.5"><div className="sw-label">Default for drawing the cards</div>
          <EnginePicker value={settings.engine} onChange={(v) => save({ engine: v }, 'Default engine saved')} notify={notify} admin /></div>
        <div className="flex flex-col gap-1.5"><div className="sw-label">Clean-up (takes the words out of a picture, for the Figma background) — pick one that edits without changing the rest</div>
          <EnginePicker value={settings.clean_engine} onChange={(v) => save({ clean_engine: v }, 'Clean-up engine saved')} notify={notify} /></div>
        <div className="flex flex-col gap-1.5"><div className="sw-label">Lifestyle photos in {settings.particle_life?.name || 'Particle Life'} — our own look, a Higgsfield Soul 2.0 style trained on 18 photos from our hand-made ads. Those photos carry no product: the real bottle stands beside the words. Problem and product photos use the default engine.</div>
          <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={settings.particle_life?.on !== false && !!settings.particle_life?.style_id}
            disabled={!settings.particle_life?.style_id}
            onChange={e => save({ particle_life: { ...(settings.particle_life || {}), on: e.target.checked } }, e.target.checked ? `${settings.particle_life?.name || 'Particle Life'} on for lifestyle photos` : 'Off — every photo uses the default engine')} />
            On for new drafts{settings.particle_life?.style_id ? '' : ' (no style saved)'}</label></div>
      </Panel>
      <Panel title="Product looks" note="So the product is the real one: each engine gets the product’s own sheet as its first reference, and engines that take Higgsfield Elements also get the product’s element. Read every morning; pick an element per product, or none."
        right={<button type="button" className="sw-btn ghost small" onClick={refreshProducts} disabled={prod?.refreshing}><RefreshCw size={12} className={prod?.refreshing ? 'animate-spin' : ''} /> Refresh</button>}>
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 flex-1 min-w-[280px]"><span className="sw-label">Product-sheets folder (Dropbox shared link — kept in the database, never in the code)</span>
            <input className="sw-input" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://www.dropbox.com/scl/fo/…" /></label>
          <button type="button" className="sw-btn small" disabled={url === (settings.product_sheets_url || '')} onClick={async () => { await save({ product_sheets_url: url }, 'Link saved — refreshing'); refreshProducts(); }}>Save link</button>
        </div>
        {prod?.meta && <div className="sw-note text-[12px]">Read {fmt(prod.meta.refreshed_at)} · {(prod.meta.notes || []).join(' · ')}</div>}
        {!prod ? <Loader2 className="animate-spin" size={16} /> : !prod.products.length ? <div className="sw-note">No products yet — save the sheets link and refresh.</div> : (
          <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
            {prod.products.map(p => {
              const using = p.element_id === '' ? null : p.element_id || p.auto_element;
              return (
                <div key={p.key} className="sw-panel p-3 flex flex-col gap-2">
                  <div className="flex items-center gap-2"><div className="font-semibold">{p.label}</div><span className="ml-auto sw-note text-[11px]">{p.has_sheet ? 'sheet ✓' : 'no sheet'}</span></div>
                  {p.has_sheet && <AuthImg src={`/api/swipe/products/${encodeURIComponent(p.key)}/sheet`} alt={`${p.label} product sheet`} className="w-full aspect-[16/9] object-cover rounded-md" />}
                  <div className="sw-label">Higgsfield element {p.element_id == null ? '(automatic)' : ''}</div>
                  <div className="flex flex-wrap gap-1.5">
                    <button type="button" className={`sw-pill !py-1 !text-[11px] ${p.element_id == null ? 'on' : ''}`} onClick={() => pick(p.key, 'auto')}>Automatic</button>
                    <button type="button" className={`sw-pill !py-1 !text-[11px] ${p.element_id === '' ? 'on' : ''}`} onClick={() => pick(p.key, '')}>None</button>
                  </div>
                  {p.elements.length ? (
                    <div className="flex flex-wrap gap-2">
                      {p.elements.map(e => (
                        <button key={e.id} type="button" title={`${e.name} · ${e.project}${e.description ? `\n${e.description}` : ''}`} onClick={() => pick(p.key, e.id)}
                          className="flex flex-col items-center gap-1 w-[76px] rounded-lg p-1" style={{ outline: using === e.id ? '2px solid var(--sw-signal)' : '1px solid var(--sw-line)' }}>
                          <AuthImg src={`/api/swipe/elements/${e.id}/thumb`} alt={e.name} className="w-[66px] h-[66px] object-cover rounded-md" />
                          <span className="text-[10.5px] leading-tight text-center line-clamp-2">{e.name}</span>
                        </button>
                      ))}
                    </div>
                  ) : <div className="sw-note text-[12px]">No Higgsfield element shows this product — the sheet does the work.</div>}
                </div>
              );
            })}
          </div>
        )}
      </Panel>
      <Panel title="House style" note="Fonts and layer names come from the designers’ own hand-made frames on the page each ticket lands on (its newest sections, read through the Figma API at build time). The picture engines are told those fonts too, and the build log says which it used." />
    </>
  );
}

// ── 6.1 Mode ──
function ModeSection({ settings, log, onChanged, save, notify }) {
  const live = settings.mode === 'on_air';
  const [sheet, setSheet] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [cap, setCap] = useState(settings.caps?.rehearsal_higgsfield_per_run ?? 20);
  const flip = async () => {
    if (!live) { setTyped(''); setSheet(true); return; }
    try { setBusy(true); onChanged(await swipeApi.setMode('rehearsal')); notify('Back in Rehearsal'); } catch (e) { notify(e.message, true); } finally { setBusy(false); }
  };
  const goLive = async () => {
    try { setBusy(true); onChanged(await swipeApi.setMode('on_air', typed)); setSheet(false); notify('On Air'); } catch (e) { notify(e.message, true); } finally { setBusy(false); }
  };
  return (
    <>
      {shown('swipe-on-air') && <Panel title="Rehearsal or On Air" note="One switch for all of Swipe. Rehearsal is the default: builds land in the test file among snapshots of the real pages, and Monday is only read.">
        <div className="sw-switch self-start">
          <span className={`lamp ${live ? 'live' : ''}`} aria-hidden />
          <div>
            <div className="legend">{live ? 'Live' : 'Test'}</div>
            <div className="sw-stamp state">{live ? 'On Air' : 'Rehearsal'}</div>
          </div>
          <button type="button" className={`track ${live ? 'live' : ''}`} onClick={flip} disabled={busy} role="switch" aria-checked={live} aria-label="Rehearsal / On Air"><span className="knob" /></button>
        </div>
        <ul className="text-[13px] flex flex-col gap-1" style={{ color: 'var(--sw-muted)' }}>
          <li>• Figma writes: {live ? 'the registered MEDIA files' : 'only the Captain Caption test file'}</li>
          <li>• Monday: {live ? 'Figma link, hand-off update, status move' : 'read only — the run log shows what would have been written'}</li>
          <li>• Higgsfield: {live ? 'normal caps' : `hard cap ${settings.caps?.rehearsal_higgsfield_per_run ?? 20} images a run`}</li>
        </ul>
      </Panel>}
      <Panel title="Captain Caption test file" note={`${shown('swipe-on-air') ? 'Rehearsal' : 'Swipe'} writes only here. The real files are opened read-only.`}>
        <div className="flex items-center gap-2 text-[13px] flex-wrap">
          <code className="px-2 py-1 rounded" style={{ background: 'var(--sw-card)' }}>{settings.test_file_key}</code>
          <a className="sw-btn ghost small" href={`https://www.figma.com/design/${settings.test_file_key}/`} target="_blank" rel="noopener noreferrer">Open <ExternalLink size={12} /></a>
        </div>
        <label className="flex items-center gap-2 text-[13px]">{shown('swipe-on-air') ? 'Rehearsal ' : ''}Higgsfield cap
          <input type="number" min={0} max={200} className="sw-input w-24" value={cap} onChange={e => setCap(e.target.value)} />
          images a run <button type="button" className="sw-btn ghost small" onClick={() => save({ caps: { ...settings.caps, rehearsal_higgsfield_per_run: Number(cap) } })}>Save</button>
        </label>
      </Panel>
      {shown('swipe-on-air') && <Panel title="Switch history">
        <table className="sw-table-list"><thead><tr><th>When</th><th>Who</th><th>From → to</th><th>Why</th></tr></thead>
          <tbody>{log.map(l => <tr key={l.id}><td>{fmt(l.at)}</td><td>{l.admin_name || '—'}</td><td>{l.from_mode || '—'} → {l.to_mode}</td><td>{l.reason || ''}</td></tr>)}
            {!log.length && <tr><td colSpan={4} className="sw-note">No switches yet — Swipe has been in Rehearsal since install.</td></tr>}</tbody></table>
      </Panel>}
      {sheet && (
        <div className="sw-sheet-back" onClick={() => !busy && setSheet(false)}>
          <div className="sw-sheet" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Switch to On Air">
            <div className="sw-stamp text-[34px]" style={{ color: 'var(--sw-kill)' }}>Go On Air?</div>
            <p className="sw-note mt-2">This is what changes the moment you confirm:</p>
            <ul className="text-[14px] mt-2 flex flex-col gap-1.5">
              <li>• The MEDIA files become writable for Swipe — new sections only, never edits to anyone’s work.</li>
              <li>• Monday writes turn on: the Figma link, one hand-off update, and the move to “{settings.handoff_status}”.</li>
              <li>• Captain Caption reviews the designer’s version when it reaches review, as today.</li>
              <li>• Higgsfield uses the normal caps.</li>
            </ul>
            <label className="block mt-4 text-[13px] font-medium">Type <b>ON AIR</b> to confirm
              <input autoFocus className="sw-input w-full mt-1.5" value={typed} onChange={e => setTyped(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && typed.trim().toUpperCase() === 'ON AIR') goLive(); }} />
            </label>
            <div className="flex justify-end gap-2 mt-5">
              <button type="button" className="sw-btn ghost" onClick={() => setSheet(false)} disabled={busy}>Stay in Rehearsal</button>
              <button type="button" className="sw-btn" style={{ background: 'var(--sw-kill)' }} disabled={busy || typed.trim().toUpperCase() !== 'ON AIR'} onClick={goLive}>{busy && <Loader2 size={14} className="animate-spin" />} Go On Air</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// ── 6.2 Files and routing ──
function FilesSection({ notify }) {
  const [files, setFiles] = useState(null);
  const [rules, setRules] = useState([]);
  const [pages, setPages] = useState([]);
  const [inbox, setInbox] = useState(null);
  const [nf, setNf] = useState({ file_key: '', role: 'products', lane: 'Particle', year: new Date().getFullYear() + 1, active_from: '' });
  const [nr, setNr] = useState({ kind: 'product', value: '', target: '', note: '' });
  useEffect(() => {
    swipeApi.files().then(r => setFiles(r.files)).catch(e => notify(e.message, true));
    swipeApi.rules().then(r => setRules(r.rules)).catch(() => null);
    swipeApi.structure().then(s => setPages(s.files)).catch(() => null);
    swipeApi.tickets().then(t => setInbox(t.items.filter(x => x.destination?.route?.inbox))).catch(() => setInbox([]));
  }, [notify]);
  const addFile = async () => { try { setFiles((await swipeApi.saveFile(nf)).files); setNf({ ...nf, file_key: '' }); notify('Registered — it’s read on the next crawl'); } catch (e) { notify(e.message, true); } };
  const addRule = async () => {
    const [target_file, target_page] = nr.target.split('|');
    const label = pages.find(f => f.file_key === target_file)?.pages.find(p => p.page_id === target_page)?.label;
    try { setRules((await swipeApi.saveRule({ match: { [nr.kind]: nr.value }, target_file, target_page, target_label: label, note: nr.note })).rules); setNr({ ...nr, value: '', note: '' }); notify('Rule pinned'); } catch (e) { notify(e.message, true); }
  };
  const move = async (i, dir) => {
    const ids = rules.map(r => r.id); const j = i + dir; if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    try { setRules((await swipeApi.orderRules(ids)).rules); } catch (e) { notify(e.message, true); }
  };
  return (
    <>
      <Panel title="Registered files" note="One set per lane: Particle (Products + Holidays), GT, SFY and WAC. A ticket goes to its lane’s file — the lane comes from the ticket name (“Gravité | WAC | Meta | …”). New year, new file: register the 2027 files with the date they take over.">
        {!files ? <Loader2 className="animate-spin" size={16} /> : (
          <table className="sw-table-list"><thead><tr><th>File</th><th>Lane</th><th>Holds</th><th>Year</th><th>From</th><th>Last change in Figma</th><th /></tr></thead>
            <tbody>{files.map(f => (
              <tr key={f.file_key}><td><a href={`https://www.figma.com/design/${f.file_key}/`} target="_blank" rel="noopener noreferrer" className="font-medium hover:underline">{f.name || f.file_key}</a>{f.rehearsal_target ? <span className="sw-chip ml-2">dress rehearsal</span> : null}</td>
                <td>{f.lane || 'Particle'}</td><td>{f.role === 'products' ? 'Products' : 'Holidays & sales'}</td><td>{f.year || '—'}</td><td>{f.active_from || '—'}</td><td>{fmt(f.last_modified)}</td>
                <td><button type="button" className="sw-btn ghost small" title="Unregister" onClick={async () => { if (window.confirm(`Stop reading ${f.name || f.file_key}?`)) { try { setFiles((await swipeApi.deleteFile(f.file_key)).files); } catch (e) { notify(e.message, true); } } }}><Trash2 size={12} /></button></td></tr>
            ))}</tbody></table>
        )}
        <div className="flex flex-wrap items-end gap-2">
          <input className="sw-input flex-1 min-w-[240px]" placeholder="Figma file link" value={nf.file_key} onChange={e => setNf({ ...nf, file_key: e.target.value })} />
          <select className="sw-input" value={nf.lane} onChange={e => setNf({ ...nf, lane: e.target.value })} aria-label="Lane">{['Particle', 'GT', 'SFY', 'WAC'].map(l => <option key={l}>{l}</option>)}</select>
          <select className="sw-input" value={nf.role} onChange={e => setNf({ ...nf, role: e.target.value })}><option value="products">Products</option><option value="holidays">Holidays & sales</option></select>
          <input className="sw-input w-24" type="number" value={nf.year} onChange={e => setNf({ ...nf, year: e.target.value })} aria-label="Year" />
          <input className="sw-input" type="date" value={nf.active_from} onChange={e => setNf({ ...nf, active_from: e.target.value })} aria-label="Takes over on" />
          <button type="button" className="sw-btn small" disabled={!nf.file_key.trim()} onClick={addFile}>Register</button>
        </div>
      </Panel>

      <Panel title="Routing rules" note="Swipe decides in this order: the lane (from the ticket name) picks the file set, then your pinned rules, sale / holiday (Particle’s Holidays file), bundle, several products, one product — else the Swipe Inbox.">
        <ol className="flex flex-col gap-1.5">
          {rules.map((r, i) => (
            <li key={r.id} className="flex items-center gap-2 text-[13px] px-3 py-2 rounded-lg" style={{ background: 'var(--sw-card)' }}>
              <span className="sw-chip" style={{ background: 'var(--sw-panel)' }}>{Object.entries(r.match).map(([k, v]) => `${k}: ${v}`).join(' · ')}</span>
              <span>→ {r.target_label || r.target_page}</span>{r.note && <span className="sw-note">· {r.note}</span>}
              <span className="ml-auto flex gap-1">
                <button type="button" className="sw-btn ghost small" onClick={() => move(i, -1)} disabled={!i} aria-label="Up"><ArrowUp size={12} /></button>
                <button type="button" className="sw-btn ghost small" onClick={() => move(i, 1)} disabled={i === rules.length - 1} aria-label="Down"><ArrowDown size={12} /></button>
                <button type="button" className="sw-btn ghost small" onClick={async () => { try { setRules((await swipeApi.deleteRule(r.id)).rules); } catch (e) { notify(e.message, true); } }} aria-label="Delete"><Trash2 size={12} /></button>
              </span>
            </li>
          ))}
          {!rules.length && <li className="sw-note">No pinned rules — Swipe routes by its own order.</li>}
        </ol>
        <div className="flex flex-wrap items-center gap-2">
          <select className="sw-input" value={nr.kind} onChange={e => setNr({ ...nr, kind: e.target.value })}><option value="product">Product is</option><option value="campaign">Campaign is</option><option value="text">Title contains</option><option value="item_id">Ticket id</option></select>
          <input className="sw-input flex-1 min-w-[160px]" value={nr.value} onChange={e => setNr({ ...nr, value: e.target.value })} placeholder="e.g. LifeDrive" />
          <select className="sw-input min-w-[220px]" value={nr.target} onChange={e => setNr({ ...nr, target: e.target.value })}>
            <option value="">→ page…</option>
            {pages.map(f => <optgroup key={f.file_key} label={f.name}>{f.pages.map(p => <option key={p.page_id} value={`${f.file_key}|${p.page_id}`}>{p.group ? `${p.group} › ` : ''}{p.label}</option>)}</optgroup>)}
          </select>
          <input className="sw-input w-44" value={nr.note} onChange={e => setNr({ ...nr, note: e.target.value })} placeholder="Why (optional)" />
          <button type="button" className="sw-btn small" disabled={!nr.value.trim() || !nr.target} onClick={addRule}>Pin rule</button>
        </div>
      </Panel>

      <Panel title="Swipe Inbox" note="Tickets with no confident page. Swipe never creates a page by itself.">
        {!inbox ? <Loader2 className="animate-spin" size={16} /> : inbox.length ? (
          <ul className="flex flex-col gap-1.5 text-[13px]">
            {inbox.map(t => (
              <li key={t.id} className="flex items-center gap-2 flex-wrap">
                <a href={`/swipe/t/${t.id}`} className="font-medium hover:underline">{t.name}</a>
                <span className="sw-note">{t.destination?.route?.reason}</span>
                {t.products?.[0] && <span className="sw-chip">Create page “↪ {t.products[0]}” under 🧴 Single Products — in Figma, then Re-crawl</span>}
              </li>
            ))}
          </ul>
        ) : <div className="sw-note">Empty.</div>}
      </Panel>
    </>
  );
}

// ── 6.3 Learned structure ──
function StructureSection({ overview, notify, reload }) {
  const [s, setS] = useState(null);
  const [aliases, setAliases] = useState([]);
  const [creators, setCreators] = useState([]);
  const [na, setNa] = useState({ alias: '', canonical: '' });
  const [nc, setNc] = useState({ figma_name: '', person_name: '' });
  const [hidden, setHidden] = useState(() => { try { return JSON.parse(localStorage.getItem('sw_ignored') || '[]'); } catch { return []; } });
  const load = useCallback(() => {
    swipeApi.structure().then(setS).catch(e => notify(e.message, true));
    swipeApi.aliases().then(r => setAliases(r.aliases)).catch(() => null);
    swipeApi.creators().then(r => setCreators(r.creators)).catch(() => null);
  }, [notify]);
  useEffect(() => { load(); }, [load]);
  const crawling = overview?.structure?.crawling;
  useEffect(() => { if (!crawling) return undefined; const t = setInterval(() => { reload(); load(); }, 5000); return () => clearInterval(t); }, [crawling, reload, load]);
  const crawl = async () => { try { const r = await swipeApi.crawl(); notify(r.note); reload(); } catch (e) { notify(e.message, true); } };
  const ignore = (id) => { const next = [...hidden, id]; setHidden(next); try { localStorage.setItem('sw_ignored', JSON.stringify(next)); } catch { /* private window */ } };
  const diff = s?.crawl?.diff;
  const canon = [...new Set((s?.files || []).filter(f => f.role === 'products').flatMap(f => f.pages.map(p => p.label)))];
  return (
    <>
      <Panel title="Last crawl" note="Read-only, every night at 05:00 (Israel). Swipe learns pages, section names, the grid and the team’s naming habits."
        right={<button type="button" className="sw-btn small" onClick={crawl} disabled={!!crawling}>{crawling ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} {crawling ? 'Crawling…' : 'Crawl now'}</button>}>
        {!s ? <Loader2 className="animate-spin" size={16} /> : !s.version ? <div className="sw-note">Not crawled yet.</div> : (
          <div className="flex flex-col gap-2 text-[13px]">
            <div>Version {s.version} · {fmt(s.crawl?.finished_at)}{s.crawl?.error ? <span style={{ color: 'var(--sw-kill)' }}> · {s.crawl.error}</span> : null}</div>
            {diff && (
              <div className="flex flex-wrap gap-1.5">
                {diff.first && <span className="sw-chip">First crawl</span>}
                {diff.added?.map(a => <span key={`a${a.label}`} className="sw-chip" style={{ background: 'var(--sw-safe)', color: '#3b3400' }}>New page: {a.label}</span>)}
                {diff.removed?.map(a => <span key={`r${a.label}`} className="sw-chip">Gone: {a.label}</span>)}
                {diff.renamed?.map(a => <span key={`n${a.to}`} className="sw-chip">Renamed: {a.from} → {a.to}</span>)}
                {diff.sections?.slice(0, 12).map(a => <span key={`s${a.label}`} className="sw-chip">{a.label}: {a.from} → {a.to} sections</span>)}
              </div>
            )}
          </div>
        )}
      </Panel>
      {s?.files?.map(f => (
        <Panel key={f.file_key} title={f.name || f.file_key} note={`${f.pages.length} pages · ${f.pages.reduce((n, p) => n + (p.sections || 0), 0)} sections`}>
          <div className="overflow-x-auto">
            <table className="sw-table-list"><thead><tr><th>Page</th><th>Group</th><th>Sections</th><th>Grid (padding · pitch · gap)</th><th>Rows</th><th>Naming habits</th></tr></thead>
              <tbody>{f.pages.map(p => (
                <tr key={p.page_id}><td className="font-medium">{p.label}</td><td className="sw-note">{p.group || '—'}</td><td>{p.sections}</td>
                  <td>{p.grid ? `${p.grid.padding} · ${p.grid.pitch} · ${p.grid.gap}` : '—'}</td><td className="sw-note">{p.grid?.rows?.join(', ')}</td>
                  <td className="sw-note">{p.grammar ? `${p.grammar.channel_case === 'upper' ? 'META' : 'Meta'} · frames ${p.grammar.frame_creator ? 'with' : 'without'} creator · “${p.grammar.sep === '_' ? '_' : ' '}V${p.grammar.v_pad === 2 ? '01' : '1'}”` : '—'}</td></tr>
              ))}</tbody></table>
          </div>
        </Panel>
      ))}
      <Panel title="Alias table" note="Every spelling of a product, mapped to one page. Your edits are locked — the learner won’t overwrite them.">
        <div className="flex flex-wrap gap-1.5">
          {aliases.map(a => (
            <span key={a.alias} className="sw-chip" title={`${a.source}${a.locked ? ' · locked' : ''}`}>
              {a.locked && <Lock size={10} />}{a.alias} → <b className="font-semibold" style={{ color: 'var(--sw-text)' }}>{a.canonical}</b>
              <button type="button" onClick={async () => { try { setAliases((await swipeApi.deleteAlias(a.alias)).aliases); } catch (e) { notify(e.message, true); } }} aria-label={`Remove ${a.alias}`}><XCircle size={11} /></button>
            </span>
          ))}
          {!aliases.length && <span className="sw-note">Fills in after the first crawl.</span>}
        </div>
        <div className="flex flex-wrap gap-2">
          <input className="sw-input" placeholder="Spelling (e.g. Sunscreen)" value={na.alias} onChange={e => setNa({ ...na, alias: e.target.value })} />
          <select className="sw-input" value={na.canonical} onChange={e => setNa({ ...na, canonical: e.target.value })}><option value="">means page…</option>{canon.map(c => <option key={c}>{c}</option>)}</select>
          <button type="button" className="sw-btn small" disabled={!na.alias.trim() || !na.canonical} onClick={async () => { try { setAliases((await swipeApi.saveAlias(na)).aliases); setNa({ alias: '', canonical: '' }); } catch (e) { notify(e.message, true); } }}>Add</button>
        </div>
      </Panel>
      <Panel title="Creator table" note="How each designer signs their sections (DAN, Kerry). Swipe signs new sections the same way; SWIPE until someone is assigned.">
        <table className="sw-table-list"><thead><tr><th>Tag in Figma</th><th>Monday person</th><th>Sections</th><th /></tr></thead>
          <tbody>{creators.map(c => (
            <tr key={c.figma_name}><td className="font-medium">{c.locked && <Lock size={10} className="inline mr-1" />}{c.figma_name}</td><td>{c.person_name || <span className="sw-note">not matched</span>}</td><td>{c.seen}</td>
              <td><button type="button" className="sw-btn ghost small" onClick={async () => { try { setCreators((await swipeApi.deleteCreator(c.figma_name)).creators); } catch (e) { notify(e.message, true); } }} aria-label="Remove"><Trash2 size={12} /></button></td></tr>
          ))}</tbody></table>
        <div className="flex flex-wrap gap-2">
          <input className="sw-input w-32" placeholder="Tag (DAN)" value={nc.figma_name} onChange={e => setNc({ ...nc, figma_name: e.target.value })} />
          <input className="sw-input" placeholder="Monday name" value={nc.person_name} onChange={e => setNc({ ...nc, person_name: e.target.value })} />
          <button type="button" className="sw-btn small" disabled={!nc.figma_name.trim()} onClick={async () => { try { setCreators((await swipeApi.saveCreator(nc)).creators); setNc({ figma_name: '', person_name: '' }); } catch (e) { notify(e.message, true); } }}>Save</button>
        </div>
      </Panel>
      <Panel title="Unparsed section names" note="Names that don’t fit “Product | Channel | Concept | Creator”. Swipe doesn’t learn from them until they’re taught or ignored.">
        <ul className="flex flex-col gap-1 text-[13px]">
          {(s?.unparsed || []).filter(u => !hidden.includes(u.id)).slice(0, 60).map(u => (
            <li key={`${u.file}${u.id}`} className="flex items-center gap-2"><span className="sw-note w-40 truncate flex-none">{u.page}</span><span className="truncate">{u.name}</span>
              <button type="button" className="sw-btn ghost small ml-auto" onClick={() => ignore(u.id)}>Ignore</button></li>
          ))}
          {!(s?.unparsed || []).filter(u => !hidden.includes(u.id)).length && <li className="sw-note">None.</li>}
        </ul>
      </Panel>
      <Panel title="Correction proposals" note="When designers move or rename Swipe’s sections the same way three times, a rule change shows up here to accept.">
        <div className="sw-note">None yet — Swipe hasn’t built anything to be corrected.</div>
      </Panel>
    </>
  );
}

// ── 6.4 Templates ──
function TemplatesSection() {
  return (
    <Panel title="Templates" note="One auto-layout template per archetype, in all three sizes. Build phase 2 rebuilds the top four first: Comparison, Quote card, Sale hero, Model + slogan.">
      <table className="sw-table-list"><thead><tr><th>Archetype</th><th>Status</th><th>Sizes</th><th>Master file</th><th /></tr></thead>
        <tbody>{ARCHETYPES.map(a => <tr key={a}><td className="font-medium">{a}</td><td><span className="sw-status learning">Learning</span></td><td className="sw-note">—</td><td className="sw-note">—</td><td><button type="button" className="sw-btn ghost small" disabled title="After the templates exist">Preview with ticket…</button></td></tr>)}</tbody></table>
    </Panel>
  );
}

// ── 6.5 Output rules ──
function OutputSection({ settings, save }) {
  const [sizes, setSizes] = useState(settings.sizes);
  const [zone, setZone] = useState(settings.safe_zones?.['900x1600'] || { top: 224, bottom: 560, left: 54, right: 54 });
  const [layers, setLayers] = useState((settings.layers || []).join(', '));
  const [st, setSt] = useState({ trigger: (settings.trigger_statuses || []).join(', '), groups: (settings.queue_groups || []).join(', '), statuses: (settings.queue_statuses || settings.queue_fallback_statuses || []).join(', '), handoff: settings.handoff_status || '' });
  const tall = sizes['1080x1350'] ? (sizes['900x1600'] && sizes['1200x1200'] ? 4550 : null) : 3100;
  const risky = CAPTAIN_TRIGGERS.includes(st.handoff.trim().toLowerCase());
  const W = 150; const k = W / 900;
  return (
    <>
      <Panel title="Sizes" note="Every ticket gets these, one row each in the section. 4:5 is new for the team and on by default." right={<button type="button" className="sw-btn small" onClick={() => save({ sizes })}>Save</button>}>
        <div className="flex flex-wrap gap-4">
          {Object.keys(sizes).map(s => <label key={s} className="flex items-center gap-2 text-[14px]"><input type="checkbox" checked={!!sizes[s]} onChange={e => setSizes({ ...sizes, [s]: e.target.checked })} /> {s.replace('x', ' × ')}</label>)}
        </div>
        {tall && <div className="sw-note">Sections are {tall} px tall with these sizes.</div>}
      </Panel>
      <Panel title="Safe zone · 900 × 1600" note="Where Meta’s Reels and Stories UI covers the frame. Every frame gets a locked, hidden “Safe zone” layer drawn from this." right={<button type="button" className="sw-btn small" onClick={() => save({ safe_zones: { ...settings.safe_zones, '900x1600': zone } })}>Save</button>}>
        <div className="flex flex-wrap items-start gap-6">
          <div className="grid grid-cols-2 gap-2">
            {['top', 'bottom', 'left', 'right'].map(side => <label key={side} className="text-[13px] flex flex-col gap-1"><span className="sw-label capitalize">{side} (px)</span><input type="number" min={0} max={900} className="sw-input w-28" value={zone[side]} onChange={e => setZone({ ...zone, [side]: Number(e.target.value) || 0 })} /></label>)}
          </div>
          <svg width={W} height={1600 * k} viewBox={`0 0 ${W} ${1600 * k}`} aria-label="Safe zone preview" className="sw-print">
            <rect width={W} height={1600 * k} fill="var(--sw-card)" />
            <rect y={0} width={W} height={zone.top * k} fill="#f5eda0" opacity=".8" />
            <rect y={1600 * k - zone.bottom * k} width={W} height={zone.bottom * k} fill="#f5eda0" opacity=".8" />
            <rect width={zone.left * k} height={1600 * k} fill="#f5eda0" opacity=".5" />
            <rect x={W - zone.right * k} width={zone.right * k} height={1600 * k} fill="#f5eda0" opacity=".5" />
            <text x={W / 2} y={(1600 * k) / 2} textAnchor="middle" fontSize="11" fill="var(--sw-muted)">safe area</text>
          </svg>
        </div>
      </Panel>
      <Panel title="Layer names" note="The fixed vocabulary inside every frame." right={<button type="button" className="sw-btn small" onClick={() => save({ layers: layers.split(',') })}>Save</button>}>
        <input className="sw-input w-full" value={layers} onChange={e => setLayers(e.target.value)} />
      </Panel>
      <Panel title="Queue & statuses" note="The Tickets list shows Particle · Meta work in these groups and statuses (any other ticket opens by pasting its link). On Air moves a built ticket to the hand-off status." right={<button type="button" className="sw-btn small" onClick={() => save({ trigger_statuses: st.trigger.split(','), queue_groups: st.groups.split(','), queue_statuses: st.statuses.split(','), handoff_status: st.handoff })}>Save</button>}>
        <label className="text-[13px] flex flex-col gap-1"><span className="sw-label">Groups</span><input className="sw-input" value={st.groups} onChange={e => setSt({ ...st, groups: e.target.value })} placeholder="Form Requests" /></label>
        <label className="text-[13px] flex flex-col gap-1"><span className="sw-label">Statuses</span><input className="sw-input" value={st.statuses} onChange={e => setSt({ ...st, statuses: e.target.value })} placeholder="Pending, Ready for Assignment" /></label>
        <label className="text-[13px] flex flex-col gap-1"><span className="sw-label">Trigger status (once it exists on the board)</span><input className="sw-input" value={st.trigger} onChange={e => setSt({ ...st, trigger: e.target.value })} /></label>
        <label className="text-[13px] flex flex-col gap-1"><span className="sw-label">Hand-off status</span><input className="sw-input" value={st.handoff} onChange={e => setSt({ ...st, handoff: e.target.value })} /></label>
        {risky && <div className="sw-panel px-3 py-2 text-[13px] sw-warn" style={{ border: 0 }}>“{st.handoff}” starts a Captain Caption review — pick a status that doesn’t, so the Captain only proofs the designer’s finished version.</div>}
      </Panel>
    </>
  );
}

// ── 6.6 Connections ──
const CONN = [['figma', 'Figma'], ['monday', 'monday'], ['upspring', 'Upspring'], ['afterlife', 'AfterLife'], ['higgsfield', 'Higgsfield'], ['claude', 'Claude API']];
function ConnectionsSection({ overview, notify }) {
  const c = overview?.connections || {};
  const [key, setKey] = useState(null);
  const make = async () => {
    if (overview?.plugin?.key && !window.confirm('Make a new key? The plugin stops working until the new key is pasted in.')) return;
    try { setKey((await swipeApi.bridgeKey()).key); } catch (e) { notify(e.message, true); }
  };
  const seen = overview?.plugin?.seen;
  return (
    <>
    <Panel title="Figma plugin — Swipe builder" note="Figma’s REST API can’t create layers, so builds are drawn by a small plugin open in the target file. It asks CP for work every few seconds and draws exactly the planned layers.">
      <ol className="list-decimal pl-5 text-[13px] flex flex-col gap-1">
        <li>In the Figma desktop app: Plugins → Development → Import plugin from manifest → this CP folder › <code>figma-plugin/swipe-builder/manifest.json</code>.</li>
        <li>Open the Captain Caption test file, run Plugins → Development → Swipe builder, and paste the key below once.</li>
        <li>Leave it open: it builds every queued Rehearsal build and swaps regenerated images.</li>
      </ol>
      <div className="flex flex-wrap items-center gap-3 text-[13px]">
        <button type="button" className="sw-btn small" onClick={make}>{overview?.plugin?.key ? 'Make a new key' : 'Make the plugin key'}</button>
        <span className="sw-note">{overview?.plugin?.key ? `Key made ${overview.plugin.key_made || ''}` : 'No key yet'}{seen ? ` · plugin last seen ${new Date(seen.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} in “${seen.file_name || seen.file_key}”` : ' · the plugin hasn’t called yet'}</span>
      </div>
      {key && (
        <div className="rounded-xl p-3 text-[13px] flex flex-wrap items-center gap-2" style={{ background: 'var(--sw-safe)', color: '#3b3400' }}>
          <code className="font-mono break-all flex-1">{key}</code>
          <button type="button" className="sw-btn small" onClick={() => { navigator.clipboard?.writeText(key); notify('Copied — paste it into the plugin'); }}>Copy</button>
          <div className="w-full text-[12px]">Shown once. Paste it into the Swipe builder plugin; CP keeps only a fingerprint of it.</div>
        </div>
      )}
    </Panel>
    <Panel title="Connections" note="Tokens live on the server and are never shown here.">
      <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}>
        {CONN.map(([k, label]) => {
          const x = c[k] || {};
          return (
            <div key={k} className="rounded-xl p-4" style={{ background: 'var(--sw-card)' }}>
              <div className="flex items-center gap-2 font-semibold text-[14px]">{x.connected ? <CheckCircle2 size={15} style={{ color: 'var(--sw-ok)' }} /> : <XCircle size={15} style={{ color: 'var(--sw-kill)' }} />}{label}</div>
              <div className="sw-note mt-1">{x.connected ? (x.handle ? `as ${x.handle}` : 'connected') : (x.error || 'not connected')}</div>
              {x.note && <div className="sw-note mt-1">{x.note}</div>}
              {k === 'figma' && <div className="sw-note mt-1">Writes: through the Figma plugin build step (Figma’s REST API can’t create layers).</div>}
              {x.mode && <div className="sw-note mt-1">{x.mode}</div>}
            </div>
          );
        })}
      </div>
    </Panel>
    </>
  );
}

// ── 6.7 Access and limits ──
function AccessSection({ settings, save }) {
  const [caps, setCaps] = useState(settings.caps);
  return (
    <>
      <Panel title="Who can use Swipe" note="The backpanel stays Admin-only whatever this says.">
        <div className="flex flex-wrap gap-2">
          {[['admin', 'Admins (pilot)'], ['editor', 'Editors — designers run it'], ['everyone', 'Everyone']].map(([k, label]) => (
            <button key={k} type="button" className={`sw-btn small ${settings.access === k ? '' : 'ghost'}`} onClick={() => save({ access: k }, `Swipe is open to: ${label}`)}>{label}</button>
          ))}
        </div>
      </Panel>
      <Panel title="Limits" note="One write per Figma file at a time (a file lock)." right={<button type="button" className="sw-btn small" onClick={() => save({ caps: Object.fromEntries(Object.entries(caps).map(([k, v]) => [k, Number(v) || 0])) })}>Save</button>}>
        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' }}>
          {[['higgsfield_per_run', 'Higgsfield images a run'], ['higgsfield_per_day', 'Higgsfield images a day'], ['rehearsal_higgsfield_per_run', 'Rehearsal cap a run'], ['claude_usd_per_day', 'Claude spend a day ($)']].map(([k, label]) => (
            <label key={k} className="text-[13px] flex flex-col gap-1"><span className="sw-label">{label}</span><input type="number" min={0} className="sw-input" value={caps[k] ?? ''} onChange={e => setCaps({ ...caps, [k]: e.target.value })} /></label>
          ))}
        </div>
      </Panel>
    </>
  );
}

// ── 6.8 Runs log ──
function RunsSection() {
  const [runs, setRuns] = useState(null);
  useEffect(() => { swipeApi.runs().then(r => setRuns(r.runs)).catch(() => setRuns([])); }, []);
  return (
    <Panel title="Runs" note="Every run: ticket, mode, who started it, concepts shipped and killed, frames built, credits, result.">
      {!runs ? <Loader2 className="animate-spin" size={16} /> : runs.length ? (
        <table className="sw-table-list"><thead><tr><th>Started</th><th>Ticket</th><th>Mode</th><th>By</th><th>Status</th></tr></thead>
          <tbody>{runs.map(r => <tr key={r.id}><td>{fmt(r.started_at)}</td><td>{r.name || r.monday_item_id}</td><td>{r.mode}</td><td>{r.started_by || '—'}</td><td>{r.status}</td></tr>)}</tbody></table>
      ) : <div className="sw-note">No runs yet. They start with “Deal concepts”, the next build step.</div>}
    </Panel>
  );
}
