/**
 * Captain Caption — the video pipeline (one job = one trigger on one Monday task or one pasted link).
 *
 *   Monday task (brief + scope) → Frame.io folder → deliverables (version × size, master first) → newest round of each
 *   → skip what's already been checked → Gemini watches + listens → issues with exact frames → Frame.io comments
 *   (only where the posting switch allows) → one Monday summary update.
 *
 * Cut-downs (9x16 / 4x5 made from the approved 16x9 master) are compared with the master's on-screen copy.
 */
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const db = require('../../db');
const { getConfig, BOARDS } = require('./config');
const { inScope } = require('./scope');
const frameio = require('./frameio');
const figma = require('./figma');
const monday = require('./monday');
const { loadBrain, brainText } = require('./brain');
const gemini = require('./engines/gemini');
const { logEvent } = require('./log');
const { enqueue } = require('./queue');
const { insertCheck, updateCheck, lastCheckOf, insertIssue, setIssueComment, approvedTextFor, saidBefore } = require('./store');
const { changedPart, shortNote } = require('./changed');
const L = require('./labels');
const { frameioMatcher } = require('./dedupe');
const { brandOf, laneOf } = require('./brand');
const { matchVideo } = require('./briefMatch');
const EP = require('./endPunct');   // end punctuation — the house rule, judged by code (17 Nov 2026)
const { briefRawOf, BRIEF_SPIRIT } = require('./briefed');
const prices = require('./prices');   // prices vs the price sheet — code, no AI cost (13 Dec 2026)
const { pingPrices, priceComment } = require('./priceNotes');
const Frames = require('./frames');   // the second look at stills: missing spaces, captions over the product; product names (31 Dec 2026)

const PREFIX = monday.PREFIX;
const PROMPT = fs.readFileSync(path.join(__dirname, 'prompts', 'qc-video.txt'), 'utf8');
const sh = (cmd, args) => new Promise((resolve, reject) => execFile(cmd, args, { maxBuffer: 1 << 24 }, (e, out) => (e ? reject(e) : resolve(out))));

// ── posting switch ───────────────────────────────────────────────────────────
function postingFor(cfg, { frameioFolderId = null, figmaFileKey = null, itemId = null }) {
  const p = cfg.posting || {};
  if (p.mode === 'live') return { mode: 'live', comments: true, monday: !!itemId };
  if (p.mode === 'test') {
    const comments = frameioFolderId ? (p.test_frameio_folders || []).includes(frameioFolderId)
      : figmaFileKey ? (p.test_figma_files || []).includes(figmaFileKey) : false;
    return { mode: 'test', comments, monday: !!itemId && (p.test_monday_items || []).map(String).includes(String(itemId)) };
  }
  return { mode: 'off', comments: false, monday: false };
}

// ── prompt pieces ────────────────────────────────────────────────────────────
function briefBlock(item) {
  if (!item) return 'No Monday brief for this check — skip every comparison with a brief or script.';
  const hooks = monday.hookVariations(item);
  const script = item.brief.script || '';
  const lines = ['Approved brief for this task (from Monday):', `Task: ${item.name}`];
  const productName = [item.campaign, item.product].find(p => p && !['-', 'Multiple Products', 'Not a Product Task', 'Test Product'].includes(p));
  if (productName) lines.push(`Product: ${productName} — packaging, labels, text and voiceover must show this current product name.`);
  if (hooks.length) lines.push(`Hook variation(s): ${hooks.map((h, i) => `${i + 1}. ${h}`).join('  ')}`);
  if (item.brief.versions_needed > 1) lines.push(`(The brief asked for ${item.brief.versions_needed} versions, so this video may open with a different hook. If its opening is about something else than all of the listed hooks — not just worded differently — report that ONCE as type "script_mismatch", severity "check".)`);
  if (script) lines.push(`Script (the story, message and facts the video should carry — the editor may reword, shorten, reorder and adapt dialogue):\n${script}`);
  lines.push(BRIEF_SPIRIT);
  return lines.join('\n');
}

function referenceBlock(master) {
  if (!master) return '';
  const copy = (master.on_screen_text || []).map(t => t.text).filter(Boolean).join(' | ');
  return `This video is a CUT-DOWN of the master "${master.label}" (round ${master.round}). The master's on-screen copy was:\n${copy}\nReport any wording difference from the master as type "size_mismatch", severity "check" (different line breaks or layout don't matter; a changed, missing or added word does).`;
}

function buildPrompt({ brain, item, master, brand = null }) {
  const b = brand || brandOf({ brand: item?.brand, itemName: item?.name, product: item?.product });
  return PROMPT.replaceAll('{{BRAND_ABOUT}}', b.about).replaceAll('{{BRAND}}', b.name).replace('{{END_PUNCT}}', () => EP.PROMPT_RULE)
    .replace('{{BRAIN}}', brainText(brain)).replace('{{BRIEF}}', briefBlock(item)).replace('{{REFERENCE}}', referenceBlock(master));
}

// ── comment wording ──────────────────────────────────────────────────────────
// A correction shows only the words that change (changed.js); { full: true } gives the whole lines, as comments read
// before 23 Nov 2026 — used to recognise those earlier comments on a re-run, so nothing is posted twice.
// comparisons ("differs from the brief / the master") keep both whole lines: they're not a word to fix
const WHOLE_LINES = new Set(['price', 'script_mismatch', 'vo_script_mismatch', 'size_mismatch', 'brief_mismatch', 'brief_missing', 'vo_order', 'vo_unclear', 'vo_pronunciation']);
function commentText(issue, { full = false } = {}) {
  const q = (s) => `"${String(s ?? '').trim()}"`;
  if (issue?.type === 'spacing') return `${PREFIX} missing space between words: ${q(issue.found)} → ${q(issue.fix)}${issue.severity === 'check' ? ' (please check)' : ''}${issue.note ? `. ${issue.note}` : ''}`;
  if (issue?.type === 'covers_product') return `${PREFIX} the caption covers the product${issue.found ? ` (${q(issue.found)})` : ''} — move it so the label stays visible${issue.severity === 'check' ? ' (please check)' : ''}${issue.note ? `. ${issue.note}` : ''}`;
  if (!full && issue?.note) issue = { ...issue, note: shortNote(issue.note) };
  if (!full && !WHOLE_LINES.has(issue?.type) && issue?.found && issue?.fix) {
    const c = changedPart(issue.found, issue.fix);
    if (c.shortened) issue = { ...issue, found: c.found, fix: c.fix };
  }
  if (issue.type === 'script_mismatch' || issue.type === 'vo_script_mismatch') return `${PREFIX} please check — differs from the brief: ${q(issue.found)} (brief: ${q(issue.fix)})${issue.note ? ` · ${issue.note}` : ''}`;
  if (issue.type === 'vo_order') return `${PREFIX} please check — sentence order differs from the script${issue.note ? `: ${issue.note}` : ''}`;
  if (issue.type === 'size_mismatch') return `${PREFIX} please check — copy differs from the master: ${q(issue.found)} (master: ${q(issue.fix)})`;
  if (issue.type === 'brief_mismatch') return `${PREFIX} please check — ${issue.note || 'a fact differs from the approved brief'}. Here: ${q(issue.found)} · brief: ${q(issue.fix)}`;
  if (issue.type === 'brief_missing') return `${PREFIX} please check — ${issue.note || 'a line from the approved brief is missing'}: ${q(issue.fix)}`;
  if (issue.type === 'vo_unclear') return `${PREFIX} voiceover: ${issue.note || q(issue.found)}`;
  if (issue.type === 'vo_pronunciation') return `${PREFIX} voiceover mispronounces ${q(issue.fix || issue.found)}${issue.note ? ` — should sound like ${issue.note}` : ''} (please check)`;
  if (issue.type === 'label_mismatch') return `${PREFIX} packaging/label shows ${q(issue.found)} — should be ${q(issue.fix)}${issue.note ? ` · ${issue.note}` : ''}`;
  if (issue.type === 'claim') return `${PREFIX} please check the claim ${q(issue.found)}${issue.fix ? ` → ${q(issue.fix)}` : ''}${issue.note ? ` · ${issue.note}` : ''}`;
  if (issue.type === 'price') return priceComment(issue);
  if (issue.type === 'caption_vs_voiceover') return `${PREFIX} caption ${q(issue.found)} doesn't match the voice — says ${q(issue.fix)}`;
  const head = issue.type?.startsWith('vo_') ? `${PREFIX} voiceover says ${q(issue.found)} → ${q(issue.fix)}` : `${PREFIX} ${q(issue.found)} → ${q(issue.fix)}`;
  return issue.severity === 'check' ? `${head} (please check${issue.note ? `: ${issue.note}` : ''})` : head;
}

/**
 * "Add subtitles" for voiceover that plays over the end card isn't a note: the end card (web address, "Shop now",
 * "Try it now") is what's on screen there (COPYCAT | SAVE MONEY, 23 Nov 2026 — the AI wrote the fix as "ADD SUBTITLES",
 * so the text-based rule in briefed.js missed it). Pure.
 */
const END_CARD_RE = /\b[\w-]+\.(?:com|co\.uk|net|shop)\b|\b(?:shop|try it|order|buy|get yours) now\b/i;
function overEndCard(issues, onScreen) {
  const at = (onScreen || []).find(t => END_CARD_RE.test(String(t?.text || '')))?.start;
  if (at == null) return issues;
  return issues.filter(i => !(i.type === 'caption_vs_voiceover' && !String(i.found || '').trim() && Number(i.end_s ?? i.start_s) >= Number(at) - 1));
}

// durationSec: the video's length — a moment past the end (a brief line placed by where it sits in the brief, e.g. 56 s
// on a 54 s cut) is pulled back inside it; Frame.io refuses a comment beyond the last frame (422, 17 Nov 2026)
function normIssues(issues, fps, durationSec = null) {
  const last = Number(durationSec) > 0 ? Math.max(1, Math.floor(Number(durationSec) * fps)) : null;
  return (issues || []).map((i, idx) => {
    let start = Math.max(0, Number(i.start) || 0);
    let end = Math.max(start, Number(i.end) || start);
    if (last) { const max = (last - 1) / fps; start = Math.min(start, max); end = Math.min(Math.max(start, end), last / fps); }
    const frame = last ? Math.min(last, Math.round(start * fps) + 1) : Math.round(start * fps) + 1;
    return {
      idx, start_s: start, end_s: end,
      frame,
      duration_frames: Math.max(1, last ? Math.min(Math.round((end - start) * fps), last - frame + 1) : Math.round((end - start) * fps)),
      found: i.found ?? null, fix: i.fix ?? null, type: i.type || 'other',
      severity: i.severity === 'check' ? 'check' : 'must_fix', note: i.note ?? null,
      ...(i.rule ? { rule: i.rule } : {}),
    };
  });
}

// ── one deliverable ──────────────────────────────────────────────────────────
async function grabThumb(file) {
  const out = `${file}.jpg`;
  try {
    await sh('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '1', '-i', file, '-frames:v', '1', '-vf', 'scale=360:-2', '-q:v', '5', out]);
    return fs.readFileSync(out);
  } catch { return null; } finally { fs.rmSync(out, { force: true }); }
}

async function probeFps(file) {
  try {
    const out = String(await sh('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=r_frame_rate', '-of', 'csv=p=0', file])).trim();
    const [n, d] = out.split('/').map(Number);
    return d ? n / d : n || null;
  } catch { return null; }
}

/** The video's length in seconds (when Frame.io didn't say) — null if ffprobe can't tell. */
async function probeDuration(file) {
  try {
    const n = Number(String(await sh('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file])).trim());
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch { return null; }
}

async function checkDeliverable({ d, round, ctx, cfg, posting, master }) {
  const { item, brain, trigger, actor, force, scopeReason, target, brand } = ctx;
  const fileId = round.file_id;
  const dedupeKey = `frameio:${fileId}`;
  const base = {
    discipline: 'video', trigger, board_id: item?.board_id || null, item_id: item?.id || null, item_name: item?.name || target.name || d.name,
    department: item?.department || null, product: item?.product || null, campaign: item?.campaign || null, person: item?.person || null,
    scope_reason: scopeReason, deliverable: d.label, round: round.round, dedupe_key: dedupeKey, requested_by: actor || null,
  };

  const prev = await lastCheckOf(dedupeKey);
  if (prev && !force) {
    const id = await insertCheck({ ...base, status: 'skipped', skip_reason: 'Already checked (same Frame.io file)', asset: { file_id: fileId, stack_id: d.stack_id, folder_id: target.folder_id, name: d.name, previous_check: prev.id }, finished_at: new Date() });
    await logEvent({ kind: 'skip', discipline: 'video', board_id: base.board_id, item_id: base.item_id, check_id: id, message: `${d.label} round ${round.round}: already checked`, actor });
    return { label: d.label, round: round.round, status: 'skipped', reason: 'already checked', check_id: id, previous: prev, on_screen_text: prev.raw?.on_screen_text || [] };
  }

  const info = await frameio.fileInfo(fileId);
  if (!info.ready) {
    // Still transcoding — try again in 5 minutes (deduped per file)
    await enqueue('video_check', { link: info.view_url, item_id: item?.id || null, item_from_link: !!ctx.fromLink, trigger, actor, only_file_id: fileId }, { dedupeKey: `wait:${fileId}`, delaySec: 300 });
    await logEvent({ kind: 'skip', discipline: 'video', board_id: base.board_id, item_id: base.item_id, message: `${d.label} round ${round.round}: Frame.io is still processing — retrying in 5 min`, actor });
    return { label: d.label, round: round.round, status: 'waiting' };
  }

  const engine = cfg.engines.video;
  const checkId = await insertCheck({
    ...base, status: 'running', engine: engine.engine, model: engine.model, posting: posting.mode, started_at: new Date(),
    asset: { file_id: fileId, stack_id: d.stack_id, folder_id: target.folder_id, project_id: info.project_id, name: info.name, fps: info.fps, duration: info.duration, view_url: info.view_url, size: d.size, variant: d.variant, master: master ? master.label : null, brand: brand?.name || null },
  });
  await logEvent({ kind: 'check', discipline: 'video', board_id: base.board_id, item_id: base.item_id, check_id: checkId, message: `Checking ${d.label} round ${round.round}`, data: { trigger, file_id: fileId }, actor });

  const tmp = path.join('/tmp', `captain-${checkId}.mp4`);
  try {
    if (!info.video_url) throw new Error('Frame.io has no playable copy of this file yet');
    const res = await fetch(info.video_url, { signal: AbortSignal.timeout(300000) });
    if (!res.ok) throw new Error(`Downloading the video from Frame.io failed (${res.status})`);
    fs.writeFileSync(tmp, Buffer.from(await res.arrayBuffer()));
    const fps = info.fps || (await probeFps(tmp)) || 24;
    const thumb = await grabThumb(tmp);

    const prompt = buildPrompt({ brain, item, master, brand });
    if (engine.engine !== 'gemini') throw new Error(`Video engine "${engine.engine}" isn't available yet — set Gemini in Settings`);
    const seconds = info.duration || (await probeDuration(tmp));
    // The second look runs beside the first. If it fails, the review still stands — the check says the stills weren't read.
    const look = (async () => {
      const t0 = Date.now();
      const frames = await Frames.extractFrames(tmp, seconds);
      const s = await gemini.checkFrames({ frames, prompt: Frames.buildFramesPrompt(brand?.name), model: engine.model, prices: cfg.prices || {} });
      return { ...s, count: frames.length, total_ms: Date.now() - t0 };
    })().catch(e => ({ frames: [], cost_usd: 0, error: String(e.message).slice(0, 300) }));
    const [r, stills] = await Promise.all([gemini.checkVideo({ path: tmp, name: `${base.item_name} · ${d.label} · r${round.round}`, prompt, model: engine.model, prices: cfg.prices || {} }).catch(async (e) => { await look; throw e; }), look]);
    if (stills.error) console.error('[captain] second look failed:', stills.error);
    // Brief-match: the item's brief passed pre-flight → compare with the approved on-screen text and voiceover
    const matched = ctx.approved ? matchVideo(ctx.approved.lines, { onScreen: r.on_screen_text || [], voiceover: r.voiceover || [] }, { variant: d.variant, size: d.size }) : [];
    // End punctuation (17 Nov 2026 rule spec): code judges the closing marks on the transcribed on-screen text; the AI's
    // own "add/remove the period" notes on those lines are dropped
    const punct = EP.forVideo({ onScreen: r.on_screen_text || [], voiceover: r.voiceover || [], brief: briefRawOf(item) });
    // prices vs the price sheet at the ticket's sale % (code; the read marks crossed-out text): one note per wrong price,
    // added after the "as briefed" tidy — a brief with a wrong price is still wrong
    const priceList = await prices.loadPriceList(cfg).catch(e => ({ list: [], error: e.message }));
    const priced = prices.forVideo({ onScreen: r.on_screen_text || [], voiceover: r.voiceover || [], item, list: priceList.list, struckKnown: true });
    // the price sheet is Particle's, so its product names are too
    const names = !brand || brand.name === 'Particle' ? Frames.nameIssues(r.on_screen_text || [], priceList.list.map(p => p.name)) : [];
    const seen = Frames.framesIssues(stills.frames);
    const ai = Frames.withoutRepeats(prices.dropAiPriceNotes((r.issues || []).filter(i => !(EP.endOnly(i) && punct.covers(i.found))), priced.issues), [...names, ...seen]);
    const issues = overEndCard(normIssues([...require('./briefed').tidy([...ai, ...matched, ...punct.issues, ...names], item), ...seen, ...priced.issues], fps, seconds), r.on_screen_text);

    // notes the team already corrected on this ticket (a reply on his comment, or 👎 in HQ) — kept as "not a typo": they
    // don't count and aren't posted again (Tomer's team, 1 Dec 2026)
    const corrected = await require('./corrections').correctedFor({ discipline: 'video', itemId: base.item_id, excludeId: checkId, actor });
    for (const i of issues) if (corrected(i)) i.feedback = 'not_a_typo';
    for (const i of issues) await insertIssue(checkId, i);
    await updateCheck(checkId, {
      status: issues.length ? 'issues' : 'passed', issue_count: issues.length, cost_usd: Number((Number(r.cost_usd || 0) + Number(stills.cost_usd || 0)).toFixed(5)), duration_ms: r.ms, usage: r.usage,
      raw: { on_screen_text: r.on_screen_text, voiceover: r.voiceover, issues: r.issues, brain_ids: brain.ids, prompt_chars: prompt.length, struck_read: true,
        stills: stills.error ? { error: stills.error } : { count: stills.count, cost_usd: stills.cost_usd, ms: stills.total_ms, flagged: stills.frames.filter(f => f?.covers === 'label' || (f?.gaps || []).length).slice(0, 60) },
        prices: { pct: priced.pct, pct_from: priced.pct_from, products: priced.products, found: priced.issues.length, list_from: priceList.from, list_at: priceList.fetched_at || null, ...(priceList.error ? { list_error: priceList.error } : {}) },
        ...(ctx.approved ? { brief_match: { approved_check: ctx.approved.check_id, lines: ctx.approved.lines.length, found: matched.length } } : {}) },
      thumb, finished_at: new Date(),
      asset: { file_id: fileId, stack_id: d.stack_id, folder_id: target.folder_id, project_id: info.project_id, name: info.name, fps, duration: info.duration, view_url: info.view_url, size: d.size, variant: d.variant, master: master ? master.label : null, brand: brand?.name || null },
    });

    // Comments on the exact frame of this exact version
    if (posting.comments) {
      const already = await frameioMatcher(frameio, fileId, PREFIX);   // skip what the Captain already said here (re-runs)
      const repeat = await saidBefore({ discipline: 'video', itemId: base.item_id, deliverable: d.label, excludeId: checkId });   // a "please check" from an earlier round
      let posted = 0, skipped = 0, repeated = 0, dropped = 0;
      if (!issues.filter(x => x.feedback !== 'not_a_typo').length) {
        const text = `${PREFIX} ${d.label} round ${round.round} passed ✅ — no typos found`;
        if (already(text, 1)) skipped++; else { await frameio.createComment(fileId, { text, timestamp: 1 }); posted++; }
      }
      for (const i of issues) {
        if (i.feedback === 'not_a_typo') { dropped++; continue; }   // the team corrected him on this — not said again
        if (repeat(i)) { repeated++; continue; }   // the editor saw it last round and decided — not said again
        const text = commentText(i);
        const prev = already(text, i.frame) || already(commentText(i, { full: true }), i.frame);
        if (prev) { skipped++; await setIssueComment(checkId, i.idx, prev.id); continue; }
        let c;
        try {
          c = await frameio.createComment(fileId, { text, timestamp: i.frame, duration: i.duration_frames });
        } catch (e) {
          // Frame.io refused the moment (e.g. "timestamp is not valid") — post the note on the file rather than lose the review
          if (!/\b422\b|timestamp/i.test(e.message)) throw e;
          c = await frameio.createComment(fileId, { text });
        }
        if (c?.id) await setIssueComment(checkId, i.idx, c.id);
        posted++;
      }
      await updateCheck(checkId, { posted_at: new Date() });
      await logEvent({ kind: 'post', discipline: 'video', board_id: base.board_id, item_id: base.item_id, check_id: checkId, message: `Posted ${posted} Frame.io comment(s) on ${d.label} round ${round.round}${skipped ? ` (${skipped} already there — not posted again)` : ''}${repeated ? ` (${repeated} “please check” from an earlier round not repeated)` : ''}${dropped ? ` (${dropped} the team already corrected — not said again)` : ''}`, actor });
    }
    return { label: d.label, round: round.round, status: issues.length ? 'issues' : 'passed', issue_count: issues.length, must_fix: issues.filter(i => i.severity === 'must_fix').length, check_id: checkId, on_screen_text: r.on_screen_text, size: d.size, variant: d.variant,
      price_issues: issues.filter(i => i.type === 'price' && i.feedback !== 'not_a_typo').map(i => ({ found: i.found, fix: i.fix, note: i.note, rule: i.rule || null, severity: i.severity, where: `${d.label} at ${Math.floor(i.start_s / 60)}:${String(Math.floor(i.start_s % 60)).padStart(2, '0')}` })) };
  } catch (e) {
    await updateCheck(checkId, { status: 'error', error: String(e.message).slice(0, 1000), finished_at: new Date() });
    await logEvent({ kind: 'error', discipline: 'video', board_id: base.board_id, item_id: base.item_id, check_id: checkId, message: `${d.label} round ${round.round}: ${e.message}`, actor });
    return { label: d.label, round: round.round, status: 'error', error: e.message, check_id: checkId };
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

// ── one job ──────────────────────────────────────────────────────────────────
async function skip({ item, link, name = null, reason, trigger, actor }) {
  const id = await insertCheck({
    discipline: 'video', status: 'skipped', skip_reason: reason, trigger, board_id: item?.board_id || null, item_id: item?.id || null, item_name: item?.name || name || link || null,
    department: item?.department || null, product: item?.product || null, person: item?.person || null, requested_by: actor || null, asset: { link: link || null }, finished_at: new Date(),
  });
  await logEvent({ kind: 'skip', discipline: 'video', board_id: item?.board_id, item_id: item?.id, check_id: id, message: reason, data: { link, trigger }, actor });
  return { skipped: true, reason, check_id: id };
}

/**
 * A pasted link → its Monday task, so the brief is read: a task the Captain already tracks, one the history import
 * tied to these files, or the task with the same name on the Video board (the team names the folder after it).
 */
async function findItemForLink({ target, deliverables }) {
  const first = async (sql, args) => { try { return (await db.query(sql, args)).rows[0]?.item_id || null; } catch { return null; } };
  let id = target.folder_id ? await first(`SELECT item_id FROM captain_tracked WHERE discipline = 'video' AND frameio_folder_id = $1 ORDER BY updated_at DESC LIMIT 1`, [target.folder_id]) : null;
  const keys = deliverables.flatMap(d => d.rounds.map(r => `frameio:${r.file_id}`));
  if (!id && keys.length) id = await first(`SELECT item_id FROM captain_import_assets WHERE asset_key = ANY($1::text[]) AND item_id IS NOT NULL LIMIT 1`, [keys]);
  // Same name on the Video board: the link's own name, then its folder's (a file link's task name lives on the folder)
  const names = [target.name];
  if (!id && target.kind !== 'folder' && target.folder_id) names.push(await frameio.folderName(target.folder_id).catch(() => null));
  for (const n of names.filter(Boolean)) {
    if (id) break;
    id = await monday.findItemByName(BOARDS.video.board_id, n).catch(() => null);
  }
  return id ? monday.readItem(id) : null;
}

/**
 * payload: { link?, item_id?, item_from_link?, trigger, actor?, force?, override_scope?, only_file_id? }
 * item_from_link = the task was found from a pasted link (brief only — no scope gate, no Monday summary).
 */
async function runVideoJob(payload) {
  const { item_id = null, trigger = 'manual', actor = null, force = false, override_scope = false, only_file_id = null } = payload;
  const cfg = await getConfig();
  let item = item_id ? await monday.readItem(item_id) : null;
  let fromLink = !!(item && payload.item_from_link);
  if (item_id && !item) return skip({ item: null, link: payload.link, reason: `Monday item ${item_id} not found`, trigger, actor });
  if (item && item.discipline !== 'video') return skip({ item, link: payload.link, reason: 'Not a Video board item', trigger, actor });
  const link = payload.link || item?.link;
  if (!link) return skip({ item, link, reason: 'No Frame.io link on the item yet', trigger, actor });
  if (figma.parseUrl(link)) return skip({ item, link, reason: 'Data-quality flag: a Figma link on a video item', trigger, actor });

  let scopeReason = fromLink ? `Manual check (pasted link) · Monday task found` : 'Manual check (pasted link)';
  if (item && !fromLink) {
    const s = inScope({ discipline: 'video', department: item.department, type: item.type, title: item.name }, cfg);
    if (!s.ok && !override_scope) return skip({ item, link, reason: s.reason, trigger, actor });
    scopeReason = s.ok ? s.reason : `Admin override — ${s.reason}`;
  }

  const target = await frameio.resolveTarget(link);
  if (!target || !['folder', 'stack', 'file', 'share'].includes(target.kind)) return skip({ item, link, reason: "Couldn't open the Frame.io link (no access, or not a folder, share link or video)", trigger, actor });

  let deliverables = await frameio.deliverablesForTarget(target);
  if (only_file_id) deliverables = deliverables.filter(d => d.rounds.some(r => r.file_id === only_file_id)).map(d => ({ ...d, head: d.rounds.find(r => r.file_id === only_file_id) }));
  if (!deliverables.length) return skip({ item, link, name: target.name, reason: 'No videos found at the Frame.io link yet', trigger, actor });

  if (!item) {
    const found = await findItemForLink({ target, deliverables }).catch(() => null);
    if (found?.discipline === 'video') { item = found; fromLink = true; scopeReason = 'Manual check (pasted link) · Monday task found'; }
  }

  if (item && !fromLink) {
    await db.query(
      `INSERT INTO captain_tracked (board_id, item_id, discipline, item_name, link, frameio_folder_id, frameio_project_id)
       VALUES ($1,$2,'video',$3,$4,$5,$6)
       ON CONFLICT (board_id, item_id) DO UPDATE SET item_name = EXCLUDED.item_name, link = EXCLUDED.link, frameio_folder_id = EXCLUDED.frameio_folder_id,
         frameio_project_id = EXCLUDED.frameio_project_id, active = true, updated_at = NOW()`,
      [item.board_id, item.id, item.name, link, target.folder_id, target.project_id],
    );
  }

  const brand = brandOf({ brand: item?.brand, itemName: item?.name, names: [target.name, deliverables[0]?.name], product: item?.product }, cfg);
  const lane = brand.default ? laneOf({ names: [item?.name, target.name], text: item?.brief?.concept || '' }, cfg).name : null;
  const brain = await loadBrain({ discipline: 'video', product: item?.product, campaign: item?.campaign, department: item?.department, brand: brand.name, lane });
  const posting = postingFor(cfg, { frameioFolderId: target.folder_id, itemId: fromLink ? null : item?.id });
  const approved = item ? await approvedTextFor(item.id) : null;
  const ctx = { item, brain, trigger, actor, force, scopeReason, target, fromLink, brand, approved };

  // Master first (biggest size per version); cut-downs are compared with their master's copy
  const results = [];
  const masters = {};
  for (const d of deliverables) {
    const key = d.variant || 0;
    const master = masters[key] && L.sizeRank(d.size) > L.sizeRank(masters[key].size) ? masters[key] : null;
    const r = await checkDeliverable({ d, round: d.head, ctx, cfg, posting, master });
    results.push(r);
    if (!masters[key] && (r.status === 'passed' || r.status === 'issues' || r.status === 'skipped') && r.on_screen_text?.length) {
      masters[key] = { label: d.label, round: d.head.round, size: d.size, on_screen_text: r.on_screen_text };
    }
  }

  // a wrong price → one Monday update tagging the editor (+ the sale's owner), even from the autopilot (quiet) — 13 Dec 2026
  const priceIssues = results.flatMap(r => r.price_issues || []);
  if (item && !fromLink && posting.monday && priceIssues.length) {
    await pingPrices({ item, discipline: 'video', checkId: results.find(r => r.price_issues?.length)?.check_id || null, cfg, actor, where: 'Frame.io', issues: priceIssues })
      .catch(e => logEvent({ kind: 'error', discipline: 'video', board_id: item.board_id, item_id: item.id, message: `Price ping failed: ${e.message}`, actor }));
  }

  // One Monday summary per Monday trigger (a pasted link only borrows the task's brief)
  const done = results.filter(r => ['passed', 'issues', 'error'].includes(r.status));
  if (item && !fromLink && done.length && !payload.quiet) {   // quiet = the autopilot: no Monday updates
    const errors = done.filter(r => r.status === 'error');
    const parts = done.map(r => r.status === 'error' ? `${r.label} (round ${r.round}): couldn't check — ${r.error}` : r.status === 'passed' ? `${r.label} (round ${r.round}) passed ✅` : `${r.label} (round ${r.round}): ${r.issue_count} issue${r.issue_count === 1 ? '' : 's'}`);
    const anyIssues = done.some(r => r.status === 'issues');
    const tail = anyIssues ? (posting.comments ? ' — see Frame.io comments' : '') : '';
    const body = `${PREFIX} ${parts.join(' · ')}${tail}${errors.length ? ' ⚠️' : ''}`;
    if (posting.monday) {
      try {
        await monday.postUpdate(item.id, body);
        await logEvent({ kind: 'post', discipline: 'video', board_id: item.board_id, item_id: item.id, message: 'Posted the Monday summary', data: { body }, actor });
      } catch (e) { await logEvent({ kind: 'error', discipline: 'video', board_id: item.board_id, item_id: item.id, message: `Monday update failed: ${e.message}`, actor }); }
    } else {
      await logEvent({ kind: 'post', discipline: 'video', board_id: item.board_id, item_id: item.id, message: `Monday summary not posted (posting: ${posting.mode})`, data: { body, would_post: true }, actor });
    }
  }
  return { results: results.map(({ on_screen_text, price_issues, ...r }) => r), posting };
}

module.exports = { runVideoJob, findItemForLink, postingFor, commentText, normIssues, overEndCard, buildPrompt, briefBlock, grabThumb };
