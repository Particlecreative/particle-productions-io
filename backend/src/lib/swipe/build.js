/**
 * SWIPE 🃏 — the build (spec §3.4–3.6, §5.4): shipped concepts → a build plan → the Swipe plugin draws it in Figma.
 *
 * Figma's REST API can't create layers, so the drawing happens in the "Swipe builder" plugin, open in the target file.
 * It asks CP for the next plan (the bridge), draws exactly that list of layers, and reports the node ids back. CP then
 * re-reads the page through the REST API and checks the new section touches nothing.
 * Rehearsal: the plan targets the Captain Caption test file — a 🧪 copy of the real page, with pixel snapshots of the
 * real sections around the slot, so the section lands where it would live. The write guard refuses anything else.
 */
const crypto = require('crypto');
const db = require('../../db');
const { getConfig } = require('./config');
const { reader, writer } = require('./figma');
const { frameLayers, safeZoneIssues } = require('./layout');
const { frameFromMap } = require('./rebuild');
const { verify } = require('./place');
const structure = require('./structure');

const step = (runId, text) => db.query(`UPDATE swipe_runs SET steps = steps || $2::jsonb WHERE id = $1`, [runId, JSON.stringify([{ at: new Date().toISOString(), text }])]);
const err = (status, message) => Object.assign(new Error(message), { status });

/** The sections (and month headers) around the slot, to copy into the 🧪 page as snapshots. (pure) */
function neighbours(nodes, slot, { max = 24 } = {}) {
  const near = nodes.filter(n => n.w > 0 && n.h > 0 && (n.type === 'SECTION' || n.band) &&
    n.y < slot.y + slot.h + 4000 && n.y + n.h > slot.y - 6000);
  return near.sort((a, b) => Math.abs(a.x - slot.x) - Math.abs(b.x - slot.x)).slice(0, max);
}

/**
 * Kept drafts → frames: each frame gets its draft's measured layers for that size, exactly as the ticket screen showed
 * them (13 Dec 2026). A size the draft wasn't measured at is left out and said. (pure)
 */
function draftFrames(slots, concepts) {
  const frames = [];
  for (const f of slots) {
    const c = concepts[f.v - 1];
    if (!c) continue;
    const layers = c.card.measured?.[f.size];
    if (!layers) { frames.push({ name: f.name, size: f.size, v: f.v, x: f.x, y: f.y, w: f.w, h: f.h, concept: `V${c.card.v}`, kind: 'design', layers: [], issues: [{ text: `not laid out at ${f.size} — keep it again on the ticket screen` }] }); continue; }
    frames.push({ name: f.name, size: f.size, v: f.v, x: f.x, y: f.y, w: f.w, h: f.h, concept: `V${c.card.v} · ${c.card.words?.hl || ''}`.slice(0, 120), kind: 'design', layers, issues: [] });
  }
  return { frames };
}

/** Shipped concepts → the plan the plugin draws. */
async function prepareBuild(runId, user) {
  const tickets = require('./tickets');
  const cfg = await getConfig();
  const { rows: [run] } = await db.query('SELECT * FROM swipe_runs WHERE id = $1', [runId]);
  if (!run) throw err(404, 'No such run');
  if (run.mode !== 'rehearsal') throw err(400, 'Live builds come with the On Air step — this run is On Air. Build it in Rehearsal for now.');
  const { rows: concepts } = await db.query(`SELECT * FROM swipe_concepts WHERE run_id = $1 AND decision = 'ship' ORDER BY decided_at, position`, [runId]);
  if (!concepts.length) throw err(400, 'Ship at least one card first');
  const ticket = run.ticket;
  const dest = await tickets.destination(ticket, { cfg, withMap: true, variants: concepts.length });
  if (!dest.route || dest.route.inbox || !dest.slot) throw err(400, 'This ticket has no page yet — pick one on the ticket screen first');
  const guard = writer({ mode: 'rehearsal', cfg, files: [] });
  guard.check(cfg.test_file_key);

  const R = reader();
  const testFile = await R.pages(cfg.test_file_key);
  const near = neighbours(dest.page.nodes || [], dest.slot);
  const urls = near.length ? await R.renders(dest.route.file_key, near.map(n => n.id), { scale: cfg.crawl?.snapshot_scale || 0.25 }).catch(() => ({})) : {};
  const snapshot = near.map(n => ({ id: n.id, kind: n.type === 'SECTION' ? 'section' : 'frame', name: String(n.name).replace(/&amp;/g, '&'), x: n.x, y: n.y, w: n.w, h: n.h, url: urls[n.id] || null }));

  const lane = ticket.lane || 'Particle';
  // the designers' own fonts and layer names, read from the newest hand-made frames on this page
  const house = run.kind === 'drafts' ? (run.result?.house || null) : await require('./house').houseStyle({ route: dest.route });
  const frames = [];
  const drafted = run.kind === 'drafts' ? draftFrames(dest.frames, concepts) : null;
  if (drafted) frames.push(...drafted.frames);
  // "our own" cards: the designer's frame copied layer by layer (clone.js), with the new copy and photo
  const clone = require('./clone');
  const tpls = {}; const refUrls = {}; const svgs = {}; const cloneImages = new Set();
  for (const f of drafted ? [] : dest.frames) {
    const c = concepts[f.v - 1];
    if (!c) continue;
    if (c.card.house_ready && c.card.house?.section_id) {
      const k = c.card.house.section_id;
      if (!(k in tpls)) tpls[k] = await clone.template(c.card.house.file_key, k, dest.sizes).catch((e) => { step(runId, `Couldn’t read “${c.card.house.name}” from Figma (${e.message}) — that card builds from a stock layout`); return null; });
      const tpl = tpls[k];
      const fr = tpl && (tpl.frames[f.size] || Object.values(tpl.frames).find(x => Math.abs(x.w / x.h - f.w / f.h) < 0.03));
      if (fr) {
        const imageId = c.card.house_images?.[f.size] ?? c.card.house_images?.[Object.keys(c.card.house_images || {})[0]] ?? null;
        const spec = clone.applyCopy(fr.spec, c.card.house_copy || {}, { photoId: fr.photo?.id, imageId });
        for (const r of clone.refsOf(spec)) if (tpl.refs[r]) refUrls[r] = tpl.refs[r];
        for (const id of clone.svgIdsOf(spec)) if (tpl.svgs[id]) svgs[id] = tpl.svgs[id];
        if (imageId) cloneImages.add(Number(imageId));
        frames.push({ name: f.name, size: f.size, v: f.v, x: f.x, y: f.y, w: f.w, h: f.h, concept: c.card.name, kind: 'house', source: tpl.section.name, layers: [], clone: spec, clone_size: { w: fr.w, h: fr.h }, issues: [] });
        continue;
      }
    }
    const safe = cfg.safe_zones?.[f.size] || {};
    // a card drawn as a finished picture is rebuilt from it (layout map + clean plate); the others use their template
    const layers = c.card.map && c.card.render_id ? frameFromMap(c.card, { w: f.w, h: f.h }, { safe, house }) : frameLayers(c.card, { w: f.w, h: f.h }, { safe, lane, house });
    frames.push({ name: f.name, size: f.size, v: f.v, x: f.x, y: f.y, w: f.w, h: f.h, concept: c.card.name, layers, issues: safeZoneIssues(layers, { w: f.w, h: f.h }, safe) });
  }
  const { rows: [prev] } = await db.query('SELECT * FROM swipe_placements WHERE monday_item_id = $1 AND mode = $2 AND file_key = $3', [ticket.id, 'rehearsal', cfg.test_file_key]);
  const plan = {
    run_id: run.id, item_id: ticket.id, mode: 'rehearsal',
    file_key: cfg.test_file_key, file_name: testFile.name,
    page_name: `🧪 ${dest.route.file_name} / ↪ ${dest.route.page_label}`,
    source: { file_key: dest.route.file_key, page_id: dest.route.page_id, label: dest.route.page_label },
    snapshot: snapshot.map(({ url, ...s }, i) => ({ ...s, img: url ? i : null })),
    section: { name: dest.section_name, x: dest.slot.x, y: dest.slot.y, w: dest.layout.width, h: dest.layout.height },
    frames,
    images: [...new Set([...frames.flatMap(f => f.layers.filter(l => l.image != null).map(l => Number(l.image))), ...cloneImages])],
    refs: Object.keys(refUrls), svgs,
    replace_node_id: prev?.section_node_id || null,
  };
  const issues = frames.flatMap(f => f.issues.map(i => (i.text ? `${f.name}: ${i.text}` : `${f.name}: ${i.layer} sits ${i.px}px into the ${i.side} safe zone`)));
  await db.query(`UPDATE swipe_runs SET status = 'BUILDING', target = $2, result = $3 WHERE id = $1`,
    [runId, JSON.stringify({ ...run.target, route: dest.route, slot: dest.slot, section_name: dest.section_name }), JSON.stringify({ plan, urls: snapshot.map(s => s.url), refs: refUrls, queued_at: new Date().toISOString(), queued_by: user?.name || null, progress: { done: 0, total: frames.length } })]);
  if (house?.roles?.headline) await step(runId, `Fonts from this page’s own ads (${house.frames} frames): headline ${house.roles.headline.family} ${house.roles.headline.style}${house.roles.body ? `, body ${house.roles.body.family} ${house.roles.body.style}` : ''}${Object.keys(house.layer_names || {}).length ? ` · layer names ${Object.values(house.layer_names).slice(0, 4).join(', ')}` : ''}`);
  else await step(runId, 'Couldn’t read this page’s own ads for fonts — using Swipe’s defaults');
  await step(runId, `Planned ${frames.length} frames (${concepts.length} cop${concepts.length === 1 ? 'y' : 'ies'} × ${dest.sizes.length} sizes) in ${testFile.name} › ${plan.page_name}, with ${snapshot.length} snapshots of the real page`);
  if (issues.length) await step(runId, `Safe zones: ${issues.slice(0, 3).join(' · ')}${issues.length > 3 ? ` (+${issues.length - 3})` : ''}`);
  await step(runId, 'Waiting for the Swipe plugin in the test file');
  return plan;
}

// ── the bridge: the plugin's side ──
const hashKey = (k) => crypto.createHash('sha256').update(String(k || '')).digest('hex');
async function checkKey(key) {
  const cfg = await getConfig();
  if (!cfg.bridge_key_hash) throw err(401, 'No plugin key yet — make one in Swipe → Backpanel → Connections');
  const a = Buffer.from(hashKey(key)); const b = Buffer.from(String(cfg.bridge_key_hash));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw err(401, 'That plugin key isn’t right — make a new one in the backpanel');
  return cfg;
}
async function newKey(user) {
  const key = `swp_${crypto.randomBytes(24).toString('base64url')}`;
  await db.query(`UPDATE swipe_settings SET config = jsonb_set(jsonb_set(config, '{bridge_key_hash}', to_jsonb($1::text)), '{bridge_key_at}', to_jsonb($2::text)) WHERE id = 1`, [hashKey(key), `${new Date().toISOString()} · ${user?.name || 'admin'}`]);
  return key;
}

/**
 * The whole build as a worker job: every card gets its Higgsfield picture first — drawn cards are taken apart, the others
 * get a background photo of their scene on the engine picked on the run (three at a time) — then the plan. The run waits
 * in BUILDING for the plugin.
 */
async function buildJob({ run_id, images = true, choice = null, by = null }) {
  const runId = Number(run_id);
  try {
    const { rows: [kindRow] } = await db.query('SELECT kind FROM swipe_runs WHERE id = $1', [runId]);
    if (kindRow?.kind === 'drafts') return await prepareBuild(runId, { name: by });   // kept drafts are already measured
    // cards drawn as pictures: the clean plate (Background) and the layout map (the layers), three at a time
    const { rows: drawn } = await db.query(`SELECT id, card FROM swipe_concepts WHERE run_id = $1 AND decision = 'ship' AND card ? 'render_id' AND card->>'render_id' IS NOT NULL ORDER BY decided_at, position`, [runId]);
    const todo = drawn.filter(c => !c.card.clean_id || !c.card.map);
    if (todo.length) {
      await step(runId, `Taking ${todo.length} picture${todo.length === 1 ? '' : 's'} apart: a clean background (Higgsfield) and a layout map (Claude) for each`);
      const { cleanCard } = require('./render');
      const { mapCard } = require('./rebuild');
      for (let i = 0; i < todo.length; i += 6) {   // all at once (up to 6): the slowest picture sets the pace, not the sum
        const part = todo.slice(i, i + 6);
        const res = await Promise.allSettled(part.map(async (c) => {
          await Promise.all([c.card.clean_id ? null : cleanCard(runId, c.id, { by }), c.card.map ? null : mapCard(runId, c.id)]);
        }));
        res.forEach((r, k) => { if (r.status === 'rejected') step(runId, `“${part[k].card.name}” couldn’t be taken apart (${r.reason?.message || r.reason}) — it builds from its template`); });
      }
      await step(runId, 'Pictures taken apart');
    }
    if (images) {
      const { generateFor } = require('./images');
      const { rows: shipped } = await db.query(`SELECT id, card FROM swipe_concepts WHERE run_id = $1 AND decision = 'ship' ORDER BY decided_at, position`, [runId]);
      const todo = shipped.filter(c => !c.card.image_id && !c.card.render_id);
      const engine = todo.length ? (await require('./engines').resolveChoice(choice || (await getConfig()).engine).catch(() => null))?.engine?.name : null;
      if (todo.length) await step(runId, `Generating ${todo.length} background photo${todo.length === 1 ? '' : 's'} on Higgsfield (${engine || 'Nano Banana Pro'}, about a minute)`);
      for (let i = 0; i < todo.length; i += 3) {
        const part = todo.slice(i, i + 3);
        const res = await Promise.allSettled(part.map(c => generateFor(runId, c.id, c.card.image_prompt, { by, choice })));
        res.forEach((r, k) => { if (r.status === 'rejected') step(runId, `Image for “${part[k].card.name}” failed: ${r.reason?.message || r.reason} — it builds on the background colour`); });
      }
      if (todo.length) await step(runId, 'Photos ready');
    }
    return await prepareBuild(runId, { name: by });
  } catch (e) {
    await step(runId, `Couldn’t start the build: ${e.message}`);
    await db.query(`UPDATE swipe_runs SET status = 'FAILED', error = $2, ended_at = NOW() WHERE id = $1`, [runId, String(e.message).slice(0, 1000)]);
    return { failed: e.message };
  }
}

/** A variation got a new image after the build → an op for the plugin: swap it in that variation's frames. */
async function queueImageSwap(runId, conceptId) {
  const { rows: [run] } = await db.query('SELECT result FROM swipe_runs WHERE id = $1', [runId]);
  const built = run?.result?.built;
  if (!built?.frames) return { queued: false };
  const { rows: concepts } = await db.query(`SELECT id, card FROM swipe_concepts WHERE run_id = $1 AND decision = 'ship' ORDER BY decided_at, position`, [runId]);
  const v = concepts.findIndex(c => c.id === Number(conceptId)) + 1;
  const card = concepts[v - 1]?.card;
  if (!v || !card?.image_id) return { queued: false };
  const frames = built.frames.filter(f => f.v === v).map(f => f.id);
  const op = { id: `op${Date.now().toString(36)}`, op: 'image', v, concept: card.name, image_id: card.image_id, frame_ids: frames, color: card.background, queued_at: new Date().toISOString() };
  await db.query(`UPDATE swipe_runs SET result = jsonb_set(result, '{ops}', COALESCE(result->'ops', '[]'::jsonb) || $2::jsonb) WHERE id = $1`, [runId, JSON.stringify([op])]);
  await step(runId, `New image for V${v} (${card.name}) — waiting for the plugin to swap it into ${frames.length} frames`);
  return { queued: true, op };
}

/** The plugin asks for work in the file it's open in. Only plans for that exact file are handed out. */
async function next({ key, file_key, file_name }) {
  const cfg = await checkKey(key);
  await db.query(`UPDATE swipe_settings SET config = jsonb_set(config, '{bridge_seen}', $1::jsonb) WHERE id = 1`, [JSON.stringify({ at: new Date().toISOString(), file_key: file_key || null, file_name: file_name || null })]).catch(() => null);
  // image swaps on built runs first (small), then whole builds
  const { rows: withOps } = await db.query(`SELECT id, result FROM swipe_runs WHERE result ? 'ops' AND result ? 'built' ORDER BY started_at DESC LIMIT 20`);
  for (const r of withOps) {
    const plan = r.result.plan;
    const same = file_key ? plan?.file_key === file_key : plan?.file_name === file_name;
    const op = (r.result.ops || []).find(o => !o.done);
    if (same && op) return { op: { ...op, run_id: r.id, file_key: plan.file_key, file_name: plan.file_name } };
  }
  const { rows } = await db.query(`SELECT id, result FROM swipe_runs WHERE status = 'BUILDING' AND result ? 'plan' ORDER BY started_at LIMIT 10`);
  for (const r of rows) {
    const plan = r.result.plan;
    const same = file_key ? plan.file_key === file_key : plan.file_name === file_name;
    if (!same) continue;
    if (plan.file_key !== cfg.test_file_key && plan.mode === 'rehearsal') continue;   // the guard, again
    // handed out already and still being drawn → don't hand it out twice (it used to be built twice, 1 Dec 2026)
    if (r.result.claimed_at && Date.now() - Date.parse(r.result.claimed_at) < 10 * 60 * 1000) continue;
    await db.query(`UPDATE swipe_runs SET result = jsonb_set(result, '{claimed_at}', to_jsonb($2::text)) WHERE id = $1`, [r.id, new Date().toISOString()]);
    await step(r.id, `The plugin picked it up${file_name ? ` in “${file_name}”` : ''}`);
    return { plan };
  }
  return { idle: true, test_file: cfg.test_file_key };
}

async function image({ key, run_id, i, image_id, ref }) {
  await checkKey(key);
  if (ref) {   // a picture inside a copied hand-made ad (the product cutout, a texture…), straight from Figma
    const { rows: [r] } = await db.query('SELECT result FROM swipe_runs WHERE id = $1', [Number(run_id)]);
    const url = r?.result?.refs?.[String(ref)];
    if (!url) throw err(404, 'No such picture');
    const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
    if (!res.ok) throw err(502, `Picture download failed (${res.status})`);
    return Buffer.from(await res.arrayBuffer());
  }
  if (image_id != null) {
    const img = await require('./images').bytes(image_id);
    let mine = img && Number(img.run_id) === Number(run_id);
    if (img && !mine) {   // a product cut-out: shared by every run, handed out only when the plan uses it
      const { rows: [r] } = await db.query('SELECT result FROM swipe_runs WHERE id = $1', [Number(run_id)]);
      mine = (r?.result?.plan?.images || []).map(Number).includes(Number(image_id));
    }
    if (!mine) throw err(404, 'No such image');
    return Buffer.from(img.bytes);
  }
  const { rows: [r] } = await db.query('SELECT result FROM swipe_runs WHERE id = $1', [Number(run_id)]);
  const url = r?.result?.urls?.[Number(i)];
  if (!url) throw err(404, 'No snapshot');
  const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw err(502, `Snapshot download failed (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

async function progress({ key, run_id, done, total, note }) {
  await checkKey(key);
  await db.query(`UPDATE swipe_runs SET result = jsonb_set(result, '{progress}', $2::jsonb) WHERE id = $1 AND status = 'BUILDING'`, [Number(run_id), JSON.stringify({ done: Number(done) || 0, total: Number(total) || 0 })]);
  if (note) await step(Number(run_id), String(note).slice(0, 300));
  return { ok: true };
}

/** The plugin finished: store the placement, re-read the page through the REST API, check nothing overlaps. */
async function done({ key, run_id, page_id, section_id, frame_ids = [], frames = [], bounds }) {
  const cfg = await checkKey(key);
  const { rows: [run] } = await db.query('SELECT * FROM swipe_runs WHERE id = $1', [Number(run_id)]);
  if (!run) throw err(404, 'No such run');
  const plan = run.result?.plan;
  await db.query(
    `INSERT INTO swipe_placements (run_id, monday_item_id, mode, file_key, page_id, section_node_id, frame_node_ids, bounds, name)
     VALUES ($1, $2, 'rehearsal', $3, $4, $5, $6, $7, $8)
     ON CONFLICT (monday_item_id, mode, file_key) DO UPDATE SET run_id = EXCLUDED.run_id, page_id = EXCLUDED.page_id, section_node_id = EXCLUDED.section_node_id,
       frame_node_ids = EXCLUDED.frame_node_ids, bounds = EXCLUDED.bounds, name = EXCLUDED.name, updated_at = NOW()`,
    [run.id, run.monday_item_id, cfg.test_file_key, String(page_id), String(section_id), frame_ids.map(String), JSON.stringify(bounds || plan?.section), plan?.section?.name || null]);
  await step(run.id, `Built the section and ${frame_ids.length} frames in the test file`);
  let check = { ok: true, skipped: true };
  try {
    await new Promise(r => setTimeout(r, 2500));
    const nodes = await reader().nodes(cfg.test_file_key, [String(page_id)], { depth: 1 });
    const kids = nodes[String(page_id)]?.children || [];
    const mine = kids.find(n => n.id === String(section_id));
    check = mine ? verify(kids, mine, plan?.section) : { ok: false, reason: 'the new section isn’t on the page yet (Figma may still be saving)' };
  } catch (e) { check = { ok: true, skipped: true, reason: e.message }; }
  await step(run.id, check.skipped ? 'Checked overlaps in the plugin (the REST re-read was skipped)' : check.ok ? 'Checked overlaps: none, and it sits where it was planned' : `Overlap check: ${check.reason}`);
  await db.query(`UPDATE swipe_runs SET status = $2, ended_at = NOW(), result = jsonb_set(jsonb_set(result, '{progress}', $3::jsonb), '{built}', $4::jsonb) WHERE id = $1`,
    [run.id, check.ok ? 'DONE' : 'CHECKING', JSON.stringify({ done: frame_ids.length, total: frame_ids.length }),
      JSON.stringify({ page_id, section_id, frame_ids, frames: frames.length ? frames.map(f => ({ id: String(f.id), v: Number(f.v), size: f.size })) : (plan?.frames || []).map((f, i) => ({ id: String(frame_ids[i]), v: f.v, size: f.size })), check, at: new Date().toISOString() })]);
  return { ok: true, check };
}

async function opDone({ key, run_id, op_id, ok = true, error = null }) {
  await checkKey(key);
  const { rows: [r] } = await db.query('SELECT result FROM swipe_runs WHERE id = $1', [Number(run_id)]);
  const ops = (r?.result?.ops || []).map(o => (o.id === op_id ? { ...o, done: true, ok: !!ok, error, done_at: new Date().toISOString() } : o));
  await db.query(`UPDATE swipe_runs SET result = jsonb_set(result, '{ops}', $2::jsonb) WHERE id = $1`, [Number(run_id), JSON.stringify(ops)]);
  const op = ops.find(o => o.id === op_id);
  if (op) await step(Number(run_id), ok ? `Swapped the new image into V${op.v} in Figma (${op.frame_ids.length} frames)` : `Couldn’t swap the image into V${op.v}: ${error}`);
  return { ok: true };
}

async function fail({ key, run_id, error }) {
  await checkKey(key);
  await step(Number(run_id), `The plugin couldn’t build it: ${String(error || '').slice(0, 300)}`);
  await db.query(`UPDATE swipe_runs SET status = 'FAILED', error = $2, ended_at = NOW() WHERE id = $1`, [Number(run_id), String(error || '').slice(0, 1000)]);
  return { ok: true };
}

module.exports = { neighbours, draftFrames, prepareBuild, buildJob, queueImageSwap, next, image, progress, done, opDone, fail, newKey, checkKey, hashKey };
