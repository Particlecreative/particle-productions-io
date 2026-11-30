// Scene text, cleaned up for reading (Tomer, 30 Nov 2026: "small text, cut off, with <br>, messy").
// Imported scripts keep the PDF's line breaks: every ~60 characters a <br> lands mid-sentence ("a deep red<br>silk
// gown"), the cell starts with "WE SEE:" although the column already says so, and pasted blocks carry empty <p>s.
// reflowHtml() joins the lines that were only wrapped by the page width and keeps the breaks that mean something:
// blank lines (paragraphs), a new speaker or label ("MAN 1:", "SUPER:"), bullets, stage directions, a line ending in
// ":", and short lines (a list typed by hand). Inline formatting (bold, muted speaker names) is left as it was.
// Pure string functions: no DOM, so the same rules run in the share page, the editor and a node test.

const LABEL_START = /^(?:[A-Z][A-Z0-9 .'’&/#-]{0,28}:|[-–—•*·▪]\s|\d{1,2}[.)]\s|[([])/;
const FIELD_PREFIX = /^(?:WE\s+SEE|WE\s+HEAR|VISUALS?|PICTURE|AUDIO|SOUND|VIDEO|SEE|HEAR)\s*[:\-–—]\s*/i;
const CUE_WORDS = 'SUPERS?|CAMERA|TEXT|ON[- ]SCREEN(?: TEXT)?|OST|GFX|VO|V\\.O\\.|SFX|MUSIC|CUT TO|TITLE|LEGAL|CTA|DISCLAIMER|TRANSITION';

const strip = (s) => s.replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').replace(/&[a-z#0-9]+;/gi, 'x');
const textOf = (line) => strip(line).trim();

/** One cell's HTML → lines and paragraphs, as text with "\n" (line) and "\n\n" (paragraph). Tags stay inline. */
function toLines(html) {
  return String(html || '')
    .replace(/&lt;br\s*\/?&gt;/gi, '\n')                       // "<br>" that arrived escaped, as visible text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li)>/gi, '\n\n')
    .replace(/<(?:p|div|li|ul|ol)(?:\s[^>]*)?>|<\/(?:ul|ol)>/gi, '\n\n')
    .replace(/&nbsp;| /gi, ' ')
    .replace(/\r\n?/g, '\n');
}

/** Should line b continue line a on the same line? (a and b are HTML fragments) */
function joins(a, b, longest) {
  const at = textOf(a);
  const bt = textOf(b);
  if (!at || !bt) return true;                                   // a fragment that is only a tag
  if (LABEL_START.test(bt)) return false;                        // a new speaker, label, bullet or direction
  if (/:$/.test(at)) return false;                               // "Shot list:" — what follows is its own line
  if (/^[a-z]/.test(bt)) return true;                            // the sentence goes on ("dark / hair, stubble")
  if (at.length >= 28 && !/[.!?…"”)\]]$/.test(at)) return true;  // a long line cut mid-sentence
  return at.length >= 45 && at.length >= 0.7 * longest;          // a full-width line of a wrapped paragraph
}

/**
 * Reflow a scene cell. Returns HTML: paragraphs as <p>…</p>, kept line breaks as <br>.
 * field 'see' | 'hear' — also breaks before an inline cue ("… gown. SUPER: …") or a new speaker in dialogue.
 * keepPrefix — leave a leading "WE SEE:" / "WE HEAR:" in place (default: dropped, the column already says it).
 */
export function reflowHtml(html, { field = 'see', keepPrefix = false, paragraphTag = 'p' } = {}) {
  const paras = toLines(html).split(/\n[ \t]*\n+/);
  const out = [];
  for (const para of paras) {
    const lines = para.split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).filter((l) => l.length);
    if (!lines.length) continue;
    const longest = Math.max(...lines.map((l) => textOf(l).length));
    let acc = lines[0];
    for (let i = 1; i < lines.length; i++) {
      const prev = lines[i - 1];
      if (joins(prev, lines[i], longest)) {
        const hyphen = /[A-Za-z]-$/.test(textOf(prev)) && /^[a-z]/.test(textOf(lines[i]));
        acc += (hyphen || !textOf(prev) || !textOf(lines[i]) ? '' : ' ') + lines[i];
      } else {
        acc += '<br>' + lines[i];
      }
    }
    // inline cues and speakers start their own line
    acc = acc.replace(new RegExp(`([.!?…"”](?:<\\/[^>]+>)*)\\s+(?=(?:<[^>]+>)*(?:${CUE_WORDS})\\b[^:<]{0,14}:)`, 'g'), '$1<br>');
    if (field === 'hear') acc = acc.replace(/([.!?…"”](?:<\/[^>]+>)*)\s+(?=(?:<[^>]+>)*[A-Z][A-Z0-9 .'’-]{1,24}:)/g, '$1<br>');
    if (strip(acc).trim()) out.push(acc);
  }
  if (!keepPrefix && out.length) {
    // drop "WE SEE:" at the very start (keeping any opening tags before it)
    out[0] = out[0].replace(/^((?:\s*<[^>]+>)*)\s*/, (m, tags) => tags).replace(/^((?:<[^>]+>)*)([^<]*)/, (m, tags, text) => tags + text.replace(FIELD_PREFIX, ''));
    if (!strip(out[0]).trim()) out.shift();
  }
  if (paragraphTag === 'br') return out.join('<br><br>');
  return out.map((p) => `<${paragraphTag}>${p}</${paragraphTag}>`).join('');
}

/** Plain text of a cell after reflow ("\n" between lines, blank line between paragraphs). */
export function sceneText(html, opts = {}) {
  return reflowHtml(html, { ...opts, paragraphTag: 'br' })
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

/** HTML to SAVE back into the scene ("Tidy text"): same reflow, paragraphs as <br><br> so the editor cells keep working. */
export function tidySceneHtml(html, field) {
  return reflowHtml(html, { field, paragraphTag: 'br' });
}

/** Seconds for a scene: its duration ("0:00-0:05", "0:05", "5s", "5") or the VO read at 130 words a minute. */
export function sceneSeconds(scene, { fallback = 4 } = {}) {
  const d = String(scene?.duration || '').trim();
  let m;
  if ((m = d.match(/^(\d+):(\d{1,2})\s*[-–—to]+\s*(\d+):(\d{1,2})$/i))) {
    const s = (+m[3] * 60 + +m[4]) - (+m[1] * 60 + +m[2]);
    if (s > 0) return s;
  }
  if ((m = d.match(/^(\d+):(\d{2})$/))) return +m[1] * 60 + +m[2] || fallback;
  if ((m = d.match(/^(\d+(?:\.\d+)?)\s*(?:s|sec|secs|seconds?)?$/i))) return +m[1] || fallback;
  const spoken = String(scene?.what_we_hear || '')
    .replace(/<span[^>]*(?:data-muted|vo-muted)[^>]*>[\s\S]*?<\/span>/gi, '')
    .replace(/<[^>]*>/g, ' ').replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/^\s*WE\s+HEAR\s*:/i, '').replace(/\b[A-Z][A-Z0-9 .'-]{1,24}:/g, ' ')
    .trim();
  const words = spoken ? spoken.split(/\s+/).length : 0;
  return words ? Math.max(2, Math.round((words / 130) * 60)) : fallback;
}

/** The duration chip text: the script's own timing when it has one, else "~4s". */
export function durationLabel(scene) {
  const d = String(scene?.duration || '').trim();
  if (d && d.length <= 14) return d.replace(/\s*-\s*/, '–');
  return `~${sceneSeconds(scene)}s`;
}

export function fmtRuntime(s) {
  const m = Math.floor(s / 60);
  const r = Math.round(s % 60);
  return m ? `${m}:${String(r).padStart(2, '0')}` : `${r}s`;
}
