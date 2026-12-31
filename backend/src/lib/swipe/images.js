/**
 * SWIPE 🃏 — scene images for a variation (Tomer, 30 Nov 2026: "regenerate an image for a variation with a prompt, and it
 * replaces inside Figma too"). The picked Higgsfield engine (Nano Banana Pro by default, ~2 credits), one 9:16 image per variation
 * — the frames FILL-crop it to 1:1 and 4:5. No text, logos or product labels in the image: all copy stays live Figma text,
 * the product is the real cutout (spec §8). Images are kept in swipe_images; the plugin fetches them through the bridge.
 */
const db = require('../../db');
const { getConfig } = require('./config');

const RULES = 'Photographic ad background for a men’s grooming brand. No text, no letters, no logos, no labels, no watermarks, no product packaging. Leave calm space for a headline. Natural light, premium, high contrast.';

/** The prompt Higgsfield gets: the scene + the house rules. (pure) */
function fullPrompt(scene) { return `${String(scene || '').trim().slice(0, 1200)}\n\n${RULES}`; }

async function countForRun(runId) {
  const { rows: [r] } = await db.query(`SELECT COUNT(*)::int AS n FROM swipe_images WHERE run_id = $1 AND source = 'higgsfield'`, [runId]);
  return r.n;
}

/** Generate one image for a concept and make it the variation's image. Returns { image_id }. */
async function generateFor(runId, conceptId, prompt, { by = null, choice = null } = {}) {
  const cfg = await getConfig();
  const { rows: [run] } = await db.query('SELECT mode FROM swipe_runs WHERE id = $1', [runId]);
  const cap = run?.mode === 'on_air' ? cfg.caps.higgsfield_per_run : cfg.caps.rehearsal_higgsfield_per_run;
  if (await countForRun(runId) >= cap) throw Object.assign(new Error(`This run has used its ${cap} images (Swipe → Backpanel → Access & limits)`), { status: 429, noRetry: true });
  const { rows: [c] } = await db.query('SELECT * FROM swipe_concepts WHERE id = $1 AND run_id = $2', [conceptId, runId]);
  if (!c) throw Object.assign(new Error('That variation isn’t in this run'), { status: 404, noRetry: true });
  const scene = String(prompt || c.card.image_prompt || c.card.headline).trim();
  const higgsfield = require('../higgsfield');
  let refs = [];
  if (c.card.use_reference) {
    const { rows: [r] } = await db.query('SELECT ticket FROM swipe_runs WHERE id = $1', [runId]);
    refs = await require('./tickets').referenceImages(r?.ticket || {}, { max: 2 }).catch(() => []);
  }
  // the engine the person picked (Backpanel default, or the regenerate picker) — Nano Banana Pro when none
  const pick = await require('./engines').resolveChoice(choice || cfg.engine);
  const img = await higgsfield.generateImage(fullPrompt(scene) + (refs.length ? '\nFollow the attached reference for composition and mood only — do not copy its text, logos or product.' : ''), refs,
    { aspect: '9:16', feature: 'swipe.picture', credits: pick.engine?.credits, context: `Swipe — ${c.card.name}`, model: pick.model, params: pick.params, refRole: pick.engine?.info?.ref_role, maxRefs: pick.engine?.info?.max_refs });
  const { rows: [saved] } = await db.query('INSERT INTO swipe_images (run_id, concept_id, prompt, mime, bytes, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
    [runId, conceptId, scene, img.mimeType || 'image/jpeg', img.buffer, by]);
  const card = { ...c.card, image_prompt: scene, image_id: saved.id, image_at: new Date().toISOString() };
  await db.query('UPDATE swipe_concepts SET card = $2 WHERE id = $1', [conceptId, JSON.stringify(card)]);
  return { image_id: saved.id };
}

async function bytes(id) {
  const { rows: [r] } = await db.query('SELECT mime, bytes, run_id FROM swipe_images WHERE id = $1', [Number(id)]);
  return r || null;
}

module.exports = { fullPrompt, generateFor, bytes, countForRun, RULES };
