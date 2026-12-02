// The branded PDF pack (Tomer, 2 Dec 2026): cover · script table · storyboard · Shoot Mode shot board · shot list by
// set-up. No PDF package: print-ready HTML (A4 landscape, page breaks) printed through a hidden iframe, so the
// browser's "Save as PDF" makes the file — no popup to be blocked. Scene text is reflowed and sanitized exactly like
// the share page (sceneText.js + DOMPurify); every other value is escaped.
//
//   printScriptPack({ script, scenes, shoot, sections, version, approval, frameRatio })   — when you have the data
//   downloadScriptPdf(scriptId, { scenes, script, shoot, sections })                       — the editor: fetches the rest
import DOMPurify from 'dompurify';
import { reflowHtml, sceneSeconds, durationLabel, fmtRuntime } from '../../../lib/sceneText';
import { getScript, getShoot, getVersions, listApprovals } from './shareApi';
import { statusMeta, fmtDate } from './shareMeta';

const PURIFY = { ALLOWED_TAGS: ['b', 'i', 'u', 'strong', 'em', 'span', 'br', 'p'], ALLOWED_ATTR: ['class', 'data-muted'] };
const SIZE_NAMES = { EWS: 'Extreme wide', WS: 'Wide', MWS: 'Medium wide', MS: 'Medium', MCU: 'Medium close-up', CU: 'Close-up', ECU: 'Extreme close-up', INSERT: 'Insert' };

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// for CSS strings inside <style>: no quotes, backslashes, line breaks or angle brackets (no way out of the string or the tag)
const cssStr = (v) => String(v ?? '').replace(/[\\"'\n\r<>]/g, ' ').slice(0, 90);
const safeUrl = (u) => (/^(https?:\/\/|\/(?!\/)|data:image\/)/i.test(String(u || '').trim()) ? esc(String(u).trim()) : '');
const rich = (html, field) => DOMPurify.sanitize(reflowHtml(html, { field }), PURIFY);
const hasText = (html) => !!String(html || '').replace(/<[^>]*>|&nbsp;/g, '').trim();
const pad2 = (n) => String(n).padStart(2, '0');
const secs = (d) => (typeof d === 'number' ? `${Math.round(d * 10) / 10}s` : esc(d || ''));

/** '16:9' / '9 / 16' / null → a CSS aspect-ratio and whether it's tall. */
function ratioOf(r) {
  const m = String(r || '').match(/(\d+(?:\.\d+)?)\s*[:/x]\s*(\d+(?:\.\d+)?)/);
  const w = m ? +m[1] : 16; const h = m ? +m[2] : 9;
  return { css: `${w} / ${h}`, tall: h > w * 1.1, square: Math.abs(w - h) < 0.15 * w };
}

/** Shots grouped by set-up, in the set-ups' shooting order; shots without a known set-up last. */
export function shotsBySetup(shoot) {
  const setups = Array.isArray(shoot?.setups) ? shoot.setups : [];
  const shots = [...(Array.isArray(shoot?.shots) ? shoot.shots : [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const groups = setups.map((s) => ({ setup: s, shots: shots.filter((x) => x.setup === s.id) }));
  const known = new Set(setups.map((s) => s.id));
  const rest = shots.filter((x) => !known.has(x.setup));
  if (rest.length) groups.push({ setup: { id: '—', location: 'Not in a set-up', description: '', minutes: null }, shots: rest });
  return groups.filter((g) => g.shots.length);
}

const STYLE = (title, origin) => `
@font-face { font-family: 'Epilogue'; src: url('${origin}/fonts/Epilogue-Variable.ttf') format('truetype'); font-weight: 100 900; }
@page { size: A4 landscape; margin: 11mm 12mm 13mm; }
@page { @bottom-left { content: "${cssStr(title)}"; font: 500 7.5pt Inter, system-ui, sans-serif; color: #9ca3af; }
        @bottom-right { content: counter(page) " / " counter(pages); font: 500 7.5pt Inter, system-ui, sans-serif; color: #9ca3af; } }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
html, body { margin: 0; background: #fff; }
body { font: 9pt/1.45 Inter, Epilogue, system-ui, -apple-system, 'Segoe UI', sans-serif; color: #111827; }
.disp { font-family: 'Sofia Sans Extra Condensed', 'Arial Narrow', Inter, sans-serif; }
.page { break-after: page; }
.page:last-child { break-after: auto; }
p { margin: 0 0 1.2mm; } p:last-child { margin-bottom: 0; }
.muted { color: #6b7280; }
[data-muted], .vo-muted { color: #9ca3af; }

/* cover */
.cover { height: 184mm; display: flex; flex-direction: column; justify-content: space-between; padding: 4mm 2mm 2mm; position: relative; }
.cover:before { content: ''; position: absolute; inset: 0 0 auto 0; height: 2.2mm; border-radius: 2mm; background: linear-gradient(90deg, #4f46e5, #818cf8 60%, #c7d2fe); }
.kicker { margin-top: 10mm; font: 600 8.5pt Inter, sans-serif; letter-spacing: .22em; text-transform: uppercase; color: #4f46e5; }
.cover h1 { margin: 5mm 0 0; font-weight: 800; font-size: 60pt; line-height: .92; letter-spacing: .005em; text-transform: uppercase; max-width: 230mm; }
.cover .sub { margin-top: 4mm; font-size: 12pt; color: #4b5563; }
.meta { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 0; border-top: 1pt solid #111827; }
.meta div { padding: 3.5mm 4mm 0 0; }
.meta dt { font: 600 7pt Inter, sans-serif; letter-spacing: .16em; text-transform: uppercase; color: #9ca3af; }
.meta dd { margin: 1mm 0 0; font-size: 11.5pt; font-weight: 600; color: #111827; }
.pill { display: inline-block; padding: .6mm 2.4mm; border-radius: 99mm; font-size: 8.5pt; font-weight: 600; }
.pill.draft { background: #f3f4f6; color: #4b5563; } .pill.review { background: #fffbeb; color: #b45309; }
.pill.approved { background: #ecfdf5; color: #047857; } .pill.production { background: #eef2ff; color: #4338ca; } .pill.archived { background: #f3f4f6; color: #9ca3af; }
.stamp { display: inline-flex; align-items: center; gap: 3mm; margin-top: 7mm; padding: 2.5mm 4mm; border: 1.2pt solid #059669; border-radius: 2.5mm; color: #047857; font-weight: 600; font-size: 10pt; }
.stamp b { font: 800 13pt 'Sofia Sans Extra Condensed', Inter, sans-serif; letter-spacing: .12em; }
.toc { display: flex; gap: 6mm; margin-top: 6mm; font-size: 9pt; color: #6b7280; }
.toc span:before { content: '•'; margin-right: 2mm; color: #c7d2fe; }

/* section heads */
.head { display: flex; align-items: flex-end; justify-content: space-between; gap: 6mm; padding-bottom: 2.2mm; margin-bottom: 4mm; border-bottom: 1.2pt solid #111827; }
.head h2 { margin: 0; font-weight: 800; font-size: 22pt; line-height: 1; text-transform: uppercase; letter-spacing: .02em; }
.head .r { font-size: 8pt; color: #6b7280; text-align: right; }

/* script table */
table { width: 100%; border-collapse: collapse; }
thead { display: table-header-group; }
th { font: 600 7pt Inter, sans-serif; letter-spacing: .14em; text-transform: uppercase; color: #6b7280; text-align: left; padding: 0 2mm 2mm; border-bottom: 1pt solid #d1d5db; }
td { padding: 2.6mm 2mm; border-bottom: .5pt solid #e5e7eb; vertical-align: top; }
tr { break-inside: avoid; }
.num { font: 800 13pt 'Sofia Sans Extra Condensed', Inter, sans-serif; color: #111827; }
.loc { font: 700 10.5pt 'Sofia Sans Extra Condensed', Inter, sans-serif; text-transform: uppercase; letter-spacing: .04em; }
.hear { color: #312e81; }
.thumb { width: 42mm; border-radius: 1.5mm; overflow: hidden; background: #f3f4f6; }
.thumb img { display: block; width: 100%; height: 100%; object-fit: cover; }
.dur { white-space: nowrap; color: #4b5563; font-variant-numeric: tabular-nums; }

/* storyboard + shot board */
.grid { display: grid; gap: 4.5mm; }
.card { break-inside: avoid; border: .6pt solid #e5e7eb; border-radius: 2.5mm; overflow: hidden; background: #fff; }
.frame { position: relative; background: linear-gradient(135deg, #f3f4f6, #e5e7eb); overflow: hidden; }
.frame img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.frame .no { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: #9ca3af; font-size: 8pt; }
.badge { position: absolute; top: 1.8mm; left: 2mm; font: 800 14pt 'Sofia Sans Extra Condensed', Inter, sans-serif; color: #fff; text-shadow: 0 .3mm 1.5mm rgba(0,0,0,.55); }
.chipd { position: absolute; top: 2mm; right: 2mm; padding: .3mm 1.8mm; border-radius: 99mm; background: rgba(0,0,0,.55); color: #fff; font-size: 7pt; font-weight: 600; }
.body { padding: 2.6mm 3mm 3mm; }
.body .loc { font-size: 10pt; margin-bottom: 1mm; }
.see { font-size: 8pt; color: #374151; }
.vo { margin-top: 1.8mm; padding: 1.6mm 2.2mm; border-radius: 1.6mm; background: #eef2ff; color: #312e81; font-size: 7.6pt; }
.vo.lbl:before { content: 'VO  '; font-weight: 700; letter-spacing: .1em; font-size: 6.5pt; color: #6366f1; }
.chips { display: flex; flex-wrap: wrap; gap: 1mm; margin-bottom: 1.4mm; }
.chips span { padding: .2mm 1.6mm; border-radius: 99mm; background: #f3f4f6; color: #374151; font-size: 6.8pt; font-weight: 600; }
.act { font-size: 7.8pt; color: #111827; }
.sup { margin-top: 1.2mm; font-size: 7pt; color: #b45309; }
.sup:before { content: 'SUPER  '; font-weight: 700; letter-spacing: .1em; font-size: 6.3pt; }

/* shot list */
.setup { break-inside: avoid; margin: 5mm 0 2mm; display: flex; align-items: baseline; gap: 4mm; }
.setup:first-of-type { margin-top: 0; }
.setup .id { font: 800 18pt 'Sofia Sans Extra Condensed', Inter, sans-serif; color: #4f46e5; }
.setup .name { font: 800 14pt 'Sofia Sans Extra Condensed', Inter, sans-serif; text-transform: uppercase; letter-spacing: .03em; }
.setup .d { font-size: 8pt; color: #6b7280; }
.setup .t { margin-left: auto; font-size: 8pt; color: #4b5563; white-space: nowrap; }
.sl td { font-size: 7.8pt; padding: 1.8mm 1.6mm; }
.sl th { padding: 0 1.6mm 1.6mm; }
.code { font: 800 11pt 'Sofia Sans Extra Condensed', Inter, sans-serif; }
`;

function cover(d) {
  const { script, scenes, shoot, version, approval, sections } = d;
  const st = statusMeta(script.status);
  const total = scenes.reduce((n, s) => n + sceneSeconds(s), 0);
  const product = shoot?.product || script.product || '';
  const parts = [sections.table && 'Script', sections.storyboard && 'Storyboard', sections.shoot && shoot && 'Shot board', sections.shoot && shoot && 'Shot list'].filter(Boolean);
  const meta = [
    ['Product', product || '—'],
    ['Production', script.project_name || '—'],
    ['Version', version?.number ? `v${version.number}` : '—'],
    ['Date', fmtDate(new Date())],
    ['Runtime', `${fmtRuntime(total)} · ${scenes.length} scene${scenes.length === 1 ? '' : 's'}`],
  ];
  return `<section class="page cover">
    <div>
      <div class="kicker">${esc(script.brand_name || 'Script')} · Script pack</div>
      <h1 class="disp">${esc(script.title || 'Untitled script')}</h1>
      <div class="sub"><span class="pill ${esc(script.status || 'draft')}">${esc(st.label)}</span>${shoot?.shots?.length ? ` &nbsp;·&nbsp; ${shoot.shots.length} shots in ${(shoot.setups || []).length || 1} set-up${(shoot.setups || []).length === 1 ? '' : 's'}` : ''}</div>
      ${approval ? `<div class="stamp"><b>APPROVED</b> by ${esc(approval.name || 'the client')} · ${esc(fmtDate(approval.at))}${approval.version_number ? ` · v${esc(approval.version_number)}` : ''}${approval.changed_since ? ' · edited since' : ''}</div>` : ''}
      <div class="toc">${parts.map((p) => `<span>${esc(p)}</span>`).join('')}</div>
    </div>
    <dl class="meta">${meta.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
  </section>`;
}

const head = (title, d, right = '') => `<div class="head"><h2 class="disp">${esc(title)}</h2><div class="r">${esc(d.script.title || '')}${d.version?.number ? ` · v${esc(d.version.number)}` : ''}${right ? `<br>${right}` : ''}</div></div>`;

function scriptTable(d) {
  const { scenes } = d;
  const ratio = ratioOf(d.frameRatio);
  const rows = scenes.map((s, i) => {
    const img = (s.images || []).find((x) => x?.url);
    return `<tr>
      <td class="num">${pad2(i + 1)}</td>
      <td class="loc">${esc(s.location || '')}</td>
      <td>${hasText(s.what_we_see) ? rich(s.what_we_see, 'see') : '<span class="muted">—</span>'}</td>
      <td class="hear">${hasText(s.what_we_hear) ? rich(s.what_we_hear, 'hear') : '<span class="muted">—</span>'}</td>
      <td class="dur">${esc(durationLabel(s))}</td>
      <td>${img && safeUrl(img.url) ? `<div class="thumb" style="aspect-ratio:${ratio.css};${ratio.tall ? 'width:22mm' : ''}"><img src="${safeUrl(img.url)}" alt=""></div>` : ''}</td>
    </tr>`;
  }).join('');
  return `<section class="page">${head('Script', d, `${scenes.length} scenes`)}
    <table><colgroup><col style="width:10mm"><col style="width:36mm"><col><col><col style="width:16mm"><col style="width:46mm"></colgroup>
    <thead><tr><th>#</th><th>Location</th><th>What we see</th><th>What we hear</th><th>Time</th><th>Frame</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="6" class="muted">No scenes</td></tr>'}</tbody></table></section>`;
}

function storyboard(d) {
  const ratio = ratioOf(d.frameRatio);
  const cols = ratio.tall ? 5 : 3;
  const cards = d.scenes.map((s, i) => {
    const imgs = (s.images || []).filter((x) => x?.url);
    const u = safeUrl(imgs[0]?.url);
    return `<article class="card">
      <div class="frame" style="aspect-ratio:${ratio.css}">${u ? `<img src="${u}" alt="">` : '<div class="no">No frame yet</div>'}
        <span class="badge">${pad2(i + 1)}</span><span class="chipd">${esc(durationLabel(s))}${imgs.length > 1 ? ` · ${imgs.length} frames` : ''}</span></div>
      <div class="body">
        <div class="loc">${esc(s.location || `Scene ${i + 1}`)}</div>
        ${hasText(s.what_we_see) ? `<div class="see">${rich(s.what_we_see, 'see')}</div>` : ''}
        ${hasText(s.what_we_hear) ? `<div class="vo">${rich(s.what_we_hear, 'hear')}</div>` : ''}
      </div></article>`;
  }).join('');
  return `<section class="page">${head('Storyboard', d)}<div class="grid" style="grid-template-columns:repeat(${cols},minmax(0,1fr))">${cards}</div></section>`;
}

function shotBoard(d) {
  const shoot = d.shoot;
  const ratio = ratioOf(shoot.aspect);
  const cols = ratio.tall ? 6 : 4;
  const setupName = Object.fromEntries((shoot.setups || []).map((s) => [s.id, s.location]));
  const shots = [...shoot.shots].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const total = shots.reduce((n, s) => n + (Number(s.duration) || 0), 0);
  const cards = shots.map((s) => {
    const u = safeUrl(s.frame?.url);
    return `<article class="card">
      <div class="frame" style="aspect-ratio:${ratio.css}">${u ? `<img src="${u}" alt="">` : '<div class="no">No frame yet</div>'}
        <span class="badge">${esc(s.code || '')}</span>${s.duration ? `<span class="chipd">${secs(s.duration)}</span>` : ''}</div>
      <div class="body">
        <div class="chips">${[s.size, s.angle, s.move, s.lens].filter(Boolean).map((c) => `<span>${esc(c)}</span>`).join('')}${s.setup ? `<span>Set-up ${esc(s.setup)}${setupName[s.setup] ? ` · ${esc(setupName[s.setup])}` : ''}</span>` : ''}</div>
        ${s.action ? `<div class="act">${esc(s.action)}</div>` : ''}
        ${s.audio ? `<div class="vo lbl">${esc(s.audio)}</div>` : ''}
        ${s.super ? `<div class="sup">${esc(s.super)}</div>` : ''}
      </div></article>`;
  }).join('');
  return `<section class="page">${head('Shot board', d, `${shots.length} shots · ${fmtRuntime(total)}`)}<div class="grid" style="grid-template-columns:repeat(${cols},minmax(0,1fr))">${cards}</div></section>`;
}

function shotList(d) {
  const groups = shotsBySetup(d.shoot);
  const totalMin = (d.shoot.setups || []).reduce((n, s) => n + (Number(s.minutes) || 0), 0);
  const body = groups.map(({ setup, shots }) => {
    const t = shots.reduce((n, s) => n + (Number(s.duration) || 0), 0);
    return `<div class="setup"><span class="id">${esc(setup.id)}</span><span class="name">${esc(setup.location || '')}</span>
        <span class="d">${esc(setup.description || '')}</span>
        <span class="t">${setup.minutes ? `~${esc(setup.minutes)} min · ` : ''}${shots.length} shot${shots.length === 1 ? '' : 's'} · ${fmtRuntime(t)}</span></div>
      <table class="sl"><colgroup><col style="width:11mm"><col style="width:20mm"><col style="width:20mm"><col style="width:20mm"><col style="width:13mm"><col><col><col style="width:26mm"><col style="width:26mm"><col style="width:10mm"><col style="width:30mm"></colgroup>
      <thead><tr><th>Shot</th><th>Size</th><th>Angle</th><th>Move</th><th>Lens</th><th>Action</th><th>Audio / super</th><th>Cast</th><th>Props</th><th>Time</th><th>Notes</th></tr></thead>
      <tbody>${shots.map((s) => `<tr>
        <td class="code">${esc(s.code || '')}</td>
        <td>${esc(SIZE_NAMES[s.size] || s.size || '')}</td><td>${esc(s.angle || '')}</td><td>${esc(s.move || '')}</td><td>${esc(s.lens || '')}</td>
        <td>${esc(s.action || '')}${s.product ? ' <b style="color:#4f46e5">· product</b>' : ''}</td>
        <td class="hear">${esc(s.audio || '')}${s.super ? `<div class="sup">${esc(s.super)}</div>` : ''}</td>
        <td>${esc((s.cast || []).join(', '))}${s.wardrobe ? `<div class="muted">${esc(s.wardrobe)}</div>` : ''}</td>
        <td>${esc((s.props || []).join(', '))}</td>
        <td class="dur">${s.duration ? secs(s.duration) : ''}</td>
        <td class="muted">${esc(s.notes || '')}</td></tr>`).join('')}</tbody></table>`;
  }).join('');
  return `<section class="page">${head('Shot list', d, `By set-up${totalMin ? ` · ~${Math.round(totalMin / 6) / 10} h on set` : ''}`)}${body}</section>`;
}

/**
 * The pack as one HTML document. data: { script, scenes, shoot, sections: { table, storyboard, shoot }, version,
 * approval, frameRatio, origin }. sections default to everything there is.
 */
export function buildPackHtml(data) {
  const script = data.script || {};
  const scenes = Array.isArray(data.scenes) ? data.scenes : (Array.isArray(script.scenes) ? script.scenes : []);
  const shoot = data.shoot && Array.isArray(data.shoot.shots) && data.shoot.shots.length ? data.shoot : null;
  const sections = { table: true, storyboard: true, shoot: true, ...(data.sections || {}) };
  const origin = data.origin || (typeof window !== 'undefined' ? window.location.origin : '');
  const d = { ...data, script, scenes, shoot, sections };
  const title = `${script.title || 'Script'} — script pack`;
  const pages = [
    cover(d),
    sections.table && scriptTable(d),
    sections.storyboard && storyboard(d),
    sections.shoot && shoot && shotBoard(d),
    sections.shoot && shoot && shotList(d),
  ].filter(Boolean).join('\n');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Sofia+Sans+Extra+Condensed:wght@600;700;800&display=swap" rel="stylesheet">
<style>${STYLE(script.title || 'Script', String(origin).replace(/[^A-Za-z0-9:./_-]/g, ''))}</style></head><body>${pages}</body></html>`;
}

/** Wait for the pictures and fonts of a document (or the timeout), so the PDF isn't missing frames. */
function waitForAssets(doc, ms = 12000) {
  const imgs = [...doc.images].filter((im) => !im.complete);
  const loads = imgs.map((im) => new Promise((r) => { im.addEventListener('load', r, { once: true }); im.addEventListener('error', r, { once: true }); }));
  const fonts = doc.fonts?.ready?.catch?.(() => {}) || Promise.resolve();
  return Promise.race([Promise.all([...loads, fonts]), new Promise((r) => setTimeout(r, ms))]);
}

/** Print the pack (the browser's dialog → "Save as PDF"). Resolves when the dialog has been opened. */
export function printScriptPack(data) {
  const html = buildPackHtml(data);
  const fileTitle = `${(data.script?.title || 'Script').replace(/[\\/:*?"<>|]+/g, ' ').trim()} — script pack`;
  return new Promise((resolve) => {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.setAttribute('title', 'Script pack');
    iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    let done = false;
    iframe.onload = async () => {
      if (done) return;
      done = true;
      const w = iframe.contentWindow;
      await waitForAssets(iframe.contentDocument);
      const prevTitle = document.title;
      document.title = fileTitle;      // Chrome names the PDF after the page title
      const cleanup = () => { document.title = prevTitle; setTimeout(() => iframe.remove(), 500); };
      w.addEventListener('afterprint', cleanup, { once: true });
      setTimeout(() => { if (iframe.isConnected) cleanup(); }, 120000);
      try { w.focus(); w.print(); } catch { cleanup(); }
      resolve(true);
    };
    iframe.srcdoc = html;
    document.body.appendChild(iframe);
  });
}

/**
 * For the editor: everything the pack needs for a script, then print. Pass `scenes` to print what's on screen (unsaved
 * edits included); `shoot` when the editor already has it; `sections` to leave parts out.
 */
export async function downloadScriptPdf(scriptId, { scenes, script, shoot, sections, frameRatio } = {}) {
  const [s, sh, versions, approvals] = await Promise.all([
    script ? Promise.resolve(script) : getScript(scriptId),
    shoot !== undefined ? Promise.resolve(shoot) : getShoot(scriptId),
    getVersions(scriptId),
    listApprovals(scriptId).then((r) => r.approvals || []).catch(() => []),
  ]);
  const latest = Array.isArray(versions) && versions.length ? Math.max(...versions.map((v) => v.version_number || 0)) : 0;
  const approved = ['approved', 'production'].includes(s.status) ? approvals.find((a) => a.decision === 'approved') : null;
  return printScriptPack({
    script: s, scenes: scenes || s.scenes || [], shoot: sh && sh.shots?.length ? sh : null, sections, frameRatio,
    version: latest ? { number: latest } : null,
    approval: approved ? { name: approved.name, at: approved.created_at, version_number: approved.version_number } : null,
  });
}
