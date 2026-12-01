/**
 * Script import from pasted text (24 Nov 2026 — Tomer: "make CP able to read a Claude artifact").
 * A claude.ai artifact link can't be read from outside claude.ai (the page is an empty shell; the content loads
 * through claude.ai's own signed-in API), so the import box takes the artifact's text pasted in instead.
 */

/** claude.ai / claude.site / claudeusercontent.com links — artifacts, chats, shares */
const CLAUDE_LINK = /^https?:\/\/(?:[a-z0-9-]+\.)*(?:claude\.ai|claude\.site|claudeusercontent\.com)(?:[/?#:]|$)/i;
const isClaudeLink = (url) => CLAUDE_LINK.test(String(url || '').trim());

const CLAUDE_LINK_HELP = 'CP can’t open Claude artifact links — Claude only shows them inside claude.ai. Open the artifact, click into it, press Ctrl/⌘ A then Ctrl/⌘ C, and paste the text here instead. (A Claude doc can also be exported to Google Docs — that link works here.)';

const MAX_TEXT = 200000;

/**
 * Pasted text → lines for linesToScenes. A row copied from a table arrives tab-separated: its cells become
 * table cells (row / col), so a Scene | Visual | Audio script keeps its columns.
 */
function textToLines(text) {
  const out = [];
  let row = 0;
  for (const raw of String(text || '').slice(0, MAX_TEXT).replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.replace(/^﻿/, '');
    if (line.includes('\t')) {
      const cells = line.split('\t').map(c => c.trim());
      if (cells.filter(Boolean).length >= 2) {
        row++;
        cells.forEach((c, i) => { if (c) out.push({ text: c, table: 1, row, col: i + 1 }); });
        continue;
      }
    }
    const t = line.trim();
    if (t) out.push({ text: t });
  }
  return out;
}

/** A .txt upload (1 Dec 2026 — Tomer: "add txt" to the import box). */
const isTextFile = (fileName, mimeType) => mimeType === 'text/plain' || /\.txt$/i.test(String(fileName || ''));

function decodeAs(buf, enc) {
  try { return new TextDecoder(enc).decode(buf); } catch { return buf.toString('latin1'); }
}

/**
 * The bytes of a .txt file → its text. UTF-8 (with or without a BOM) and UTF-16 (Notepad's "Unicode") by their
 * marks; a file that isn't valid UTF-8 is an old Windows file — Hebrew (1255) when it's mostly Hebrew words,
 * otherwise Western (1252).
 */
function decodeTextFile(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf || []);
  if (b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF) return b.subarray(3).toString('utf8');
  if (b[0] === 0xFF && b[1] === 0xFE) return decodeAs(b.subarray(2), 'utf-16le');
  if (b[0] === 0xFE && b[1] === 0xFF) return decodeAs(b.subarray(2), 'utf-16be');
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { /* not UTF-8 */ }
  // Hebrew words are runs of letters in 0xE0–0xFA; a Western accent (é = 0xE9) sits alone between plain letters
  const heb = (x) => x >= 0xE0 && x <= 0xFA;
  let hebrew = 0; let other = 0;
  for (let i = 0; i < b.length; i++) {
    if (b[i] < 0x80) continue;
    if (heb(b[i]) && (heb(b[i - 1]) || heb(b[i + 1]))) hebrew++; else other++;
  }
  return decodeAs(b, hebrew > other ? 'windows-1255' : 'windows-1252');
}

module.exports = { isClaudeLink, CLAUDE_LINK_HELP, textToLines, MAX_TEXT, isTextFile, decodeTextFile };
