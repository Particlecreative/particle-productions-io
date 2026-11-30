/**
 * SWIPE 🃏 — how the team names things in Figma, read and written (pure: no I/O, tested in test/swipe.test.js).
 *
 * Sections are one concept each, named with " | " between the parts (audit of the 2026 MEDIA files, 30 Nov 2026):
 *   evergreen  {Product} | {Channel} | {Concept…} | {Creator}            Face Cream | Meta | Crow's Feet Funnel | Kerry
 *   campaign   {Product} | {Campaign} | {Channel} | {Concept…} | {Creator} Neck Cream | Black Friday 2026 | Meta | Extra 25 | DAN
 * The concept may itself hold " | " (an angle, an AI tool: "55+ Angle | ADGE | Targeted Relief") — everything between
 * the channel and the creator is the concept. Frames: "{Section} {W}x{H} V{n}" — some pages leave the creator off the
 * frame names and write "_V1", others "V01"; the learner records each page's habits and Swipe copies them.
 */

const CHANNELS = ['meta', 'google', 'tiktok', 'applovin', 'amazon', 'youtube', 'snapchat', 'snap', 'pinterest', 'newsletter', 'email', 'website', 'ctv', 'tv'];
const CHANNEL_RE = new RegExp(`^(?:${CHANNELS.join('|')})$`, 'i');
// words that are never a creator even when they sit last ("… | Meta", "… | V2")
const NOT_CREATOR = /^(?:v\d+|static|gif|video|draft|final|copy|test|new|old|meta|google|ads?)$/i;

// Particle's lanes (same as the Captain's / Medium's lane registry). A lane ticket goes to that lane's MEDIA file and its
// sections carry the lane after the channel: "Gravité | Meta | WAC | Concept | DAN". Particle is the default (no part).
const LANES = [
  { name: 'SFY', match: ['sfy', 'science for you', 'scienceforyou', 'science4u', 'science 4 u', 'science4you'] },
  { name: 'GT', match: ['gt', 'gentleman today', 'gentlemantoday'] },
  { name: 'WAC', match: ['wac', 'we are colognes', 'wearecolognes'] },
];
const TOOL_RE = /^(?:claude|chatgpt|gpt|adge|upspring|motion|higgsfield|midjourney|arcads|ai|gemini|nano banana)$/i;

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const splitParts = (name) => clean(name).split(/\s*\|\s*/).map(clean).filter(Boolean);
const unescape = (s) => String(s ?? '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

/** Fold case, accents and ™/® so "Gravite", "GRAVITÉ" and "Gravité" meet. */
function fold(s) {
  return clean(unescape(s)).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[™®©]/g, '').replace(/[’']/g, "'").toLowerCase().trim();
}

/** The lane a name part means ("WAC", "We Are Colognes" → 'WAC'), or null. */
function laneOf(part) {
  const f = fold(part).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  return LANES.find(l => l.match.includes(f))?.name || null;
}
/** A ticket title's lane: a whole " | " part that names one (CP and Medium write it there). Default Particle. */
function laneOfTitle(title) {
  for (const p of splitParts(title)) { const l = laneOf(p); if (l) return l; }
  return 'Particle';
}

/** Does this part look like a person's name tag (DAN, NATALIE, Kerry)? */
function looksLikeCreator(part, known = []) {
  const p = clean(part);
  if (!p || NOT_CREATOR.test(p) || CHANNEL_RE.test(p)) return false;
  if (known.some(k => fold(k) === fold(p))) return true;
  return /^[A-Za-zÀ-ž][A-Za-zÀ-ž'-]{1,13}$/.test(p) && (p === p.toUpperCase() || /^[A-Z][a-z]/.test(p));
}

/**
 * Parse a section name. ok = it fits the grammar (a product, a channel and a concept).
 * known = creator names already seen, so a one-word concept ("Comparison") isn't mistaken for a person only by shape.
 */
function parseSection(name, { known = [] } = {}) {
  const raw = clean(unescape(name));
  const parts = splitParts(raw);
  const out = { raw, parts, product: null, campaign: null, channel: null, lane: null, tool: null, concept: null, creator: null, shape: 'free', ok: false };
  if (parts.length < 3) return out;
  const ch = parts.findIndex((p, i) => i > 0 && CHANNEL_RE.test(p));
  if (ch < 1) return out;
  out.product = parts[0];
  out.channel = parts[ch];
  if (ch >= 2) { out.campaign = parts.slice(1, ch).join(' | '); out.shape = 'campaign'; } else out.shape = 'evergreen';
  let rest = parts.slice(ch + 1);
  // lane and AI-tool parts right after the channel ("Meta | ChatGPT | WAC | …") aren't the concept
  while (rest.length > 1 && (laneOf(rest[0]) || TOOL_RE.test(rest[0]))) {
    const head = rest.shift();
    if (laneOf(head)) out.lane = laneOf(head); else out.tool = head;
  }
  if (rest.length >= 2 && looksLikeCreator(rest[rest.length - 1], known)) out.creator = rest.pop();
  out.concept = rest.join(' | ') || null;
  out.ok = !!out.concept;
  return out;
}

/** "{base} 1200x1200 V1" / "{base} 900x1600_V01" / "{base} 1080x1350" → { base, w, h, v, sep, vPad } */
function parseFrame(name) {
  const raw = clean(unescape(name));
  const m = raw.match(/^(.*?)[\s_]+(\d{3,4})\s*[x×]\s*(\d{3,4})(?:([\s_]+)V(\d+))?\s*$/i);
  if (!m) return { raw, base: raw, w: null, h: null, v: null, sep: null, vPad: null, ok: false };
  return { raw, base: clean(m[1]), w: Number(m[2]), h: Number(m[3]), v: m[5] ? Number(m[5]) : null, sep: m[4] ? (m[4].includes('_') ? '_' : ' ') : null, vPad: m[5] ? m[5].length : null, ok: true };
}

/**
 * The asset name from a Monday ticket title. CP and the team title design tickets
 * "Product | Campaign | Platform | AI tool | Task name"; the concept is what's left once the product, campaign,
 * channel and tool tokens are gone, cleaned of "Static", "V1" and size noise.
 */
const TOOL_TOKENS = /^(?:claude|chatgpt|gpt|adge|upspring|motion|higgsfield|midjourney|arcads|ai)$/i;
function conceptFromTitle(title, { product = null, campaign = null, channel = null } = {}) {
  const parts = splitParts(title).filter((p) => {
    const f = fold(p);
    if (product && f === fold(product)) return false;
    if (campaign && f === fold(campaign)) return false;
    if (channel && f === fold(channel)) return false;
    return !CHANNEL_RE.test(p) && !TOOL_TOKENS.test(p) && !laneOf(p);
  });
  let last = parts.length ? parts[parts.length - 1] : (product || splitParts(title).pop() || clean(title));
  // "Infinite Male Meta Static — Premium Lifestyle Metaphor" → "Premium Lifestyle Metaphor"
  const esc = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const w of [product, campaign, channel, ...CHANNELS].filter(Boolean)) {
    const re = new RegExp(`(^|[\\s—–-])${esc(w)}(?=$|[\\s—–:-])`, 'gi');
    const next = clean(last.replace(re, '$1'));
    if (next.replace(/^[\s—–:-]+/, '')) last = next;
  }
  const tidy = clean(last
    .replace(/\b(?:static|statics|design|designs)\b/gi, ' ')
    .replace(/\bV\d+\b/gi, ' ')
    .replace(/\b\d{3,4}\s*[x×]\s*\d{3,4}\b/gi, ' ')
    .replace(/\b\d{1,2}\s*[x×:]\s*\d{1,2}\b/g, ' ')
    .replace(/\s+[-–—:]\s*$/, '')
    .replace(/^[\s\-–—:]+/, '')
    .replace(/\s+[-–—]\s+(?=[-–—])/g, ' '));
  return tidy || clean(last) || 'Untitled';
}

/** Monday / Figma text → safe for a Figma name (no "|" inside a part, no line breaks). */
const namePart = (s) => clean(String(s ?? '').replace(/\|/g, '/').replace(/[\r\n]+/g, ' '));

/**
 * A section name in the page's own style.
 * style: { channelCase: 'Meta'|'META'|'meta' } (learned per page)
 */
function formatSection({ product, campaign = null, channel = 'Meta', lane = null, concept, creator }, style = {}) {
  const ch = style.channelCase === 'upper' ? String(channel).toUpperCase() : style.channelCase === 'lower' ? String(channel).toLowerCase() : channel;
  const ln = lane && lane !== 'Particle' ? lane : null;
  return [product, campaign, ch, ln, concept, creator].filter(Boolean).map(namePart).join(' | ');
}

/**
 * A frame name in the page's style: "{base} 1200x1200 V1". style: { frameCreator: true|false, sep: ' '|'_', vPad: 1|2 }
 * frameCreator false = the page leaves the creator off frame names ("… | Say Goodbye 900x1600_V1").
 */
function formatFrame(section, w, h, v, style = {}) {
  const base = style.frameCreator === false && section.creator
    ? formatSection({ ...section, creator: null }, style)
    : formatSection(section, style);
  const sep = style.sep === '_' ? '_' : ' ';
  const num = String(v).padStart(style.vPad === 2 ? 2 : 1, '0');
  return `${base} ${w}x${h}${sep}V${num}`;
}

/** Creator tag the way that person's sections are written ("DAN", "Kerry"); fallback SWIPE. */
function creatorTag(personName, creators = [], fallback = 'SWIPE') {
  const first = clean(personName).split(' ')[0];
  if (!first) return fallback;
  const hit = creators.find(c => fold(c.person_name || '').split(' ')[0] === fold(first) || fold(c.figma_name) === fold(first));
  if (hit) return hit.figma_name;
  return first.toUpperCase();
}

/** "13580:157" newer than "1:18"? Figma ids grow over time. */
function idKey(id) {
  const m = String(id || '').match(/^(\d+)[:-](\d+)/);
  return m ? Number(m[1]) * 1e7 + Number(m[2]) : 0;
}

module.exports = { CHANNELS, LANES, laneOf, laneOfTitle, fold, clean, unescape, splitParts, parseSection, parseFrame, conceptFromTitle, formatSection, formatFrame, creatorTag, looksLikeCreator, idKey, namePart };
