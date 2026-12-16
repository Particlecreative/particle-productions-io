/**
 * MEDIUM — a Higgsfield story film, read into one clear shape (Tomer, 13 Dec 2026: "higgsfield story films are super unclear
 * and tangled"). The writer puts the film in two text fields: the Brief (opening, logline, look, cast, location, product
 * moment, end card, music, captions, weakest beat, then the Ads Studio steps) and the Script (Beat 1 (0–15s) — Clip 1: …,
 * VISUALS: (1) … (2) …, LINES: NAME: "…"). Shown as one wall of text, the how-to steps came before the story and the
 * shots, lines and production notes ran together. This reads both fields into
 *   { opening, logline, cast, location, product_moment, end_card, look, music, captions, weakest, steps, extra,
 *     beats: [{ n, time, title, shots: [{ text, hero }], lines: [{ who, text }], notes }], end_card_text, hooks }
 * so CP and the Monday update can show it in story order: the idea, the beats, who and where, then how to make it.
 * Reads both the one-label-per-line briefs and the older ones with every label in one paragraph. Pure — tested.
 * Returns null when the script has no beats (an older or hand-written brief keeps the plain view).
 */
const LABELS = [
  ['logline', /^logline/i], ['look', /^look\b/i], ['cast', /^cast\b/i], ['location', /^location|^set\b/i],
  ['product_moment', /^(the )?product moment/i], ['end_card', /^end ?card/i], ['music', /^music|^sound\b/i],
  ['captions', /^captions?/i], ['weakest', /^weakest beat/i], ['format', /^format\b/i], ['arc', /^story arc/i],
  ['alt_hooks', /^alternative (openings|hooks)/i],
];
// labels that can sit mid-paragraph in older briefs ("… Real, not styled. Logline: … Look: …") — split onto their own lines
const INLINE = /(?<=[.!?”"])\s+(?=(?:Logline|Look|Cast(?: \([^)]{0,80}\))?|Location|The product moment|Product moment|End card(?: \([^)]{0,80}\))?|Music|Captions|Weakest beat|Format|Story arc[^:.]{0,80}|Alternative openings[^:]{0,60})\s*:)/g;
const STEPS_HEAD = /^make it in higgsfield/i;
const HERO = /\s*\[HERO SHOT\]\s*[,.:]?\s*/gi;
const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const noHero = (s) => clean(String(s || '').replace(HERO, ' '));

/** "Logline: …" / "End card (last 3.5 seconds…): …" → ['logline', '…'] (or null). The label is the text before the first
 *  colon, its (…) aside left out, at most 4 words. */
function labelOf(line) {
  const m = String(line).match(/^\s*([A-Za-z][^:]{0,120}?)\s*:\s*(.*)$/);
  if (!m) return null;
  const head = m[1].replace(/\([^)]*\)/g, ' ').trim();
  if (!head || head.split(/\s+/).length > 5) return null;
  const hit = LABELS.find(([, re]) => re.test(head));
  return hit ? [hit[0], m[2]] : null;
}

/** "- GARY, 58, salt-and-pepper hair…" → { who: 'GARY', text: '58, salt-and-pepper hair…' } */
function castOf(line) {
  const t = clean(String(line).replace(/^\s*(?:[-•–*]|\d{1,2}[.)]|\(\d{1,2}\))\s*/, ''));
  if (!t) return null;
  const m = t.match(/^([A-Z][A-Za-z.’' -]{0,30}?)\s*(?:,|—|–|:)\s*(.+)$/);
  return m ? { who: m[1].trim(), text: m[2].trim() } : { who: '', text: t };
}
/** "WALT, 58, … dry wit. DENNIS, 62, …" (all on one line) → one entry per person. */
const castList = (text) => String(text || '').replace(/^\s*(?:[-•–*]|\d{1,2}[.)])\s*/, '').split(/\s*\(\d{1,2}\)\s*/).flatMap(part => part.split(/(?<=[.;])(?<!\b(?:MR|MRS|MS|DR|Mr|Mrs|Ms|Dr)\.)\s+(?=(?:Walk-on:\s*)?[A-Z][A-Z.’' -]{1,30},\s*\d)|;\s+(?=[A-Z][A-Z.’' -]{1,30}[,—–])/)).map(castOf).filter(c => c && c.text && !/^\d{1,2}[.)]?$/.test(c.text));

/** The Brief field → its parts. */
function readBrief(text) {
  const out = { opening: '', logline: '', look: '', cast: [], location: '', product_moment: '', end_card: '', music: '', captions: '', weakest: '', steps: [], extra: [], alt_hooks: [] };
  let key = 'opening';
  let inSteps = false;
  // older briefs put the steps on one line too ("MAKE IT IN HIGGSFIELD ADS STUDIO: 1. … 2. …") — one step per line
  const src = String(text || '').replace(/\s+(?=MAKE IT IN HIGGSFIELD)/i, '\n').replace(INLINE, '\n')
    .replace(/(MAKE IT IN HIGGSFIELD[^\n:0-9]*:?)\s*([\s\S]*)$/i, (m, head, rest) => `${head}\n${rest.replace(/\s+(?=\d{1,2}\.\s)/g, '\n')}`);
  const add = (k, s) => { if (k === 'format') return; if (k === 'arc') { out.extra.push({ label: 'Story arc', text: noHero(s) }); return; } out[k] = clean(`${out[k]} ${noHero(s)}`); };
  for (const raw of src.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (STEPS_HEAD.test(line)) { inSteps = true; continue; }
    if (inSteps) {
      const m = line.match(/^\s*(\d{1,2})[.)]\s*(.+)$/);
      if (m) out.steps.push(clean(m[2]));
      else if (out.steps.length) out.steps[out.steps.length - 1] += ` ${clean(line)}`;
      continue;
    }
    const l = labelOf(line);
    if (l) {
      key = l[0];
      if (key === 'cast') out.cast.push(...castList(l[1]).filter(c => !/^\(?one reference/i.test(c.text) || c.who));
      else if (key === 'alt_hooks') { if (clean(l[1])) out.alt_hooks.push(...clean(l[1]).split(/\s*\([a-z]\)\s*/).map(clean).filter(Boolean)); }
      else if (key === 'arc') out.extra.push({ label: 'Story arc', text: noHero(l[1]) });
      else if (key !== 'format') out[key] = noHero(l[1]);
      continue;
    }
    if (key === 'cast') { out.cast.push(...castList(line)); continue; }
    if (key === 'alt_hooks') { out.alt_hooks.push(clean(line.replace(/^\s*(?:[-•–*]|\([a-z]\))\s*/, ''))); continue; }
    if (key === 'arc' && out.extra.length) { out.extra[out.extra.length - 1].text += ` ${clean(line)}`; continue; }
    add(key, line);
  }
  out.cast = out.cast.filter(c => c.text && !/^\(?one reference sheet/i.test(c.text));
  return out;
}

/** "(1) Close on… (2) The door…" or "0–3s: … 3–8s: …" or plain sentences → what we see, in order. */
function shotsOf(text) {
  const t = clean(text);
  if (!t) return [];
  let list;
  if (/\(\d{1,2}\)/.test(t)) list = t.split(/\s*\(\d{1,2}\)\s*/);
  else if (/(?:^|\s)\d{1,2}(?:\.\d)?\s*[–-]\s*\d{1,2}(?:\.\d)?\s*s\s*:/.test(t)) list = t.split(/\s+(?=\d{1,2}(?:\.\d)?\s*[–-]\s*\d{1,2}(?:\.\d)?\s*s\s*:)/);
  // "0–3s Walt presses… 3–8s Dan looks…" (no colon) — a time mark followed by the shot itself
  else if (/^\d{1,2}(?:\.\d)?\s*[–-]\s*\d{1,2}(?:\.\d)?\s*s\s+[A-Z[“"']/.test(t)) list = t.split(/\s+(?=\d{1,2}(?:\.\d)?\s*[–-]\s*\d{1,2}(?:\.\d)?\s*s\s+[A-Z[“"'])/);
  else list = t.split(/(?<=[a-z0-9)”"'][.!?])\s+(?=[A-Z“"(])/).reduce((acc, s) => {   // sentences; "Mr. Pruitt" stays whole
    if (acc.length && /\b(?:Mr|Mrs|Ms|Dr|St|vs)\.$/.test(acc[acc.length - 1])) acc[acc.length - 1] += ` ${s}`; else acc.push(s);
    return acc;
  }, []);
  return list.map(clean).filter(Boolean).map(s => ({ text: noHero(s), hero: /\[HERO SHOT\]/i.test(s) })).filter(s => s.text);
}

/** NAME: "line" / NAME (V.O.): line → { who, text } */
function lineOf(s) {
  const m = String(s).trim().match(/^([A-Z][A-Z0-9 .’'-]{0,30}(?:\s*\([^)]{1,12}\))?)\s*:\s*(.+)$/);
  if (!m || /^(VISUALS?|LINES|DIALOGUE|SCRIPT|END CARD|TEXT|CTA|SUPER|VO|SFX|MUSIC|HOOK)\b/.test(m[1])) return null;
  return { who: m[1].trim(), text: clean(m[2]).replace(/^["“]|["”]$/g, '') };
}

const BEAT = /^\s*(?:\*\*)?beat\s+(\d{1,2})\b\s*(?:\(([^)]*)\))?\s*(?:[—–:-]\s*)?(?:clip\s*\d{1,2}\s*(?:\(([^)]*)\))?\s*[:—–-]?\s*)?(.*?)(?:\*\*)?\s*$/i;

/** A script written as one paragraph ("Beat 1 (0–15s) — Clip 1: … VISUALS: … LINES: DAN: "…" WALT: "…" Beat 2 (15–30s) …",
 *  the Gravité film of 15 Dec 2026) → one label per line, the way the writer usually sets it out. A beat starts only at
 *  "Beat N (time)" or "Beat N — Clip", so a beat named in passing stays where it is. Lines already split are unchanged. */
const SPEAKER = String.raw`[A-Z][A-Z0-9 .’'-]{0,30}(?:\s*\([^)]{1,12}\))?\s*:\s*["“]`;
function unfold(text) {
  return String(text || '')
    .replace(/[ \t]+(?=(?:\*\*)?beat\s+\d{1,2}\s*(?:\(\s*\d|[—–-]\s*clip\b))/gi, '\n')
    .replace(/[ \t]+(?=(?:VISUALS?|LINES|DIALOGUE)\s*:)/g, '\n')
    .replace(/[ \t]+(?=(?:END|CTA) ?CARD\b\s*(?:\([^)]*\))?\s*:)/g, '\n')
    .replace(new RegExp(String.raw`(?<=["”])[ \t]+(?=${SPEAKER})`, 'g'), '\n');
}

/** The Script field → beats in order, the end card's words, and any alternative openings written into it. */
function readScript(text) {
  const beats = [];
  const end = [];
  const hooks = [];
  let cur = null, mode = null;
  for (const raw of unfold(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const b = line.match(BEAT);
    if (b) {
      cur = { n: Number(b[1]), time: clean(b[2] || b[3] || ''), title: clean(b[4] || '').replace(/^[:—–-]\s*/, ''), shots: [], lines: [], notes: [] };
      beats.push(cur); mode = null; continue;
    }
    if (/^(alternative hooks|hook test)\b/i.test(line)) { mode = 'hooks'; continue; }
    const h = line.match(/^hook\s*(\d)\s*(?:[—–:-]\s*)?(.*)$/i);
    if (h) { mode = 'hooks'; hooks.push(clean(h[2])); continue; }
    const ec = line.match(/^(?:end|cta) ?card\b(?: text)?\s*(?:\([^)]*\))?\s*:?\s*(.*)$/i);
    if (ec) { mode = 'end'; if (clean(ec[1])) end.push(clean(ec[1])); continue; }
    if (mode === 'end') { end.push(clean(line.replace(/^(text|cta(?: button)?|super|logo|url)\s*:\s*/i, ''))); continue; }
    if (mode === 'hooks') { if (hooks.length) hooks[hooks.length - 1] = clean(`${hooks[hooks.length - 1]} ${line.replace(/^(hook visual|line)\s*:\s*/i, '')}`); continue; }
    if (!cur) continue;
    const v = line.match(/^visuals?\s*:\s*(.*)$/i);
    if (v) { mode = 'shots'; cur._shots = clean(v[1]); continue; }
    const l = line.match(/^(lines|dialogue|script)\s*:\s*(.*)$/i);
    if (l) { mode = 'lines'; if (l[2]) { const x = lineOf(l[2]); if (x) cur.lines.push(x); else cur.notes.push(clean(l[2])); } continue; }
    if (mode === 'shots' && !lineOf(line)) { cur._shots = clean(`${cur._shots} ${line}`); continue; }
    const x = lineOf(line);
    if (x && (mode === 'lines' || mode === 'shots')) { mode = 'lines'; cur.lines.push(x); continue; }
    cur.notes.push(noHero(line));
  }
  for (const b of beats) { b.shots = shotsOf(b._shots || ''); delete b._shots; }
  return { beats, end_card_text: end.filter(Boolean).join(' / '), hooks };
}

/** Both fields → the film, or null when the script has no beats. */
function storyFilm(fields = {}) {
  const { beats, end_card_text, hooks: scriptHooks } = readScript(fields.script);
  if (!beats.length) return null;
  const { alt_hooks: briefHooks, ...brief } = readBrief(fields.brief);
  const seen = new Set();
  const hooks = [...String(fields.hook || '').split('\n'), ...briefHooks, ...scriptHooks].map(clean).filter(h => h && !/^\(?as above\)?$/i.test(h) && !seen.has(h.toLowerCase()) && seen.add(h.toLowerCase()));
  return { ...brief, beats, end_card_text, hooks };
}

/** True for a brief that is a story film (the move, or the video type the writer set). */
const isStoryFilm = (b) => b?.move === 'HIGGSFIELD_DRAMA' || /^higgsfield\b/i.test(String(b?.fields?.video_type || ''));

module.exports = { storyFilm, isStoryFilm, readBrief, readScript, shotsOf, lineOf, castOf, unfold };
