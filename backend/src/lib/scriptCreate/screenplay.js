/**
 * Screenplay files → scenes, read locally — no AI (2 Dec 2026, the new script start box).
 * Fountain (.fountain, plain text) and Final Draft (.fdx, XML): a scene heading starts a scene and becomes its location,
 * action goes to "what we see", a character with their dialogue (and parentheticals) to "what we hear".
 * Scene text comes out as the app's scene HTML: escaped text, lines joined with <br>. Pure functions — tested.
 */

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const toHtml = (lines) => lines.map((l) => esc(l)).join('<br>');

function decodeXml(s) {
  return String(s || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/**
 * Events → scenes. Event types: heading, action, character, paren, dialogue, lyric.
 * Content before the first heading becomes its own scene only when there is some.
 */
function buildScenes(events) {
  const scenes = [];
  let cur = null;
  let speaker = null;      // the character whose lines are being collected
  let speech = [];         // their parentheticals + dialogue, joined into one "NAME: …" line
  const open = (location = '') => { cur = { location, see: [], hear: [] }; scenes.push(cur); };
  const endSpeech = () => {
    if (speaker && speech.length) { if (!cur) open(); cur.hear.push(`${speaker}: ${speech.join(' ')}`); }
    speaker = null; speech = [];
  };
  for (const e of events) {
    const text = String(e.text || '').replace(/\s+/g, ' ').trim();
    if (!text && e.type !== 'blank') continue;
    switch (e.type) {
      case 'heading': endSpeech(); open(text); break;
      case 'character': endSpeech(); speaker = text; break;
      case 'paren':
      case 'dialogue':
        if (speaker) speech.push(text);
        else { if (!cur) open(); cur.hear.push(text); }
        break;
      case 'lyric': endSpeech(); if (!cur) open(); cur.hear.push(`♪ ${text}`); break;
      case 'blank': endSpeech(); break;
      default: endSpeech(); if (!cur) open(); cur.see.push(text);   // action, shot, general, centered
    }
  }
  endSpeech();
  return scenes
    .filter((s) => s.location || s.see.length || s.hear.length)
    .map((s) => ({ location: s.location, what_we_see: toHtml(s.see), what_we_hear: toHtml(s.hear), duration: '' }));
}

// ── Fountain ────────────────────────────────────────────────────────────────
const HEADING = /^(?:INT|EXT|EST|INT\.?\/EXT|INT\/EXT|I\/E)[.\s]/i;
const TRANSITION = /^[A-Z0-9 .'’-]+ TO:$/;
// A character cue: all caps (letters may be any script), may end with an extension like (V.O.) or (CONT'D), or ^ for dual dialogue
const isCharacter = (line) => {
  const name = line.replace(/\s*\^$/, '').replace(/\s*\([^)]*\)\s*$/, '').trim();
  return name.length > 0 && name.length <= 40 && /\p{L}/u.test(name) && name === name.toUpperCase() && !/[.!?:]$/.test(name) && !HEADING.test(line);
};
const stripEmphasis = (s) => s.replace(/\*{1,3}([^*]+)\*{1,3}/g, '$1').replace(/(^|\s)_([^_]+)_(?=\s|$|[.,!?])/g, '$1$2').replace(/\\([*_])/g, '$1');

/** Fountain text → { title, scenes } */
function parseFountain(input) {
  let text = String(input || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  text = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\[\[[\s\S]*?\]\]/g, '');      // boneyard, notes
  let lines = text.split('\n');

  // Title page: "Key: value" lines at the very top, up to the first blank line
  let title = '';
  if (/^[A-Za-z][A-Za-z ]*:/.test(lines[0] || '') && !HEADING.test(lines[0])) {
    let i = 0;
    let key = '';
    for (; i < lines.length && lines[i].trim(); i++) {
      const m = lines[i].match(/^([A-Za-z][A-Za-z ]*):\s*(.*)$/);
      if (m) { key = m[1].toLowerCase(); if (key === 'title' && m[2].trim()) title = stripEmphasis(m[2].trim()); }
      else if (key === 'title' && !title) title = stripEmphasis(lines[i].trim());
    }
    lines = lines.slice(i);
  }

  const events = [];
  let inDialogue = false;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.trim();
    const prevBlank = i === 0 || !lines[i - 1].trim();
    const nextLine = (lines[i + 1] || '').trim();
    if (!line) { inDialogue = false; events.push({ type: 'blank' }); continue; }
    if (/^={3,}$/.test(line) || /^#/.test(line) || /^=(?!=)/.test(line)) continue;   // page break, section, synopsis
    if (inDialogue) {
      events.push({ type: /^\(.*\)$/.test(line) ? 'paren' : 'dialogue', text: stripEmphasis(line) });
      continue;
    }
    if (line.startsWith('!')) { events.push({ type: 'action', text: stripEmphasis(line.slice(1)) }); continue; }
    if (/^\.[^.]/.test(line) && prevBlank) { events.push({ type: 'heading', text: line.slice(1).replace(/\s*#[^#]*#\s*$/, '').trim() }); continue; }
    if (HEADING.test(line) && prevBlank) { events.push({ type: 'heading', text: line.replace(/\s*#[^#]*#\s*$/, '').trim() }); continue; }
    if (/^>.*<$/.test(line)) { events.push({ type: 'action', text: stripEmphasis(line.slice(1, -1).trim()) }); continue; }
    if (line.startsWith('>') || (TRANSITION.test(line) && prevBlank && !nextLine)) continue;          // transitions are edit notes
    if (line.startsWith('~')) { events.push({ type: 'lyric', text: line.slice(1).trim() }); continue; }
    if (line.startsWith('@') && nextLine) { events.push({ type: 'character', text: line.slice(1).replace(/\s*\^$/, '').trim() }); inDialogue = true; continue; }
    if (prevBlank && nextLine && isCharacter(line)) { events.push({ type: 'character', text: line.replace(/\s*\^$/, '').trim() }); inDialogue = true; continue; }
    events.push({ type: 'action', text: stripEmphasis(line) });
  }
  return { title, scenes: buildScenes(events) };
}

// ── Final Draft (.fdx) ──────────────────────────────────────────────────────
const FDX_TYPES = {
  'scene heading': 'heading', action: 'action', character: 'character', parenthetical: 'paren', dialogue: 'dialogue',
  shot: 'action', general: 'action', lyrics: 'lyric',
};

const paragraphText = (inner) => decodeXml(
  [...String(inner).replace(/<Text\b[^>]*\/>/g, '').matchAll(/<Text\b[^>]*>([\s\S]*?)<\/Text>/g)].map((m) => m[1]).join(''),
);

/** Final Draft XML → { title, scenes } */
function parseFdx(xml) {
  const src = String(xml || '');
  if (!/<FinalDraft\b/i.test(src)) throw Object.assign(new Error('This isn’t a Final Draft file (.fdx)'), { status: 400, expose: true });
  let title = '';
  const tp = src.match(/<TitlePage\b[\s\S]*?<\/TitlePage>/i);
  if (tp) {
    for (const m of tp[0].matchAll(/<Paragraph\b[^>]*>([\s\S]*?)<\/Paragraph>/g)) {
      const t = paragraphText(m[1]).replace(/\s+/g, ' ').trim();
      if (t) { title = t; break; }
    }
  }
  const body = src.replace(/<TitlePage\b[\s\S]*?<\/TitlePage>/gi, '');
  const events = [];
  for (const m of body.matchAll(/<Paragraph\b([^>]*)>([\s\S]*?)<\/Paragraph>/g)) {
    const typeAttr = (m[1].match(/\bType\s*=\s*"([^"]*)"/i) || [])[1] || 'Action';
    const type = FDX_TYPES[typeAttr.toLowerCase()];
    if (!type) continue;                                      // transitions, cast lists, act breaks
    const text = paragraphText(m[2]);
    if (type === 'action' || type === 'heading') events.push({ type: 'blank' });
    events.push({ type, text: type === 'character' ? text.replace(/\s*\^$/, '') : text });
  }
  return { title, scenes: buildScenes(events) };
}

module.exports = { parseFountain, parseFdx, buildScenes, isCharacter };
