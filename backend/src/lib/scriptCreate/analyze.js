/**
 * The script start box's import: a file, a Google Docs / Slides link or pasted script text → an editable preview
 * { title, scenes, source_file, notes }. Reuses POST /api/scripts/import (lib/scriptImportCore) and adds:
 *  - DOCX pictures become frames of the scene they sat next to
 *  - Fountain (.fountain) and Final Draft (.fdx) read locally, no AI
 *  - PDFs read by Claude directly (Gemini, the old path, is the fallback)
 *  - the original file kept on Google Drive (source_file); if Drive fails it's skipped silently
 * Every outside call comes through `deps` so the tests run without Claude, Drive or a database.
 */
const core = require('../scriptImportCore');
const ScriptText = require('../scriptText');
const { parseFountain, parseFdx } = require('./screenplay');

const ext = (name) => (String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || '';
const MAX_PICTURES = 24;
const WEB_IMAGES = /^image\/(png|jpe?g|gif|webp)$/i;

/** Drive's thumbnail link (what driveUploadBuffer returns) → a link that opens the file. */
const driveViewLink = (thumb) => {
  const id = (String(thumb || '').match(/[?&]id=([\w-]+)/) || [])[1];
  return id ? `https://drive.google.com/file/d/${id}/view` : thumb;
};

/**
 * Which scene each picture belongs to (pure — tested). A picture in a table row goes with that row's text; otherwise
 * with the next text after it (storyboards put the frame above its words), else the text before it. -1 = nowhere.
 */
function anchorImages(images, lines, lineScene) {
  return images.map((img) => {
    if (img.table) {
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].table === img.table && lines[i].row === img.row && lineScene[i] >= 0) return lineScene[i];
      }
    }
    for (let i = img.at; i < lineScene.length; i++) if (lineScene[i] >= 0) return lineScene[i];
    for (let i = Math.min(img.at, lineScene.length) - 1; i >= 0; i--) if (lineScene[i] >= 0) return lineScene[i];
    return -1;
  });
}

function defaultDeps() {
  return {
    importScenes: core.importScenes,
    linesToScenesDetailed: core.linesToScenesDetailed,
    async upload({ name, buffer, mimeType, subfolder }) {
      const { drive } = await core.getGoogleDrive();
      return core.driveUploadBuffer({ drive, fileName: name, buffer, mimeType, subfolder });
    },
    async docTitle(fileId) {
      const { drive } = await core.getGoogleDrive();
      const r = await drive.files.get({ fileId, fields: 'name', supportsAllDrives: true }, { timeout: 8000 });
      return r?.data?.name || '';
    },
    client: null,   // Anthropic client — null = the shared one
  };
}

/** DOCX → scenes with its pictures as frames. */
async function readDocx({ buffer, fileName }, deps, notes) {
  const mammoth = require('mammoth');
  const pics = [];
  const { value: html } = await mammoth.convertToHtml({ buffer }, {
    convertImage: mammoth.images.imgElement(async (image) => {
      const n = pics.length;
      pics.push({ contentType: image.contentType, read: () => image.read() });
      return { src: `cp-picture:${n}` };
    }),
  });
  const { lines, images } = core.htmlToLinesWithImages(html);
  const { scenes, lineScene } = await deps.linesToScenesDetailed(lines, fileName || 'script', { client: deps.client || undefined });
  if (!images.length) return scenes;

  const where = anchorImages(images, lines, lineScene);
  const base = String(fileName || 'script').replace(/\.[^.]+$/, '').replace(/[^\w .-]+/g, '').slice(0, 60) || 'script';
  let added = 0;
  let failed = 0;
  let skipped = 0;
  for (let k = 0; k < images.length; k++) {
    const n = Number(String(images[k].src).replace('cp-picture:', ''));
    const pic = pics[n];
    const sceneIdx = where[k];
    if (!pic || sceneIdx < 0 || !scenes[sceneIdx]) continue;
    if (!WEB_IMAGES.test(pic.contentType || '') || added + failed >= MAX_PICTURES) { skipped++; continue; }
    try {
      const buf = Buffer.from(await pic.read());
      if (buf.length < 1500) { skipped++; continue; }             // bullets, tiny icons
      const e = (pic.contentType.split('/')[1] || 'png').replace('jpeg', 'jpg');
      const url = await deps.upload({ name: `${base} — picture ${k + 1}.${e}`, buffer: buf, mimeType: pic.contentType, subfolder: 'Scripts/Imported Pictures' });
      scenes[sceneIdx].images = [...(scenes[sceneIdx].images || []), { id: require('crypto').randomUUID(), url, name: `Picture ${k + 1}`, source: 'import' }];
      added++;
    } catch {
      failed++;
      if (failed >= 2 && !added) break;                             // Drive isn't connected — don't try every picture
    }
  }
  if (added) notes.push(`${added} picture${added === 1 ? '' : 's'} from the document became frames.`);
  if (!added && failed) notes.push('The document has pictures, but Google Drive isn’t connected, so they weren’t brought in. Connect it in Settings → Integrations.');
  if (skipped && added) notes.push(`${skipped} small or unusual picture${skipped === 1 ? ' was' : 's were'} left out.`);
  return scenes;
}

const PDF_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'scenes'],
  properties: {
    title: { type: 'string', description: 'The script’s title if the document shows one, else ""' },
    scenes: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['location', 'duration', 'what_we_see', 'what_we_hear', 'page'],
        properties: {
          location: { type: 'string' }, duration: { type: 'string' },
          page: { type: 'integer', description: 'The PDF page (1-based) this scene starts on' },
          what_we_see: { type: 'string', description: 'Visuals, action, camera, supers — the script’s own words' },
          what_we_hear: { type: 'string', description: 'Dialogue, voiceover, SFX, music — the script’s own words' },
        },
      },
    },
  },
};

/** PDF → scenes, read by Claude (the words copied as written, line breaks kept). */
async function readPdfWithClaude({ base64, fileName }, deps) {
  const client = deps.client || require('../anthropic').getAnthropic('scripts.import');
  const stream = client.beta.messages.stream({
    model: 'claude-opus-5-5',
    max_tokens: 32000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: PDF_SCHEMA } },
    system: `${core.IMPORT_SYSTEM}\nThis document is a PDF: copy each scene's words exactly as written (new lines between separate lines), don't rewrite or summarise.`,
    messages: [{ role: 'user', content: [
      { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: base64 } },
      { type: 'text', text: `Document: "${fileName || 'script.pdf'}". Split it into scenes.` },
    ] }],
  });
  const msg = await stream.finalMessage();
  if (msg.stop_reason === 'max_tokens') throw new Error('This PDF is too long to read in one go — split it into two files.');
  if (msg.stop_reason === 'refusal') throw new Error('Claude declined to read this document');
  const parsed = JSON.parse((msg.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(''));
  const { plainToHtml } = require('./writer');
  const kept = (parsed.scenes || []).filter((s) => s.location || s.what_we_see || s.what_we_hear);
  const scenes = core.ensureScenes(kept.map((s) => ({
    location: s.location, duration: s.duration, what_we_see: plainToHtml(s.what_we_see), what_we_hear: plainToHtml(s.what_we_hear),
  })));
  scenes.forEach((sc, i) => { const p = Number(kept[i]?.page); if (Number.isInteger(p) && p > 0) sc.page = p; });   // for the PDF's pictures
  if (!scenes.length) throw new Error('No scenes found in this PDF');
  return { scenes, title: String(parsed.title || '').trim() };
}

/**
 * input: { fileBase64, fileName, mimeType } | { url } | { text }
 * → { title, scenes, source_file, notes, format }
 */
async function analyze(input = {}, { deps: given, setStage = () => {} } = {}) {
  const deps = { ...defaultDeps(), ...(given || {}) };
  const notes = [];
  const { fileBase64, fileName, mimeType, url, text } = input;

  if (fileBase64) {
    if (fileBase64.length > 50 * 1024 * 1024 * 1.4) throw core.httpError(413, 'File too large. Maximum 50MB.');
    const buffer = Buffer.from(fileBase64, 'base64');
    const e = ext(fileName);
    // Keep the original on Drive while the script is read (never blocks, never fails the import)
    const keep = deps.upload({ name: fileName || `script.${e || 'bin'}`, buffer, mimeType: mimeType || 'application/octet-stream', subfolder: 'Scripts/Source files' })
      .then((thumb) => ({ name: fileName || 'Original file', url: driveViewLink(thumb), mime: mimeType || '' }))
      .catch(() => null);

    let scenes;
    let title = '';
    let format = e || 'file';
    setStage('Reading the file…');
    if (e === 'fountain' || e === 'spmd') {
      ({ scenes, title } = parseFountain(ScriptText.decodeTextFile(buffer)));
      format = 'fountain';
    } else if (e === 'fdx') {
      ({ scenes, title } = parseFdx(ScriptText.decodeTextFile(buffer)));
      format = 'fdx';
    } else if (e === 'doc') {
      throw core.httpError(400, 'Old Word files (.doc) can’t be read — save it as .docx or PDF and drop it again.');
    } else if (e === 'docx' || mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
      setStage('Splitting the document into scenes…');
      scenes = await readDocx({ buffer, fileName }, deps, notes);
      format = 'docx';
    } else if (e === 'pdf' || mimeType === 'application/pdf') {
      setStage('Reading the PDF…');
      try {
        ({ scenes, title } = await readPdfWithClaude({ base64: fileBase64, fileName }, deps));
      } catch (err) {
        console.warn('[scripts-create] Claude PDF read failed, trying the old import:', err.message);
        ({ scenes } = await deps.importScenes({ fileBase64, fileName, mimeType: 'application/pdf' }));
      }
      // the PDF's own pictures become frames, by page (2 Dec 2026)
      setStage('Bringing in the pictures…');
      scenes = await require('./pdfPictures').attach(scenes, buffer, { fileName, deps, notes });
      for (const sc of scenes) delete sc.page;
      format = 'pdf';
    } else {
      setStage('Splitting the file into scenes…');
      ({ scenes } = await deps.importScenes({ fileBase64, fileName, mimeType }));
    }
    if (!scenes?.length) throw core.httpError(400, 'No scenes found in this file');
    return { title, scenes, source_file: await keep, notes, format };
  }

  if (url) {
    setStage('Opening the link…');
    const { scenes } = await deps.importScenes({ url });
    const fileId = (String(url).match(/\/d\/([a-zA-Z0-9_-]+)/) || [])[1];
    const slides = String(url).includes('/presentation/d/');
    let title = '';
    if (fileId) title = await deps.docTitle(fileId).catch(() => '');
    const source_file = { name: title || (slides ? 'Google Slides' : 'Google Doc'), url: String(url).trim(), mime: slides ? 'application/vnd.google-apps.presentation' : 'application/vnd.google-apps.document' };
    return { title, scenes, source_file, notes, format: slides ? 'slides' : 'gdoc' };
  }

  if (typeof text === 'string' && text.trim()) {
    setStage('Splitting the script into scenes…');
    const { scenes } = await deps.importScenes({ text });
    return { title: '', scenes, source_file: null, notes, format: 'text' };
  }

  throw core.httpError(400, 'Drop a file, paste a link, or paste the script');
}

module.exports = { analyze, anchorImages, driveViewLink, readDocx, PDF_SCHEMA };
