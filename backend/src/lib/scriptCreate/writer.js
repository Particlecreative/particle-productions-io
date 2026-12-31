/**
 * Claude writes scripts for the start box (2 Dec 2026):
 *  - writeOptions: a brief + choices (product, length, angle, call to action) → 2–3 different options to pick from
 *  - writeVersion: an existing (winning) script + a direction ("shorter", "new hook", "for Gravité") → a new version
 * Structured output (json_schema), so the answer is always scenes the preview can show. `client` is for tests.
 */
const crypto = require('crypto');

const MODEL = 'claude-opus-5-5';

const SCENE_ITEM = {
  type: 'object',
  additionalProperties: false,
  required: ['location', 'what_we_see', 'what_we_hear', 'duration'],
  properties: {
    location: { type: 'string', description: 'Scene heading, e.g. "INT. BATHROOM - MORNING"' },
    what_we_see: { type: 'string', description: 'The picture: action, camera, on-screen text as "SUPER: …"' },
    what_we_hear: { type: 'string', description: 'VO: …, dialogue as NAME: line, SFX: …, MUSIC: …' },
    duration: { type: 'string', description: 'e.g. "4s"' },
  },
};

const OPTIONS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['options'],
  properties: {
    options: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'hook', 'angle', 'length_seconds', 'why', 'scenes'],
        properties: {
          title: { type: 'string', description: 'Short working title, 2–6 words' },
          hook: { type: 'string', description: 'The opening line or moment that stops the scroll' },
          angle: { type: 'string', description: 'The angle in a few words' },
          length_seconds: { type: 'integer' },
          why: { type: 'string', description: 'One line on why this could work' },
          scenes: { type: 'array', items: SCENE_ITEM },
        },
      },
    },
  },
};

const VERSION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'changes', 'length_seconds', 'scenes'],
  properties: {
    title: { type: 'string', description: 'Short working title for the new version' },
    changes: { type: 'string', description: 'One or two lines on what changed from the original' },
    length_seconds: { type: 'integer' },
    scenes: { type: 'array', items: SCENE_ITEM },
  },
};

const BRANDS = { particle: 'Particle', biomella: 'Biomella', clearstep: 'Clearstep', blurr: 'Blurr' };
const brandName = (id) => BRANDS[String(id || '').toLowerCase()] || (id ? String(id) : 'Particle');

const CRAFT = `Scene fields: location is the scene heading ("INT. BATHROOM - MORNING"); what_we_see is the picture — action, camera, and on-screen text written as "SUPER: …"; what_we_hear is the sound — "VO: …", dialogue as "NAME: line", "SFX: …", "MUSIC: …"; duration like "4s". Use new lines inside a field for separate beats.
Timing: a 15s spot has 2–4 scenes, 30s 4–6, 60s 6–10, 90s 8–14. The voiceover must fit the length (about 2.3 spoken words per second) and the scene durations add up to the length.
End on the product and the call to action. Never invent medical claims, prices, discounts, guarantees or results that aren't in the brief or the original. Plain, spoken language. Write in the language of the brief (English if unsure).`;

function optionsSystem(brand, count) {
  return `You write commercial scripts — TV and online video (Meta, YouTube, TikTok) — for ${brand}, a direct-to-consumer men's grooming and skincare brand.
Write ${count} genuinely different options for the same brief: different hooks and angles, not rewordings of one idea. Each option has a short working title (2–6 words, like "Gravité — The Compliment"), the hook (the first line or moment that stops the scroll), the angle in a few words, the total length in seconds, one line on why it could work, and the scenes.
${CRAFT}`;
}

const VERSION_SYSTEM = `You write a new version of an existing commercial script (TV / online video) for a direct-to-consumer men's grooming and skincare brand, following the direction you're given.
Keep what made the original work — its structure, its product truths, its claims exactly as written — unless the direction changes them. Return the whole new script, not only the changed parts.
${CRAFT}`;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** Claude's plain text → the app's scene HTML (escaped, new lines as <br>). */
const plainToHtml = (s) => String(s || '').replace(/\r\n?/g, '\n').trim().split('\n').map((l) => esc(l.trim())).join('<br>');
/** Scene HTML → plain text for a prompt. */
const htmlToPlain = (h) => String(h || '')
  .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li)>/gi, '\n').replace(/<[^>]*>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
  .replace(/\n{3,}/g, '\n\n').trim();

const toScenes = (scenes) => (scenes || []).map((s, i) => ({
  id: crypto.randomUUID(),
  order: i,
  location: String(s.location || '').trim(),
  what_we_see: plainToHtml(s.what_we_see),
  what_we_hear: plainToHtml(s.what_we_hear),
  duration: String(s.duration || '').trim(),
  collapsed: false,
  images: [],
})).filter((s) => s.location || s.what_we_see || s.what_we_hear);

async function askJson({ client, system, user, schema, maxTokens = 16000, effort = 'medium' }) {
  const c = client || require('../anthropic').getAnthropic('scripts.write');
  const stream = c.beta.messages.stream({
    model: MODEL,
    max_tokens: maxTokens,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort, format: { type: 'json_schema', schema } },
    system,
    messages: [{ role: 'user', content: user }],
  });
  const msg = await stream.finalMessage();
  if (msg.stop_reason === 'refusal') throw Object.assign(new Error('Claude declined to write this one — try rewording the brief'), { expose: true, status: 422 });
  if (msg.stop_reason === 'max_tokens') throw Object.assign(new Error('The answer ran too long — ask for fewer options or a shorter spot'), { expose: true, status: 422 });
  const text = (msg.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  try { return JSON.parse(text); } catch { throw new Error('Claude returned an unreadable answer. Try again.'); }
}

const LENGTHS = [15, 30, 60, 90];
const cleanLength = (n) => (LENGTHS.includes(Number(n)) ? Number(n) : 30);
const clip = (s, n) => String(s || '').trim().slice(0, n);

/** The user message for writeOptions (pure — tested). */
function optionsPrompt({ brief, product, length, angle, cta, source }) {
  return [
    source ? `Source: ${clip(source, 300)}` : '',
    `Brief:\n${clip(brief, 12000)}`,
    '',
    `Product: ${clip(product, 120) || 'pick it from the brief'}`,
    `Length: ${cleanLength(length)} seconds`,
    `Angle: ${clip(angle, 200) || 'your call — make every option different'}`,
    `Call to action: ${clip(cta, 200) || 'your call, fitting the brief'}`,
  ].filter((l, i) => l || i > 1).join('\n');
}

/** brief + choices → { options: [{ id, title, hook, angle, length_seconds, why, scenes }] } */
async function writeOptions({ brief, product, length, angle, cta, brand, source, count = 3, client } = {}) {
  if (!String(brief || '').trim()) throw Object.assign(new Error('Write a line or two about the spot first'), { expose: true, status: 400 });
  const n = Math.min(3, Math.max(2, Number(count) || 3));
  const parsed = await askJson({
    client,
    system: optionsSystem(brandName(brand), n),
    user: optionsPrompt({ brief, product, length, angle, cta, source }),
    schema: OPTIONS_SCHEMA,
  });
  const options = (parsed.options || []).slice(0, n).map((o) => ({
    id: crypto.randomUUID(),
    title: clip(o.title, 120),
    hook: clip(o.hook, 400),
    angle: clip(o.angle, 120),
    length_seconds: Number(o.length_seconds) || cleanLength(length),
    why: clip(o.why, 400),
    scenes: toScenes(o.scenes),
  })).filter((o) => o.scenes.length);
  if (!options.length) throw new Error('Claude didn’t return any scenes. Try again.');
  return { options };
}

/** The user message for writeVersion (pure — tested). */
function versionPrompt({ script, direction }) {
  const scenes = (script?.scenes || []).map((s, i) => [
    `Scene ${i + 1}${s.location ? ` — ${htmlToPlain(s.location)}` : ''}${s.duration ? ` (${s.duration})` : ''}`,
    s.what_we_see ? `WE SEE: ${htmlToPlain(s.what_we_see)}` : '',
    s.what_we_hear ? `WE HEAR: ${htmlToPlain(s.what_we_hear)}` : '',
  ].filter(Boolean).join('\n')).join('\n\n');
  return `Original script: "${clip(script?.title, 200) || 'Untitled'}"\n\n${scenes.slice(0, 30000)}\n\nDirection for the new version: ${clip(direction, 1000)}`;
}

/** existing script + direction → { title, changes, length_seconds, scenes } */
async function writeVersion({ script, direction, client } = {}) {
  if (!String(direction || '').trim()) throw Object.assign(new Error('Say what the new version should do differently'), { expose: true, status: 400 });
  if (!(script?.scenes || []).length) throw Object.assign(new Error('That script has no scenes to work from'), { expose: true, status: 400 });
  const parsed = await askJson({ client, system: VERSION_SYSTEM, user: versionPrompt({ script, direction }), schema: VERSION_SCHEMA });
  const scenes = toScenes(parsed.scenes);
  if (!scenes.length) throw new Error('Claude didn’t return any scenes. Try again.');
  return { title: clip(parsed.title, 120), changes: clip(parsed.changes, 600), length_seconds: Number(parsed.length_seconds) || null, scenes };
}

module.exports = { writeOptions, writeVersion, optionsPrompt, versionPrompt, plainToHtml, htmlToPlain, brandName, OPTIONS_SCHEMA, VERSION_SCHEMA };
