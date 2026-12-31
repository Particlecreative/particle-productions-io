/**
 * SWIPE 🃏 — the cards drawn as finished ads (Tomer, 1 Dec 2026, after the proof: Higgsfield draws the whole ad, then Swipe
 * breaks it into layers in Figma). One picture per card on the engine the person picked, from:
 *  · the card (copy spelled exactly, colours, layout idea, scene) and Meta's safe zones,
 *  · the product's own sheet (and its Higgsfield element, on engines that take Elements) so the product is the real one,
 *  · the ticket's reference when the card follows it,
 *  · two recent frames from the page it lands on (the "look": the team's type and colour habits, never their copy).
 * Then, at build time, the clean plate: the same picture with every word, button and panel taken out — the Background
 * layer in Figma. Pictures live in swipe_images (source render | clean).
 */
const db = require('../../db');
const { getConfig } = require('./config');
const { TEMPLATES } = require('./layout');
const engines = require('./engines');

const BRAND = {
  Particle: 'Particle — a premium men’s skincare brand (particleformen.com)',
  SFY: 'Science For You — an editorial science-news site (no Particle branding anywhere)',
  GT: 'Gentleman Today — a men’s lifestyle ranking site',
  WAC: 'We Are Colognes — a cologne review site',
};

const pct = (px, of) => Math.round((px / of) * 100);

/** The words the engine gets for one card. refs: what each attached image is, in order. (pure) */
function renderPrompt(card, { lane = 'Particle', safe = {}, refs = [], elements = [], labels = [], house = null } = {}) {
  const top = pct(safe.top || 224, 1600) + 1;
  const bottom = 100 - pct(safe.bottom || 560, 1600) - 1;
  const sheets = refs.map((r, i) => (r.from === 'sheet' ? i + 1 : 0)).filter(Boolean);
  const looks = refs.map((r, i) => (r.from === 'look' ? i + 1 : 0)).filter(Boolean);
  const ref = card.use_reference ? refs.findIndex(r => !['sheet', 'look'].includes(r.from)) + 1 : 0;
  const sp = card.layout_spec || {};
  const lines = [
    `A finished vertical 9:16 Meta ad (Instagram / Facebook Stories and Reels) for ${BRAND[lane] || BRAND.Particle}.`,
    `Concept: ${card.name}. Layout: ${TEMPLATES[card.template] || TEMPLATES.bold}${card.template === 'reference' && sp.text_pos ? ` — text at the ${sp.text_pos}, ${sp.align} aligned, ${sp.headline_size === 'xl' ? 'a very large' : 'a large'} headline, product ${sp.product_pos} (${sp.product_size})${sp.band && sp.band !== 'none' ? `, a solid ${sp.band} band${sp.band_text ? ` reading "${sp.band_text}"` : ''}` : ''}` : ''}.`,
    card.image_prompt ? `Scene: ${String(card.image_prompt).slice(0, 700)}` : '',
    'Text on the ad — set exactly these words, spelled exactly, and no other words:',
    `• Headline: "${card.headline}"`,
    card.subhead ? `• Supporting line: "${card.subhead}"` : '',
    card.badge ? `• Badge: "${card.badge}"` : '',
    card.cta ? `• Button: "${card.cta}"` : '',
    require('./house').describe(house) || 'Typography: the headline in a heavy, condensed sans-serif; the rest in a clean modern sans.',
    'Big, high-contrast type, easy to read on a phone.',
    `Colours: dominant ${card.background || '#030B2E'}, accent ${card.accent || '#0808F8'}, headline ${card.text_color || '#FFFFFF'}.`,
    `Safe zones: every word, badge and button sits between ${top}% and ${bottom}% of the height and at least 6% in from the sides. The top ${top - 1}% and the bottom ${100 - bottom - 1}% show only picture — Meta’s interface covers them.`,
  ];
  if (card.product !== 'none' && (sheets.length || elements.length)) {
    const el = elements.map(e => `<<<${e.id}>>>`).join(' and ');
    lines.push(`Product: ${labels.join(' and ') || 'the product'}${el ? ` (${el})` : ''}, exactly as in the product sheet${sheets.length > 1 ? 's' : ''} (image${sheets.length > 1 ? 's' : ''} ${sheets.join(', ')}): the same shape, proportions, height-to-width ratio, cap, colours and label artwork. Do not redesign, widen, shorten or restyle the packaging, and keep it at a believable real-world size.`);
    for (const e of elements) if (e.description) lines.push(`About ${e.label}: ${String(e.description).slice(0, 300)}`);
  }
  if (ref) lines.push(`Image ${ref} is the brief’s reference: follow its layout idea, composition and mood closely, in this brand’s own type and colours. Never copy its text, logo or brand.`);
  const rival = refs.findIndex(r => r.from === 'competitor') + 1;
  if (rival) lines.push(`Image ${rival} is a winning ad by another brand: take its layout idea — where the picture, the headline, the product and any panels sit, and how the eye moves — and make it this brand’s own ad, in this brand’s type, colours and product. Never copy its text, claims, logo, people or brand.`);
  if (looks.length) lines.push(`Image${looks.length > 1 ? 's' : ''} ${looks.join(' and ')} ${looks.length > 1 ? 'are' : 'is a'} past ad${looks.length > 1 ? 's' : ''} by this team: match their typography and colour feel, not their words.`);
  lines.push('Style: premium, photographic, clean — a top DTC brand on Meta. No watermarks, no fake app interface, no extra text.');
  return lines.filter(Boolean).join('\n');
}

const CLEAN_PROMPT = 'Remove every overlaid design element from this ad picture: all headline and body text, numbers, buttons, badges, icons, logos printed on top, text boxes, panels, bands and frosted cards. Keep everything else exactly as it is — the photo, the people, the product and the printed label on its packaging, the lighting, the colours and the framing. Fill the removed areas naturally so it reads as the untouched photo. Same size and aspect ratio. No new text.';

// ── the look: two recent frames from the page the ticket lands on (cached a day) ──
const lookCache = new Map();
async function pastLooks(target, { max = 2 } = {}) {
  const fileKey = target?.route?.file_key;
  const pageId = target?.route?.page_id;
  if (!fileKey || !pageId) return [];
  const key = `${fileKey}:${pageId}`;
  const hit = lookCache.get(key);
  if (hit && Date.now() - hit.at < 24 * 3600 * 1000) return hit.refs;
  const refs = [];
  try {
    const { frames: all } = await require('./house').recentFrames(target, { max });
    const frames = all.slice(0, max);
    if (!frames.length) return [];
    const R = require('./figma').reader();
    const urls = await R.renders(fileKey, frames.map(f => f.id), { scale: 0.5 });
    const { toJpeg } = require('./products');
    for (const f of frames) {
      if (!urls[f.id]) continue;
      const res = await fetch(urls[f.id], { signal: AbortSignal.timeout(30000) }).catch(() => null);
      const jpeg = res?.ok ? await toJpeg(Buffer.from(await res.arrayBuffer()), 1024) : null;
      if (jpeg) refs.push({ base64: jpeg.toString('base64'), mimeType: 'image/jpeg', name: String(f.name), from: 'look' });
    }
  } catch (e) { console.warn('[swipe] past looks skipped:', e.message); }
  lookCache.set(key, { at: Date.now(), refs });
  if (lookCache.size > 50) lookCache.delete(lookCache.keys().next().value);
  return refs;
}

const patchCard = (id, patch) => db.query('UPDATE swipe_concepts SET card = card || $2::jsonb WHERE id = $1', [id, JSON.stringify(patch)]);
const step = (runId, text) => db.query(`UPDATE swipe_runs SET steps = steps || $2::jsonb WHERE id = $1`, [runId, JSON.stringify([{ at: new Date().toISOString(), text }])]);
async function addCredits(runId, n) {
  if (!n) return;
  await db.query(`UPDATE swipe_runs SET credits = credits || jsonb_build_object('higgsfield', COALESCE((credits->>'higgsfield')::numeric, 0) + $2::numeric) WHERE id = $1`, [runId, n]);
}
async function capCheck(runId, mode, cfg) {
  const cap = mode === 'on_air' ? cfg.caps.higgsfield_per_run : cfg.caps.rehearsal_higgsfield_per_run;
  const { rows: [r] } = await db.query(`SELECT COUNT(*)::int AS n FROM swipe_images WHERE run_id = $1 AND source IN ('higgsfield', 'render')`, [runId]);
  if (r.n >= cap) throw Object.assign(new Error(`This run has used its ${cap} pictures (Swipe → Backpanel → Access & limits)`), { status: 429, noRetry: true });
}

/** Generate with the chosen engine; if the engine refuses the Element, once more without it. */
async function generate(prompt, refs, choice, { elements = [], context, aspect = '9:16', timeoutMs = 6 * 60 * 1000 }) {
  const hf = require('../higgsfield');
  const e = choice.engine?.info || {};
  const opts = { aspect, model: choice.model, params: choice.params, refRole: e.ref_role || 'image_references', maxRefs: e.max_refs || 14, context, timeoutMs, feature: 'swipe.picture', credits: choice.engine?.credits };
  try {
    return await hf.generateImage(prompt, refs, opts);
  } catch (err) {
    if (!elements.length || !/element|<<</i.test(err.message)) throw err;
    let p = prompt;
    for (const el of elements) p = p.split(` (<<<${el.id}>>>)`).join('').split(`<<<${el.id}>>>`).join(el.label || 'the product');
    return hf.generateImage(p, refs, opts);
  }
}

/** One card → one finished picture. choice: { model, params } (resolved here). */
async function drawCard(runId, conceptId, choiceIn, { prompt: override = null, by = null } = {}) {
  const cfg = await getConfig();
  const { rows: [run] } = await db.query('SELECT mode, ticket, target FROM swipe_runs WHERE id = $1', [runId]);
  if (!run) throw Object.assign(new Error('No such run'), { noRetry: true });
  await capCheck(runId, run.mode, cfg);
  const { rows: [c] } = await db.query('SELECT * FROM swipe_concepts WHERE id = $1 AND run_id = $2', [conceptId, runId]);
  if (!c) throw Object.assign(new Error('That card isn’t in this deal'), { status: 404, noRetry: true });
  const choice = await engines.resolveChoice(choiceIn);
  const card = override ? { ...c.card, image_prompt: override } : c.card;
  await patchCard(c.id, { render_status: 'drawing', render_error: null, render_engine: { model: choice.model, name: choice.engine?.name || choice.model, params: choice.params }, ...(override ? { image_prompt: override } : {}) });
  try {
    const ticket = run.ticket || {};
    const look = card.product !== 'none' ? await require('./products').look(ticket.products || [], { elements: !!choice.engine?.info?.elements }) : { refs: [], elements: [], labels: [] };
    const brief = card.use_reference ? await require('./tickets').referenceImages(ticket, { max: 1 }).catch(() => []) : [];
    if (card.kind === 'competitor' && card.competitor?.image_url) {
      const g = await imageAsRef(card.competitor.image_url);
      if (g) brief.unshift({ ...g, from: 'competitor', name: card.competitor.advertiser });
    }
    const looks = await pastLooks(run.target, { max: 2 });
    const max = choice.engine?.info?.max_refs || 14;
    // order matters (the first pictures weigh most): the brief's reference when the card follows it, the sheets, the looks
    const refs = [...brief.slice(0, 2), ...look.refs, ...looks].slice(0, max);
    const { elements } = look;
    const house = await require('./house').houseStyle(run.target);
    const prompt = renderPrompt(card, { lane: ticket.lane || 'Particle', safe: cfg.safe_zones?.['900x1600'], refs, elements, labels: look.labels, house });
    const img = await generate(prompt, refs, choice, { elements, context: `Swipe — ${card.name}` });
    const { rows: [saved] } = await db.query(`INSERT INTO swipe_images (run_id, concept_id, prompt, mime, bytes, source, created_by) VALUES ($1, $2, $3, $4, $5, 'render', $6) RETURNING id`,
      [runId, c.id, prompt, img.mimeType || 'image/jpeg', img.buffer, by]);
    const credits = choice.engine?.credits ?? null;
    await patchCard(c.id, { render_status: 'done', render_id: saved.id, render_at: new Date().toISOString(), render_credits: credits, clean_id: null, map: null, image_id: null, product_ref: look.labels.length ? { labels: look.labels, sheet: look.refs.length > 0, element: elements[0]?.name || null } : null });
    await addCredits(runId, credits);
    return { render_id: saved.id };
  } catch (e) {
    await patchCard(c.id, { render_status: 'failed', render_error: String(e.message).slice(0, 300) });
    throw e;
  }
}

async function imageAsRef(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 500 || buf.length > 3.6 * 1024 * 1024) return null;
    const type = (r.headers.get('content-type') || '').split(';')[0].trim();
    return { base64: buf.toString('base64'), mimeType: ['image/png', 'image/webp', 'image/jpeg'].includes(type) ? type : 'image/png' };
  } catch { return null; }
}
/** The ad a reference / competitor card takes its idea from, as a picture (or null). */
async function ideaImage(card, ticket) {
  if (card.kind === 'competitor' && card.competitor?.image_url) return imageAsRef(card.competitor.image_url);
  if (card.kind === 'reference') { const r = await require('./tickets').referenceImages(ticket, { max: 1 }).catch(() => []); return r[0] ? { base64: r[0].base64, mimeType: r[0].mimeType } : null; }
  return null;
}
const ASPECTS = [['1:1', 1], ['4:5', 0.8], ['3:4', 0.75], ['9:16', 0.5625], ['4:3', 4 / 3], ['16:9', 16 / 9]];
const aspectOf = (w, h) => ASPECTS.reduce((best, a) => (Math.abs(Math.log(a[1] / (w / h))) < Math.abs(Math.log(best[1] / (w / h))) ? a : best))[0];

/**
 * An "our own" card (Tomer, 1 Dec 2026): the designer's ad is copied in Figma, so Higgsfield only makes the new photo —
 * framed like the photo it replaces (that photo is the composition guide) — and Claude puts the copy on the layers.
 * One photo per photo shape (a wide band in 1:1 and a tall one in 9:16 get their own).
 */
async function houseCard(runId, conceptId, choiceIn, { prompt: override = null, by = null } = {}) {
  const cfg = await getConfig();
  const clone = require('./clone');
  const { rows: [run] } = await db.query('SELECT mode, ticket, target FROM swipe_runs WHERE id = $1', [runId]);
  const { rows: [c] } = await db.query('SELECT * FROM swipe_concepts WHERE id = $1 AND run_id = $2', [conceptId, runId]);
  if (!run || !c) throw Object.assign(new Error('That card isn’t in this deal'), { status: 404, noRetry: true });
  const card = override ? { ...c.card, image_prompt: override } : c.card;
  const choice = await engines.resolveChoice(choiceIn);
  await patchCard(c.id, { render_status: 'drawing', render_error: null, render_kind: 'house', render_engine: { model: choice.model, name: choice.engine?.name || choice.model, params: choice.params }, ...(override ? { image_prompt: override } : {}) });
  try {
    const pg = await require('./structure').page(card.house.file_key, run.target?.route?.page_id);
    const sizes = require('./place').pickSizes({ page: pg?.grid?.rows, ticket: run.ticket?.sizes, cfg: cfg.sizes });
    const tpl = await clone.template(card.house.file_key, card.house.section_id, sizes);
    // the photos: one per distinct photo shape
    const images = {};
    const byAspect = {};
    for (const [size, f] of Object.entries(tpl.frames)) {
      if (!f.photo) continue;
      const node = (function find(n) { if (n.id === f.photo.id) return n; for (const k of n.children || []) { const r = find(k); if (r) return r; } return null; })(f.spec);
      const aspect = aspectOf(node?.w || f.w, node?.h || f.h);
      if (byAspect[aspect]) { images[size] = byAspect[aspect]; continue; }
      await capCheck(runId, run.mode, cfg);
      const guide = tpl.refs[f.photo.ref] ? await imageAsRef(tpl.refs[f.photo.ref]) : null;
      // reference / competitor cards: their ad's idea goes into the photo (our ad gives the layout)
      const idea = await ideaImage(card, run.ticket || {});
      const refsFor = [guide, idea].filter(Boolean);
      const words = `${String(card.image_prompt || card.headline).slice(0, 900)}\n\nA photograph for a premium men’s grooming ad.${guide ? ' Image 1 is the photo this one replaces: keep its framing — camera distance, where the people sit in the frame, the empty space and the light direction — with new people and the scene described above.' : ''}${idea ? ` Image ${guide ? 2 : 1} is ${card.kind === 'competitor' ? 'another brand’s ad' : 'the brief’s reference'}: take its scene idea and mood only — never its text, logo, product or people.` : ''} No text, no letters, no logos, no product packaging, no watermark.`;
      const img = await generate(words, refsFor, choice, { context: `Swipe — ${card.name} (photo, ${aspect})`, aspect });
      const { rows: [saved] } = await db.query(`INSERT INTO swipe_images (run_id, concept_id, prompt, mime, bytes, source, created_by) VALUES ($1, $2, $3, $4, $5, 'higgsfield', $6) RETURNING id`,
        [runId, c.id, words, img.mimeType || 'image/jpeg', img.buffer, by]);
      await addCredits(runId, choice.engine?.credits ?? null);
      images[size] = saved.id; byAspect[aspect] = saved.id;
    }
    const { replacements, usd } = await clone.copyFor(card, tpl, { ticket: run.ticket || {} });
    if (usd) await db.query(`UPDATE swipe_runs SET credits = credits || jsonb_build_object('claude_usd', COALESCE((credits->>'claude_usd')::numeric, 0) + $2::numeric) WHERE id = $1`, [runId, Math.round(usd * 1000) / 1000]);
    const first = Object.values(images)[0] || null;
    await patchCard(c.id, { render_status: 'done', render_kind: 'house', house_ready: true, house_sizes: Object.keys(tpl.frames), house_images: images, house_copy: replacements,
      image_id: first, render_at: new Date().toISOString(), render_credits: choice.engine?.credits ?? null });
    return { house: true, images };
  } catch (e) {
    await patchCard(c.id, { render_status: 'failed', render_error: String(e.message).slice(0, 300) });
    throw e;
  }
}

/** The worker job: draw these cards, three at a time. */
async function renderJob({ run_id, concept_ids = [], choice = null, prompt = null, by = null }) {
  const runId = Number(run_id);
  const ids = concept_ids.map(Number).filter(Boolean);
  const resolved = await engines.resolveChoice(choice);
  const each = resolved.engine?.credits;
  await step(runId, `Drawing ${ids.length} card${ids.length === 1 ? '' : 's'} on ${resolved.engine?.name || resolved.model}${each != null ? ` (${each} credits each)` : ''}`);
  let ok = 0;
  for (let i = 0; i < ids.length; i += 3) {
    const part = ids.slice(i, i + 3);
    const res = await Promise.allSettled(part.map(async (id) => {
      const { rows: [k] } = await db.query(`SELECT (card->'house'->>'section_id') AS house FROM swipe_concepts WHERE id = $1`, [id]);
      return k?.house ? houseCard(runId, id, choice, { prompt: ids.length === 1 ? prompt : null, by }) : drawCard(runId, id, choice, { prompt: ids.length === 1 ? prompt : null, by });
    }));
    res.forEach((r) => { if (r.status === 'fulfilled') ok++; else step(runId, `A card couldn’t be drawn: ${r.reason?.message || r.reason}`); });
  }
  await step(runId, `${ok} of ${ids.length} drawn`);
  return { drawn: ok };
}

/** The Background for Figma: the picture with every word and panel taken out. */
async function cleanCard(runId, conceptId, { by = null } = {}) {
  const cfg = await getConfig();
  const { rows: [c] } = await db.query('SELECT * FROM swipe_concepts WHERE id = $1 AND run_id = $2', [conceptId, runId]);
  if (!c?.card.render_id) throw new Error('This card has no picture yet');
  const { rows: [r] } = await db.query('SELECT mime, bytes FROM swipe_images WHERE id = $1', [c.card.render_id]);
  const choice = await engines.resolveChoice(cfg.clean_engine || engines.DEFAULT_CHOICE);
  // 3 minutes at most (Tomer, 1 Dec 2026: one hung Higgsfield job held the whole build for 8 minutes) — a card whose clean
  // background doesn't come back builds from its template instead
  const img = await generate(CLEAN_PROMPT, [{ base64: Buffer.from(r.bytes).toString('base64'), mimeType: r.mime || 'image/jpeg' }], choice, { context: `Swipe — clean plate — ${c.card.name}`, timeoutMs: 3 * 60 * 1000 });
  const { rows: [saved] } = await db.query(`INSERT INTO swipe_images (run_id, concept_id, prompt, mime, bytes, source, created_by) VALUES ($1, $2, $3, $4, $5, 'clean', $6) RETURNING id`,
    [runId, c.id, CLEAN_PROMPT, img.mimeType || 'image/jpeg', img.buffer, by]);
  await patchCard(c.id, { clean_id: saved.id, image_id: saved.id });
  await addCredits(runId, choice.engine?.credits ?? null);
  return { clean_id: saved.id };
}

/** A new scene for a built variation: an edit of its clean plate (same composition, the person's prompt). */
async function newScene(runId, conceptId, prompt, choiceIn, { by = null } = {}) {
  const cfg = await getConfig();
  const { rows: [run] } = await db.query('SELECT mode FROM swipe_runs WHERE id = $1', [runId]);
  await capCheck(runId, run?.mode, cfg);
  const { rows: [c] } = await db.query('SELECT * FROM swipe_concepts WHERE id = $1 AND run_id = $2', [conceptId, runId]);
  if (!c) throw Object.assign(new Error('That variation isn’t in this run'), { status: 404, noRetry: true });
  const base = c.card.clean_id || c.card.image_id;
  const { rows: [r] } = base ? await db.query('SELECT mime, bytes FROM swipe_images WHERE id = $1', [base]) : { rows: [] };
  const choice = await engines.resolveChoice(choiceIn);
  const words = `${String(prompt).slice(0, 900)}\n\nThis is the background of an ad: no text, no letters, no logos, no buttons or panels. Keep the product and its label exactly as they are${r ? ', and keep the composition and the free space where the copy sits' : ''}. Vertical 9:16.`;
  const img = await generate(words, r ? [{ base64: Buffer.from(r.bytes).toString('base64'), mimeType: r.mime || 'image/jpeg' }] : [], choice, { context: `Swipe — new scene — ${c.card.name}` });
  const { rows: [saved] } = await db.query(`INSERT INTO swipe_images (run_id, concept_id, prompt, mime, bytes, source, created_by) VALUES ($1, $2, $3, $4, $5, 'higgsfield', $6) RETURNING id`,
    [runId, c.id, prompt, img.mimeType || 'image/jpeg', img.buffer, by]);
  await patchCard(c.id, { image_id: saved.id, image_prompt: prompt, image_at: new Date().toISOString(), ...(c.card.clean_id ? { clean_id: saved.id } : {}) });
  await addCredits(runId, choice.engine?.credits ?? null);
  return { image_id: saved.id };
}

module.exports = { renderPrompt, CLEAN_PROMPT, pastLooks, drawCard, houseCard, renderJob, cleanCard, newScene, BRAND, aspectOf, generate };
