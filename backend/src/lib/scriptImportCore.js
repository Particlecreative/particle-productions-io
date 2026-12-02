/**
 * Script import core — moved out of routes/scripts.js (2 Dec 2026) so the new "start a script" box
 * (routes/scriptsCreate.js) reads files, links and pasted text the same way as POST /api/scripts/import.
 * Google Drive, the Claude / Gemini callers, the numbered-lines import, and the import itself (importScenes).
 * POST /api/scripts/import answers exactly as before: it now calls importScenes(req.body).
 */
const crypto  = require('crypto');
const { google } = require('googleapis');
const mammoth = require('mammoth');
const db      = require('../db');
const { joinLines } = require('./scriptReflow');
const ScriptText = require('./scriptText');

const DRIVE_FOLDER_ID = process.env.DRIVE_FOLDER_ID;

/** An error the user can fix: the route answers with its status (400 / 413) and message instead of a 500. */
const httpError = (status, message, code) => Object.assign(new Error(message), { status, code, expose: true });

let _anthropic = null;
function getAnthropicClient() {
  if (!_anthropic) {
    const Anthropic = require('@anthropic-ai/sdk');
    // nginx cuts the upstream at 120s — keep the SDK below that so the user
    // gets a real error message instead of a blank 504.
    _anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 105000, maxRetries: 1 });
  }
  return _anthropic;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

async function getGoogleDrive() {
  const { rows } = await db.query("SELECT google_tokens FROM settings WHERE brand_id = 'particle'");
  if (!rows[0]?.google_tokens) throw new Error('Google Drive not connected. Go to Settings to connect.');
  const tokens = typeof rows[0].google_tokens === 'string'
    ? JSON.parse(rows[0].google_tokens)
    : rows[0].google_tokens;
  const oauth2 = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URI || 'https://particlepdio.particleface.com/api/auth/google/callback'
  );
  oauth2.setCredentials(tokens);
  if (tokens.expiry_date && tokens.expiry_date < Date.now()) {
    const { credentials } = await oauth2.refreshAccessToken();
    oauth2.setCredentials(credentials);
    await db.query("UPDATE settings SET google_tokens = $1 WHERE brand_id = 'particle'", [JSON.stringify(credentials)]);
  }
  return { drive: google.drive({ version: 'v3', auth: oauth2 }), oauth2 };
}

async function driveUploadBuffer({ drive, fileName, buffer, mimeType, subfolder }) {
  let parentId = DRIVE_FOLDER_ID;
  if (subfolder) {
    for (const part of subfolder.split('/')) {
      const existing = await drive.files.list({
        q: `'${parentId}' in parents AND name = '${part.replace(/'/g, "\\'")}' AND mimeType = 'application/vnd.google-apps.folder' AND trashed = false`,
        fields: 'files(id)', supportsAllDrives: true, includeItemsFromAllDrives: true,
      });
      if (existing.data.files.length > 0) {
        parentId = existing.data.files[0].id;
      } else {
        const folder = await drive.files.create({
          resource: { name: part, mimeType: 'application/vnd.google-apps.folder', parents: [parentId] },
          fields: 'id', supportsAllDrives: true,
        });
        parentId = folder.data.id;
      }
    }
  }
  const { Readable } = require('stream');
  const stream = new Readable();
  stream.push(buffer);
  stream.push(null);
  const file = await drive.files.create({
    resource: { name: fileName, parents: [parentId] },
    media: { mimeType, body: stream },
    fields: 'id, webViewLink',
    supportsAllDrives: true,
  });
  await drive.permissions.create({
    fileId: file.data.id,
    resource: { role: 'reader', type: 'anyone' },
    supportsAllDrives: true,
  });
  // Return a direct-access thumbnail URL that works without authentication
  // webViewLink requires login; thumbnail URL serves public files directly
  return `https://drive.google.com/thumbnail?id=${file.data.id}&sz=w2000`;
}

async function callClaude(prompt, systemPrompt, images = []) {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY not configured in .env');
  const content = [];
  for (const { base64, mimeType } of images) {
    content.push({ type: 'image', source: { type: 'base64', media_type: mimeType, data: base64 } });
  }
  content.push({ type: 'text', text: prompt });
  const resp = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': process.env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: 'claude-sonnet-4-6',
      max_tokens: 8192,
      system: systemPrompt,
      messages: [{ role: 'user', content }],
    }),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error(`Claude API error: ${err.error?.message || resp.statusText}`);
  }
  const data = await resp.json();
  // A cut-off answer is half a JSON object — say so instead of failing on JSON.parse
  if (data.stop_reason === 'max_tokens') throw new Error('The script is too long for the AI to write out in one go. Try a shorter request or split the script.');
  return data.content[0].text;
}

// Gemini 2.5 Flash — text/file import
async function callGemini(prompt, fileBase64, mimeType) {
  if (!process.env.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY not configured in .env');
  const parts = [{ text: prompt }];
  if (fileBase64) parts.push({ inline_data: { mime_type: mimeType, data: fileBase64 } });
  const resp = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${process.env.GEMINI_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts }] }),
    }
  );
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Gemini API error: ${resp.statusText} — ${errText.slice(0, 200)}`);
  }
  const data = await resp.json();
  return data.candidates[0].content.parts[0].text;
}
const SCENE_SYSTEM_PROMPT = `You are a professional script writer and storyboard creator.
Return ONLY valid JSON with NO markdown, NO code blocks, NO explanation:
{
  "scenes": [
    {
      "id": "<uuid-v4>",
      "order": 0,
      "location": "INT. STUDIO - DAY",
      "what_we_see": "Visual direction here",
      "what_we_hear": "Dialogue or voiceover here",
      "duration": "5s",
      "collapsed": false,
      "images": []
    }
  ]
}
Generate unique UUIDs for each scene id. Each scene must have all listed fields.`;

function ensureScenes(scenes) {
  return (scenes || []).map((s, i) => ({
    id: s.id || crypto.randomUUID(),
    order: i,
    location: s.location || '',
    what_we_see: s.what_we_see || s.whatWeSee || '',
    what_we_hear: s.what_we_hear || s.whatWeHear || '',
    duration: s.duration || '',
    collapsed: false,
    images: s.images || [],
  }));
}

function parseSceneJson(text) {
  const cleaned = text.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();
  const parsed = JSON.parse(cleaned);
  if (!Array.isArray(parsed.scenes)) throw new Error('Invalid scene format from AI');
  return ensureScenes(parsed.scenes);
}

// ── Import by line numbers ────────────────────────────────────────────────────
// Claude used to retype the whole script as JSON — a long script ran past the output limit and came
// back cut off ("Unterminated string in JSON"). Now the document goes in as numbered lines and Claude
// only answers which lines are "see" and which are "hear" in each scene: a small answer, fast, and the
// script's words stay exactly as written.
const MAX_IMPORT_LINES = 3000;
const NAMED_ENTITIES = {
  nbsp: ' ', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
  hellip: '…', bull: '•', middot: '·', copy: '©', reg: '®', trade: '™',
};

function decodeEntities(s) {
  return s
    .replace(/&([a-z]+);/g, (m, name) => NAMED_ENTITIES[name] ?? m)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/** HTML (mammoth's DOCX output, Google's HTML export) → lines, each table cell tagged with its row and column. */
function htmlToLines(html) {
  return htmlToLinesWithImages(html).lines;
}

/**
 * htmlToLines, plus the pictures: images = [{ src, at, table?, row? }] — `at` is the index of the next line after the
 * picture (lines.length when it comes last), table / row when it sits in a table row (a two-column script's picture
 * cell). The lines are exactly htmlToLines'.
 */
function htmlToLinesWithImages(html) {
  const lines = [];
  const images = [];
  const tables = [];
  let tableCount = 0;
  let buf = '';
  const flush = () => {
    const text = decodeEntities(buf).replace(/\s+/g, ' ').trim();
    buf = '';
    if (!text) return;
    const t = tables[tables.length - 1];
    lines.push(t ? { text, table: t.n, row: t.row, col: t.col } : { text });
  };
  const clean = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(style|script|head)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<[!?][^>]*>/g, '');
  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)[^>]*>|([^<]+)/g;
  let m;
  while ((m = re.exec(clean))) {
    if (m[3] !== undefined) { buf += m[3]; continue; }
    const closing = m[1] === '/';
    const tag = m[2].toLowerCase();
    const t = tables[tables.length - 1];
    if (tag === 'img' && !closing) {
      const src = (m[0].match(/\ssrc\s*=\s*"([^"]*)"/i) || m[0].match(/\ssrc\s*=\s*'([^']*)'/i) || [])[1];
      // a picture inside a paragraph belongs with that paragraph's text, which is flushed as the next line
      if (src) images.push(t ? { src, at: lines.length, table: t.n, row: t.row } : { src, at: lines.length });
      continue;
    }
    if (tag === 'table') {
      flush();
      if (closing) tables.pop(); else tables.push({ n: ++tableCount, row: 0, col: 0 });
    } else if (tag === 'tr') {
      flush();
      if (!closing && t) { t.row++; t.col = 0; }
    } else if (tag === 'td' || tag === 'th') {
      flush();
      if (!closing && t) t.col++;
    } else if (/^(p|h[1-6]|li|br|div)$/.test(tag)) {
      flush();
    }
  }
  flush();
  return { lines, images };
}

const IMPORT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['scenes'],
  properties: {
    scenes: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['location', 'duration', 'see', 'hear'],
        properties: {
          location: { type: 'string', description: 'Scene heading or setting, e.g. "INT. BATHROOM - DAY". Empty if none.' },
          duration: { type: 'string', description: 'Timing if the script gives one, e.g. "5s". Empty if none.' },
          see: { type: 'array', items: { type: 'integer' }, description: 'Line numbers for what we see' },
          hear: { type: 'array', items: { type: 'integer' }, description: 'Line numbers for what we hear' },
        },
      },
    },
  },
};

const IMPORT_SYSTEM = `You split a commercial script or storyboard into scenes for a storyboard tool.
The document comes as numbered lines. A line from a table shows its table, row and column; in a two-column script the header row tells you which column is picture and which is sound.
For each scene, list the line numbers that belong in "see" (visuals, action, camera, supers, on-screen text) and in "hear" (dialogue, voiceover, SFX, music).
- Keep the script's order. Every line of the script itself goes into exactly one scene, in "see" or "hear".
- Leave out lines that aren't part of the script: title, client, version, dates, column headers, page numbers, notes to the team.
- A scene heading becomes that scene's "location" text; don't also list its line in "see".
- When the script has no clear scene breaks, make one scene per table row or per shot.`;

/** Lines → scenes. Claude answers with line numbers; the text is taken from the document itself. */
async function linesToScenes(lines, docName) {
  return (await linesToScenesDetailed(lines, docName)).scenes;
}

/**
 * linesToScenes, plus where each line went: lineScene[i] = the index of the scene line i (0-based) landed in, or -1
 * (left out). The start box uses it to put a DOCX's pictures in the scene they sat next to. `client` is for tests.
 */
async function linesToScenesDetailed(lines, docName, { client } = {}) {
  const shown = lines.slice(0, MAX_IMPORT_LINES);
  if (!shown.length) throw new Error('This document has no text to import');
  const numbered = shown
    .map((l, i) => `${i + 1}${l.table ? ` [table ${l.table} · row ${l.row} · col ${l.col}]` : ''}: ${l.text}`)
    .join('\n');
  const stream = (client || getAnthropicClient()).beta.messages.stream({
    model: 'claude-opus-5-5',
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: IMPORT_SCHEMA } },
    system: IMPORT_SYSTEM,
    messages: [{ role: 'user', content: `Document: "${docName}"\n\n${numbered}` }],
  });
  const msg = await stream.finalMessage();
  if (msg.stop_reason === 'refusal') throw new Error('Claude declined to read this document');
  if (msg.stop_reason === 'max_tokens') throw new Error('This script is too long to import in one go. Split it into two files.');
  const text = (msg.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  let parsed;
  try { parsed = JSON.parse(text); } catch { throw new Error('Claude returned an unreadable answer. Try again.'); }

  const used = new Set();
  const lineScene = new Array(shown.length).fill(-1);
  const valid = nums => [...new Set(nums || [])]
    .filter(n => Number.isInteger(n) && n >= 1 && n <= shown.length)
    .sort((a, b) => a - b);
  // lines wrapped by the page width are joined back into sentences; speakers, labels and lists keep their breaks
  const join = nums => joinLines(nums.map(n => shown[n - 1].text));
  const scenes = [];
  for (const s of parsed.scenes || []) {
    const see = valid(s.see);
    const hear = valid(s.hear);
    const scene = { location: s.location || '', duration: s.duration || '', what_we_see: join(see), what_we_hear: join(hear) };
    if (!(scene.location || scene.what_we_see || scene.what_we_hear)) continue;
    for (const n of [...see, ...hear]) { used.add(n); if (lineScene[n - 1] === -1) lineScene[n - 1] = scenes.length; }
    scenes.push(scene);
  }
  if (!scenes.length) throw new Error('No scenes found in this document');
  console.log(`[scripts/import] "${docName}": ${shown.length} lines → ${scenes.length} scenes, ${shown.length - used.size} lines left out${lines.length > shown.length ? `, ${lines.length - shown.length} past the limit` : ''}`);
  return { scenes: ensureScenes(scenes), lineScene };
}
/**
 * POST /api/scripts/import, as a function: { url | fileBase64 + fileName + mimeType | text } → { scenes, images_found? }.
 * Throws httpError(400 / 413) for what the user can fix; anything else is a 500 in the route.
 */
async function importScenes(body = {}) {
    const { url, fileBase64, fileName, mimeType, text } = body;
    // Guard: 50MB max (base64 is ~4/3 overhead, so check string length)
    if (fileBase64 && fileBase64.length > 50 * 1024 * 1024 * 1.4) {
      throw httpError(413, 'File too large. Maximum 50MB.');
    }
    let scenes = [];

    if (typeof text === 'string' && text.trim() && !url && !fileBase64) {
      // Pasted script text — e.g. copied out of a Claude artifact (24 Nov 2026)
      if (text.length > ScriptText.MAX_TEXT) throw httpError(413, 'That’s too much text to import at once — paste the script in two parts.');
      const lines = ScriptText.textToLines(text);
      if (lines.length < 2) throw httpError(400, 'Paste the whole script — there’s too little text to split into scenes.');
      scenes = await linesToScenes(lines, 'Pasted script');
      return { scenes };
    }

    if (url) {
      if (ScriptText.isClaudeLink(url)) throw httpError(400, ScriptText.CLAUDE_LINK_HELP, 'claude_link');
      // Google Slides or Docs URL
      const isSlidesUrl = url.includes('/presentation/d/');
      const isDocsUrl   = url.includes('/document/d/');
      if (!isSlidesUrl && !isDocsUrl) {
        throw httpError(400, 'Paste a Google Slides or Google Docs link — or paste the script text itself');
      }

      // Extract file ID
      const match = url.match(/\/d\/([a-zA-Z0-9_-]+)/);
      if (!match) throw httpError(400, 'Could not extract file ID from URL');
      const fileId = match[1];

      if (isSlidesUrl) {
        const { drive, oauth2 } = await getGoogleDrive();
        const slides = google.slides({ version: 'v1', auth: oauth2 });
        const pres = await slides.presentations.get({ presentationId: fileId });
        const slideList = pres.data.slides || [];

        // Process slides — fetch thumbnails in parallel
        scenes = await Promise.all(slideList.map(async (slide, idx) => {
          let whatWeSee = '';
          let whatWeHear = '';
          // Extract text from shapes
          for (const element of slide.pageElements || []) {
            const text = element.shape?.text?.textElements?.map(te => te.textRun?.content || '').join('').trim();
            if (!text) continue;
            if (element.objectId?.includes('note')) { whatWeHear += text + ' '; }
            else { whatWeSee += text + ' '; }
          }
          // Get speaker notes
          const notesPage = slide.slideProperties?.notesPage;
          if (notesPage) {
            for (const el of notesPage.pageElements || []) {
              const noteText = el.shape?.text?.textElements?.map(te => te.textRun?.content || '').join('').trim();
              if (noteText) whatWeHear = noteText;
            }
          }

          // Fetch slide thumbnail (actual visual from the slide)
          const images = [];
          try {
            const thumbRes = await slides.presentations.pages.getThumbnail({
              presentationId: fileId,
              pageObjectId: slide.objectId,
              'thumbnailProperties.thumbnailSize': 'MEDIUM',
            });
            const thumbUrl = thumbRes.data.contentUrl;
            if (thumbUrl) {
              // Upload thumbnail to Drive for persistence
              const accessToken = (await oauth2.getAccessToken()).token;
              const imgRes = await fetch(thumbUrl, { headers: { Authorization: `Bearer ${accessToken}` } });
              if (imgRes.ok) {
                const imgBuffer = Buffer.from(await imgRes.arrayBuffer());
                try {
                  const { drive } = await getGoogleDrive();
                  const driveUrl = await driveUploadBuffer({
                    drive,
                    fileName: `slide-${idx + 1}-thumbnail-${Date.now()}.png`,
                    buffer: imgBuffer,
                    mimeType: 'image/png',
                    subfolder: 'Scripts/Imported Slides',
                  });
                  images.push({ id: crypto.randomUUID(), url: driveUrl, name: `Slide ${idx + 1}`, source: 'import' });
                } catch {
                  // Fall back to base64 data URL if Drive fails
                  images.push({ id: crypto.randomUUID(), url: `data:image/png;base64,${imgBuffer.toString('base64')}`, name: `Slide ${idx + 1}`, source: 'import' });
                }
              }
            }
          } catch (thumbErr) {
            console.warn(`Could not fetch thumbnail for slide ${idx + 1}:`, thumbErr.message);
          }

          return {
            id: crypto.randomUUID(),
            order: idx,
            location: '',
            what_we_see: whatWeSee.trim(),
            what_we_hear: whatWeHear.trim(),
            duration: '',
            collapsed: false,
            images,
          };
        }));
      } else {
        // Google Docs — try public no-auth export first (works for "Anyone with link"),
        // then fall back to OAuth chain (Docs API → HTML → PDF)
        let docLines = [];

        // ── Attempt 0: public plain-text export (no OAuth needed) ──
        try {
          const pubRes = await fetch(
            `https://docs.google.com/document/d/${fileId}/export?format=txt`,
            { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(10000) }
          );
          if (pubRes.ok && pubRes.headers.get('content-type')?.includes('text/plain')) {
            const txt = await pubRes.text();
            if (txt.trim().length > 50) {
              docLines = txt.split(/\r?\n/).map(l => l.replace(/^﻿/, '').trim()).filter(Boolean).map(text => ({ text }));
            }
          }
        } catch (_) { /* not publicly accessible, continue to OAuth */ }

        if (!docLines.length) {
        // ── OAuth chain ─────────────────────────────────────────────
        const { oauth2 } = await getGoogleDrive();
        const accessToken = (await oauth2.getAccessToken()).token;

        // ── Primary: Google Docs API ──────────────────────────────
        try {
          const docs = google.docs({ version: 'v1', auth: oauth2 });
          const doc = await docs.documents.get({ documentId: fileId });
          const blocks = doc.data.body?.content || [];
          const paraText = para => (para.paragraph?.elements || []).map(el => el.textRun?.content || '').join('');
          let tableCount = 0;
          for (const block of blocks) {
            if (block.paragraph) {
              for (const text of paraText(block).split(/[\n\u000b]/).map(s => s.trim()).filter(Boolean)) docLines.push({ text });
            } else if (block.table) {
              tableCount++;
              (block.table.tableRows || []).forEach((row, r) => {
                (row.tableCells || []).forEach((cell, c) => {
                  for (const para of cell.content || []) {
                    for (const text of paraText(para).split(/[\n\u000b]/).map(s => s.trim()).filter(Boolean)) {
                      docLines.push({ text, table: tableCount, row: r + 1, col: c + 1 });
                    }
                  }
                });
              });
            }
          }
        } catch (docsErr) {
          // Surface 403/404 immediately — no point trying fallbacks
          const docsStatus = docsErr?.response?.status || docsErr?.code;
          if (docsStatus === 403 || docsStatus === 404 || String(docsErr.message).includes('403') || String(docsErr.message).includes('404')) {
            throw new Error('This Google Doc is not accessible. Make sure it is shared with the Google account connected in Settings → Integrations (use "Share" → "Anyone with link" or share directly with that account).');
          }
          console.warn('Google Docs API failed, falling back to HTML export:', docsErr.message);

          // ── Fallback 1: HTML export (preserves table structure) ──
          const htmlRes = await fetch(
            `https://www.googleapis.com/drive/v3/files/${fileId}/export?mimeType=text/html`,
            { headers: { Authorization: `Bearer ${accessToken}` } }
          );
          if (htmlRes.ok) {
            docLines = htmlToLines(await htmlRes.text());
          } else {
            // ── Fallback 2: PDF export → Gemini ──────────────────
            console.warn('HTML export failed, falling back to PDF export');
            const pdfRes = await fetch(
              `https://www.googleapis.com/drive/v3/files/${fileId}/export?mimeType=application/pdf`,
              { headers: { Authorization: `Bearer ${accessToken}` } }
            );
            if (!pdfRes.ok) throw new Error('Could not access this Google Doc. Make sure it is shared with the Google account connected in Settings → Integrations.');
            const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
            const pdfBase64 = pdfBuf.toString('base64');
            const pdfPrompt = `Extract this script/storyboard PDF into a JSON scenes array. For each scene: location, what_we_see, what_we_hear, duration, images_in_source (empty array if none). Return ONLY: {"scenes":[{"id":"<uuid>","order":0,"location":"","what_we_see":"","what_we_hear":"","duration":"","collapsed":false,"images_in_source":[],"images":[]}]}`;
            const pdfText = process.env.GEMINI_API_KEY
              ? await callGemini(pdfPrompt, pdfBase64, 'application/pdf')
              : await callClaude(pdfPrompt, SCENE_SYSTEM_PROMPT);
            scenes = parseSceneJson(pdfText);
            // Skip the Claude call below — already have scenes
            docLines = null;
          }
        }
        } // end if (!docLines.length) OAuth chain

        if (docLines !== null) {
          // Public text export, Docs API or HTML export — all arrive as lines
          scenes = await linesToScenes(docLines, 'Google Doc');
        }
      }
    } else if (fileBase64 && ScriptText.isTextFile(fileName, mimeType)) {
      // A .txt file — read like pasted text (1 Dec 2026)
      const txt = ScriptText.decodeTextFile(Buffer.from(fileBase64, 'base64'));
      if (txt.length > ScriptText.MAX_TEXT) throw httpError(413, 'That text file is too long to import at once — split it into two files.');
      const lines = ScriptText.textToLines(txt);
      if (lines.length < 2) throw httpError(400, 'That text file has too little text to split into scenes.');
      scenes = await linesToScenes(lines, fileName || 'Text file');
      return { scenes, images_found: [] };
    } else if (fileBase64) {
      // File upload — Gemini primary (natively handles PDF/DOCX/PPTX/images), Claude fallback
      const importPrompt = `Analyze this script, storyboard, or presentation document and extract it into a structured JSON scenes array.

For each scene/slide/section:
- "location": scene heading or setting (e.g. "INT. STUDIO - DAY"), empty string if none
- "what_we_see": visual directions, camera moves, action description, visual text on screen
- "what_we_hear": dialogue, voiceover, script text, speaker notes, audio directions
- "duration": timing if mentioned (e.g. "5s", "10s"), empty string if none
- "images_in_source": array of strings describing any images/visuals physically embedded in this scene/slide (e.g. "Product shot of sneakers on white background", "Photo of athlete running on track"). Empty array if no images found.

Return ONLY this JSON object with NO markdown:
{
  "scenes": [
    {
      "id": "<uuid-v4>",
      "order": 0,
      "location": "...",
      "what_we_see": "...",
      "what_we_hear": "...",
      "duration": "",
      "collapsed": false,
      "images_in_source": ["description of image 1", "..."],
      "images": []
    }
  ]
}`;

      let text;
      const isDocx = mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        || mimeType === 'application/msword'
        || fileName?.toLowerCase().endsWith('.docx')
        || fileName?.toLowerCase().endsWith('.doc');
      if (isDocx) {
        // Gemini doesn't support DOCX — mammoth turns it into HTML (keeps the script's table), Claude splits the lines
        const buf = Buffer.from(fileBase64, 'base64');
        const { value: html } = await mammoth.convertToHtml({ buffer: buf });
        scenes = await linesToScenes(htmlToLines(html), fileName || 'script');
        return { scenes, images_found: [] };
      } else if (process.env.GEMINI_API_KEY) {
        text = await callGemini(importPrompt, fileBase64, mimeType || 'application/pdf');
      } else {
        const isImage = mimeType?.startsWith('image/');
        if (isImage) {
          text = await callClaude(importPrompt, SCENE_SYSTEM_PROMPT, [{ base64: fileBase64, mimeType }]);
        } else {
          text = await callClaude(`Document: "${fileName || 'script'}"\n\n${importPrompt}`, SCENE_SYSTEM_PROMPT);
        }
      }

      // Parse — handle images_in_source field
      const cleaned = text.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();
      const parsed = JSON.parse(cleaned);
      if (!Array.isArray(parsed.scenes)) throw new Error('Invalid scene format from AI');

      // Separate images_in_source from the scene (it's metadata, not stored in images array)
      const imagesFound = [];
      scenes = parsed.scenes.map((s, i) => {
        const imgsInSource = s.images_in_source || [];
        if (imgsInSource.length > 0) {
          imagesFound.push({ scene_order: i + 1, descriptions: imgsInSource });
        }
        const { images_in_source: _, ...cleanScene } = s;
        return ensureScenes([cleanScene])[0];
      });

      // Return images_found so the frontend can ask what to do with them
      return { scenes, images_found: imagesFound };
    } else {
      throw httpError(400, 'Provide either url or fileBase64');
    }

    return { scenes };
}

module.exports = {
  httpError,
  getAnthropicClient,
  getGoogleDrive,
  driveUploadBuffer,
  callClaude,
  callGemini,
  SCENE_SYSTEM_PROMPT,
  ensureScenes,
  parseSceneJson,
  decodeEntities,
  htmlToLines,
  htmlToLinesWithImages,
  IMPORT_SCHEMA,
  IMPORT_SYSTEM,
  MAX_IMPORT_LINES,
  linesToScenes,
  linesToScenesDetailed,
  importScenes,
};
