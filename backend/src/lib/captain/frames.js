/**
 * Captain Caption — the second look, at still frames (Tomer, 31 Dec 2026: "captain caption missed it" — "myforehead,",
 * "moresagging,", "lesscollagen."; and "the titles should not hide the product").
 *
 * Watching a whole video, the AI reads captions for their meaning and quietly puts a missing space back, so it reported
 * "my forehead," and saw nothing wrong. Here it gets sharp stills and one question: how is the text DRAWN? Code turns
 * the answers into notes — one per problem, not one per caption: a highlighted word that grows over the space beside it is
 * one setting in the editor's caption style, not twenty typos.
 *
 * Also here: a product's name written with mixed capitals across captions ("Particle Skin vitamin" / "gummies…") — code
 * only, on the text already read. Everything but extractFrames is pure (test/captainFrames.test.js).
 */
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const PROMPT = fs.readFileSync(path.join(__dirname, 'prompts', 'qc-frames.txt'), 'utf8');
const MAX_FRAMES = 120;                 // what one look costs is the number of frames; a long video is sampled wider
const MAX_BYTES = 14 * 1024 * 1024;     // Gemini takes 20 MB in one request (base64 adds a third)

const buildFramesPrompt = (brandName) => PROMPT.replaceAll('{{BRAND}}', brandName || 'Particle');
const sampleRate = (durationSec) => (durationSec > 0 ? Math.min(2, MAX_FRAMES / durationSec) : 1);

/** Stills of a video file → [{ t, data (base64 jpeg) }], two a second up to a minute, wider apart after that. */
async function extractFrames(file, durationSec) {
  const dir = `${file}-frames`;
  const fps = sampleRate(durationSec);
  fs.mkdirSync(dir, { recursive: true });
  try {
    await new Promise((resolve, reject) => execFile('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-vf', `fps=${fps.toFixed(4)},scale=720:-2`, '-frames:v', String(MAX_FRAMES), '-q:v', '5', path.join(dir, 'f%04d.jpg')],
      { timeout: 120000 }, (e) => (e ? reject(e) : resolve())));
    const out = [];
    let bytes = 0;
    for (const [k, name] of fs.readdirSync(dir).filter(n => n.endsWith('.jpg')).sort().entries()) {
      const buf = fs.readFileSync(path.join(dir, name));
      bytes += buf.length;
      if (bytes > MAX_BYTES) break;
      out.push({ t: Number(((k + 0.5) / fps).toFixed(2)), data: buf.toString('base64') });
    }
    return out;
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// ── what the stills say → notes ──────────────────────────────────────────────
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const solid = (s) => clean(s).replace(/\s+/g, '').toLowerCase();
const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const pairOf = (g) => String(Array.isArray(g) ? g[0] : '').split('|').map(clean).filter(Boolean);

/** Words that touch: [{ words: ['my', 'forehead,'], t, end, frames }], each pair once per place, in order. */
function stuckPairs(frames) {
  const found = [];
  for (const f of frames || []) {
    const t = Number(f?.t);
    if (!Number.isFinite(t)) continue;
    for (const g of Array.isArray(f.gaps) ? f.gaps : []) {
      if (!Array.isArray(g) || g[1] !== 'none') continue;
      const words = pairOf(g);
      if (words.length !== 2) continue;
      const key = words.join('|').toLowerCase();
      const last = found.findLast(x => x.key === key && t - x.end <= 1.6);
      if (last) { last.end = t; last.frames++; } else found.push({ key, words, t, end: t, frames: 1, caption: solid(f.drawn) });
    }
  }
  return found;
}

function spacingIssues(frames) {
  const pairs = stuckPairs(frames);
  if (!pairs.length) return [];
  const places = new Set(pairs.map(p => p.caption)).size;
  const show = (p) => `"${p.words.join('')}"`;
  if (places < 3) {
    // one or two: a slip in that caption — a person has a look
    return pairs.map(p => ({ start: p.t, end: p.end + 0.4, found: p.words.join(''), fix: p.words.join(' '), type: 'spacing', severity: 'check', rule: 'caption_spacing', note: null }));
  }
  // the note opens with the clearest one (touching in the most stills), then the next clearest, in order of time
  const ranked = [...pairs].sort((x, y) => y.frames - x.frames || x.t - y.t);
  const [first, ...rest] = ranked;
  const listed = rest.slice(0, 4).sort((x, y) => x.t - y.t).map(p => `${show(p)} (${clock(p.t)})`).join(', ');
  const more = rest.length - Math.min(4, rest.length);
  return [{ start: first.t, end: first.end + 0.4, found: first.words.join(''), fix: first.words.join(' '), type: 'spacing', severity: 'must_fix', rule: 'caption_spacing',
    note: `Also ${listed}${more ? ` and ${more} more` : ''}. If the highlighted word grows, it covers the space: widen the word spacing in the caption style and it's fixed everywhere` }];
}

function coverIssues(frames) {
  const spans = [];
  for (const f of frames || []) {
    const t = Number(f?.t);
    if (!Number.isFinite(t) || f.covers !== 'label') continue;
    const last = spans[spans.length - 1];
    if (last && t - last.end <= 1.1) { last.end = t; last.frames++; } else spans.push({ t, end: t, frames: 1, caption: clean(f.drawn), what: clean(f.product) });
  }
  if (!spans.length) return [];
  // the longest one carries the note; the others are listed in it
  const main = [...spans].sort((a, b) => b.frames - a.frames || a.t - b.t)[0];
  const others = spans.filter(s => s !== main);
  return [{ start: main.t, end: main.end + 0.4, found: main.caption, fix: null, type: 'covers_product', severity: main.frames >= 2 ? 'must_fix' : 'check', rule: 'caption_over_product',
    note: others.length ? `Also at ${others.slice(0, 5).map(s => clock(s.t)).join(', ')}${others.length > 5 ? ` and ${others.length - 5} more` : ''}` : null }];
}

const framesIssues = (frames) => [...spacingIssues(frames), ...coverIssues(frames)].sort((a, b) => a.start - b.start);

// ── product names across captions ─────────────────────────────────────────────
const word = (s) => String(s || '').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
const lower = (s) => word(s).toLowerCase();
const isCap = (s) => /^\p{Lu}/u.test(word(s));
const allCaps = (s) => { const w = word(s); return w.length > 1 && w === w.toUpperCase() && w !== w.toLowerCase(); };

/**
 * A product's name with some words capitalised and some not ("Particle Skin vitamin" + "gummies give…") → one note per
 * product. All small letters or all capitals is a caption style, not a mistake; neither is a sentence that simply starts
 * with the first word ("Face cream is…").
 * names: the price sheet's product names. onScreen: [{ start, end, text }] as read.
 */
function nameIssues(onScreen, names) {
  const words = [];
  for (const [k, e] of (onScreen || []).entries()) {
    for (const w of String(e?.text || '').split(/\s+/).filter(Boolean)) words.push({ w, k, start: Number(e.start) || 0, end: Number(e.end) || Number(e.start) || 0 });
  }
  const list = [...new Set((names || []).map(clean))].map(n => ({ name: n, parts: n.split(' ') })).filter(n => n.parts.length >= 2 && n.parts.every(isCap)).sort((a, b) => b.parts.length - a.parts.length);
  const out = [], used = new Set(), said = new Set();
  for (let i = 0; i < words.length; i++) {
    if (used.has(i)) continue;
    const hit = list.find(({ parts }) => parts.every((p, j) => {
      const x = words[i + j], before = words[i + j - 1];
      if (!x || lower(x.w) !== lower(p)) return false;
      return j === 0 || (!/[.!?…:;,]["'”’)]*$/.test(before.w) && x.start - before.end <= 1.5);   // one phrase, not two sentences
    }));
    if (!hit) continue;
    const run = hit.parts.map((_, j) => words[i + j]);
    run.forEach((_, j) => used.add(i + j));
    if (said.has(hit.name) || run.some(x => allCaps(x.w))) continue;
    const caps = run.map(x => isCap(x.w));
    if (caps.every(Boolean) || !caps.some(Boolean)) continue;
    const before = words[i - 1];
    const branded = before && /^particle(['’]s)?$/i.test(word(before.w)) && !/[.!?]$/.test(before.w);
    if (!branded && caps[0] && !caps.slice(1).some(Boolean)) continue;   // could be a sentence start
    said.add(hit.name);
    const lead = branded ? `${word(before.w)} ` : '';
    const wrong = run[caps.indexOf(false)];
    const onlyLast = caps.indexOf(false) === caps.length - 1;   // "Gravité cologne", "Face cream": the last word may be meant as a plain word
    out.push({ start: wrong.start, end: Math.max(wrong.end, wrong.start), found: lead + run.map(x => word(x.w)).join(' '), fix: lead + hit.parts.join(' '), type: 'brand_name', severity: onlyLast ? 'check' : 'must_fix', rule: 'product_name_caps', note: 'The product’s name takes capitals' });
  }
  return out;
}

/** The AI's own note about the same slip is dropped: the same name at the same moment, or a space it did notice while a spacing note is there. */
const spaceOnly = (i) => !!i?.found && !!i?.fix && clean(i.found) !== clean(i.fix) && solid(i.found) === solid(i.fix) && String(i.found).toLowerCase() !== String(i.fix).toLowerCase();
function withoutRepeats(ai, code) {
  const names = (code || []).filter(c => c.type === 'brand_name'), spacing = (code || []).some(c => c.type === 'spacing');
  return (ai || []).filter(a => !(spacing && spaceOnly(a))
    && !(a?.type === 'brand_name' && a.fix && names.some(c => solid(c.fix).includes(solid(a.fix)) && Math.abs((Number(a.start) || 0) - c.start) <= 3)));
}

module.exports = { extractFrames, buildFramesPrompt, framesIssues, spacingIssues, coverIssues, stuckPairs, nameIssues, withoutRepeats, sampleRate, MAX_FRAMES };
