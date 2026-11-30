// Script import: the document's lines → one scene cell (30 Nov 2026). A PDF breaks its lines by the page width, so
// "a deep red" / "silk gown" arrive as two lines; joining them all with <br> left every imported scene full of
// mid-sentence breaks. Same rules as the app's reading views (src/lib/sceneText.js): a line continues the one before
// it unless it starts a speaker / label / bullet / stage direction, or the line before ends with ":" or is a short
// line (a hand-made list). Plain text in, escaped HTML out.

const LABEL_START = /^(?:[A-Z][A-Z0-9 .'’&/#-]{0,28}:|[-–—•*·▪]\s|\d{1,2}[.)]\s|[([])/;
const FIELD_PREFIX = /^(?:WE\s+SEE|WE\s+HEAR|VISUALS?|PICTURE|AUDIO|SOUND|VIDEO)\s*[:\-–—]\s*/i;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function joins(a, b, longest) {
  if (!a || !b) return true;
  if (LABEL_START.test(b)) return false;
  if (/:$/.test(a)) return false;
  if (/^[a-z]/.test(b)) return true;
  if (a.length >= 28 && !/[.!?…"”)\]]$/.test(a)) return true;
  return a.length >= 45 && a.length >= 0.7 * longest;
}

/** Lines of one cell → HTML: wrapped lines joined with a space, real breaks kept as <br>, "WE SEE:" dropped. */
function joinLines(lines) {
  const ls = (lines || []).map((l) => String(l || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (!ls.length) return '';
  ls[0] = ls[0].replace(FIELD_PREFIX, '');
  if (!ls[0]) ls.shift();
  if (!ls.length) return '';
  const longest = Math.max(...ls.map((l) => l.length));
  let out = esc(ls[0]);
  for (let i = 1; i < ls.length; i++) {
    const a = ls[i - 1];
    const b = ls[i];
    if (joins(a, b, longest)) out += (/[A-Za-z]-$/.test(a) && /^[a-z]/.test(b) ? '' : ' ') + esc(b);
    else out += '<br>' + esc(b);
  }
  return out;
}

module.exports = { joinLines };
