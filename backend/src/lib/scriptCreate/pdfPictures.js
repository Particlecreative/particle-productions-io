/**
 * Pictures inside a PDF become the scenes' frames (Tomer, 2 Dec 2026: "build the rest"). `pdfimages` (poppler-utils,
 * in the backend image) pulls every embedded picture out with its page number; each scene knows the page it starts on
 * (Claude reads that from the PDF), so a picture goes to the scene of its page — several scenes on one page share that
 * page's pictures in order. Tiny pictures (logos, icons, rules) are left out.
 */
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const MAX = 24;

/** Is pdfimages installed? (cached) */
let available = null;
function hasPdfImages() {
  if (available !== null) return Promise.resolve(available);
  return new Promise((resolve) => execFile('pdfimages', ['-v'], { timeout: 5000 }, (err) => { available = !err || err.code !== 'ENOENT'; resolve(available); }));
}

/** A PNG's width × height from its header (or null). (pure) */
function pngSize(buf) {
  if (!buf || buf.length < 24 || buf.toString('ascii', 1, 4) !== 'PNG') return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

/** "img-003-012.png" → page 3. (pure) */
function pageOf(name) { const m = /-(\d{3,})-\d{3,}\.png$/.exec(name); return m ? Number(m[1]) : null; }

/**
 * Which scene each picture goes to. scenePages = [page | null per scene, in order]; pics = [{ page }]. → [sceneIdx] (pure)
 * A picture on page P goes to the scenes starting on P (shared out in order); if none starts there, to the last scene
 * that started before P.
 */
function placePictures(scenePages = [], pics = []) {
  const byPage = new Map();
  scenePages.forEach((p, i) => { if (Number.isInteger(p)) { if (!byPage.has(p)) byPage.set(p, []); byPage.get(p).push(i); } });
  const used = new Map();
  return pics.map((pic) => {
    const on = byPage.get(pic.page);
    if (on?.length) { const k = used.get(pic.page) || 0; used.set(pic.page, k + 1); return on[Math.min(k, on.length - 1)]; }
    let best = -1;
    scenePages.forEach((p, i) => { if (Number.isInteger(p) && p <= pic.page && (best < 0 || p >= scenePages[best])) best = i; });
    return best >= 0 ? best : (scenePages.length ? 0 : -1);
  });
}

/**
 * Which extracted pictures are frames: big enough (not an icon or a rule), not a thin banner, not blank, and not the
 * same picture repeated on 3+ pages (a logo or page background). The same picture twice on one page is kept once. (pure)
 */
function keepFrames(pics) {
  const hash = (b) => require('crypto').createHash('sha1').update(b).digest('hex');
  const pagesOf = new Map();
  const items = pics.map((p) => ({ ...p, h: hash(p.buffer), size: pngSize(p.buffer) }));
  for (const p of items) { if (!pagesOf.has(p.h)) pagesOf.set(p.h, new Set()); pagesOf.get(p.h).add(p.page); }
  const seen = new Set();
  return items.filter((p) => {
    const s = p.size;
    if (!p.page || !s || s.w < 240 || s.h < 160 || p.buffer.length < 3000) return false;
    if (Math.max(s.w / s.h, s.h / s.w) > 4) return false;
    if (pagesOf.get(p.h).size >= 3) return false;
    const key = `${p.h}:${p.page}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map(({ page, buffer }) => ({ page, buffer }));
}

/** Extract the PDF's pictures. → [{ page, buffer }] (big enough to be a frame), or [] when pdfimages isn't there. */
async function extract(buffer) {
  if (!(await hasPdfImages())) return [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-pdf-'));
  const file = path.join(dir, 'in.pdf');
  try {
    fs.writeFileSync(file, buffer);
    await new Promise((resolve, reject) => execFile('pdfimages', ['-png', '-p', file, path.join(dir, 'img')], { timeout: 60000 }, (err) => (err ? reject(err) : resolve())));
    const all = fs.readdirSync(dir).filter(n => n.endsWith('.png')).sort()
      .map((n) => ({ page: pageOf(n), buffer: fs.readFileSync(path.join(dir, n)) }));
    return keepFrames(all).slice(0, MAX * 2);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

/** Put the PDF's pictures on the scenes (scene.page = the page it starts on). deps.upload as in analyze.js. Never throws. */
async function attach(scenes, buffer, { fileName, deps, notes }) {
  try {
    const pics = await extract(buffer);
    if (!pics.length) return scenes;
    const where = placePictures(scenes.map(s => (Number.isInteger(s.page) ? s.page : null)), pics);
    const base = String(fileName || 'script').replace(/\.pdf$/i, '');
    let added = 0; let failed = 0;
    for (let k = 0; k < pics.length && added < MAX; k++) {
      const i = where[k];
      if (i < 0 || !scenes[i]) continue;
      try {
        const url = await deps.upload({ name: `${base} — page ${pics[k].page} picture ${k + 1}.png`, buffer: pics[k].buffer, mimeType: 'image/png', subfolder: 'Scripts/Imported Pictures' });
        scenes[i].images = [...(scenes[i].images || []), { id: require('crypto').randomUUID(), url, name: `Page ${pics[k].page}`, source: 'import' }];
        added++;
      } catch { failed++; if (failed >= 2 && !added) break; }
    }
    if (added) notes.push(`${added} picture${added === 1 ? '' : 's'} from the PDF became frames.`);
    if (!added && failed) notes.push('The PDF has pictures, but Google Drive isn’t connected, so they weren’t brought in. Connect it in Settings → Integrations.');
    return scenes;
  } catch (e) {
    console.warn('[scripts-create] PDF pictures:', e.message);
    return scenes;
  }
}

module.exports = { hasPdfImages, pngSize, pageOf, placePictures, keepFrames, extract, attach };
