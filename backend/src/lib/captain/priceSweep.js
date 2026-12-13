/**
 * Captain Caption — a price sweep (Tomer, 13 Dec 2026: "for new years campaign, also if in completed (and there are a lot
 * in quality check or review) — go and do the check, if price is incorrect ping").
 *
 * Every ticket whose name has the campaign ("New Year 2027"), on both boards and in every status, its newest file checked
 * against the price sheet only:
 *   Design — the Figma frames read live (no AI: the layers' text and their crossed-out runs).
 *   Video  — the Captain's newest Gemini read of each deliverable's newest version (no new AI run; a version he never
 *            read is listed as "not read yet").
 * dry → a report only. Otherwise the notes go on the files (never twice), the check is kept in HQ (trigger
 * "price_sweep"), and one Monday update per ticket tags the designer / editor + the sale's owner (priceNotes.js).
 */
const crypto = require('crypto');
const { mondayQuery } = require('../monday');
const { getConfig, BOARDS } = require('./config');
const figma = require('./figma');
const frameio = require('./frameio');
const monday = require('./monday');
const prices = require('./prices');
const { pingPrices } = require('./priceNotes');
const db = require('../../db');
const { insertCheck, insertIssue, setIssueComment } = require('./store');
const { figmaMatcher, frameioMatcher } = require('./dedupe');
const { logEvent } = require('./log');

const PREFIX = monday.PREFIX;
const MAX_ITEMS = 150;

/** Item ids on a board whose name contains `match` (every group, every status). */
async function itemsNamed(boardId, match) {
  const out = [];
  let d = await mondayQuery(`query ($b: [ID!], $v: CompareValue!) { boards(ids: $b) { items_page(limit: 200, query_params: { rules: [{ column_id: "name", compare_value: $v, operator: contains_text }] }) { cursor items { id name state } } } }`, { b: [String(boardId)], v: [match] });
  let page = d?.boards?.[0]?.items_page;
  for (;;) {
    for (const i of page?.items || []) if (i.state !== 'deleted') out.push({ id: String(i.id), name: i.name });
    if (!page?.cursor || out.length >= MAX_ITEMS) break;
    d = await mondayQuery('query ($c: String!) { next_items_page(limit: 200, cursor: $c) { cursor items { id name state } } }', { c: page.cursor });
    page = d?.next_items_page;
  }
  return out;
}

const timeOf = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** One design ticket → { issues, frames, … } (posts when !dry). */
async function sweepDesign({ item, list, dry, posting, actor, cfg }) {
  const parsed = figma.parseUrl(item.link);
  if (!parsed?.nodeId) return { skipped: parsed ? 'The Figma link has no node-id (a whole file)' : 'Not a Figma link' };
  const nodeRes = await figma.node(parsed.fileKey, parsed.nodeId);
  const shape = figma.framesOf(nodeRes.doc);
  if (shape.kind === 'missing') return { skipped: 'Couldn’t open the Figma node (deleted, or no access)' };
  if (shape.kind === 'page') return { skipped: 'The link points to a whole Figma page' };
  const frames = shape.frames.filter(f => f.texts.length || f.width).slice(0, 40);
  const priced = prices.forDesign({ frames, item, list });
  const issues = priced.issues.map((i, idx) => ({ ...i, idx, where: frames.find(f => f.id === i.frame_node_id)?.size || null }));
  const out = { file: nodeRes.fileName || null, frames: frames.length, pct: priced.pct, pct_from: priced.pct_from, products: priced.products, issues, seen: prices.pricesSeen(frames.flatMap(f => f.texts)) };
  if (dry || !issues.length) return out;

  const { commentText, pinComment, placeOf } = require('./design');
  const hash = crypto.createHash('sha1').update(JSON.stringify(issues.map(i => [i.node_id, i.found, i.fix]))).digest('hex').slice(0, 12);
  const checkId = await insertCheck({
    discipline: 'design', status: 'issues', trigger: 'price_sweep', board_id: item.board_id, item_id: item.id, item_name: item.name,
    department: item.department, product: item.product, campaign: item.campaign, person: item.person, scope_reason: 'Price sweep (price sheet)',
    deliverable: `${frames.length} frame${frames.length === 1 ? '' : 's'} · prices`, dedupe_key: `price:figma:${parsed.fileKey}:${parsed.nodeId}:${hash}`,
    requested_by: actor, engine: 'code', model: 'price sheet', posting: posting.mode, issue_count: issues.length, cost_usd: 0,
    asset: { link: item.link, figma_file: parsed.fileKey, figma_node: parsed.nodeId, name: shape.name, file_name: nodeRes.fileName },
    raw: { prices: { pct: priced.pct, pct_from: priced.pct_from, products: priced.products } }, started_at: new Date(), finished_at: new Date(),
  });
  for (const i of issues) await insertIssue(checkId, { idx: i.idx, node_id: i.node_id, frame_node_id: i.frame_node_id, found: i.found, fix: i.fix, type: 'price', severity: i.severity, note: i.note, rule: i.rule });
  let posted = 0, already = 0;
  if (posting.comments) {
    const said = await figmaMatcher(figma, parsed.fileKey, PREFIX);
    for (const i of issues) {
      const { frame, layer } = placeOf(i, frames);
      const prev = said(commentText(i), [layer?.id, frame?.id]);
      if (prev) { already++; await setIssueComment(checkId, i.idx, prev.id); continue; }
      const c = await pinComment(parsed.fileKey, i, frames);
      if (c?.id) await setIssueComment(checkId, i.idx, c.id);
      posted++;
    }
  }
  const ping = posting.monday ? await pingPrices({ item, discipline: 'design', checkId, cfg, actor, where: 'Figma', issues }) : { posted: false, reason: `posting is ${posting.mode}` };
  await logEvent({ kind: 'post', discipline: 'design', board_id: item.board_id, item_id: item.id, check_id: checkId, message: `Price sweep: ${issues.length} wrong price${issues.length === 1 ? '' : 's'} on ${item.name} — ${posted} Figma note${posted === 1 ? '' : 's'} posted${already ? `, ${already} already there` : ''}`, actor });
  return { ...out, check_id: checkId, posted, already, ping };
}

/** One video ticket → the newest read of each deliverable, judged (posts when !dry). */
async function sweepVideo({ item, list, dry, posting, actor, cfg }) {
  const target = await frameio.resolveTarget(item.link).catch(() => null);
  if (!target) return { skipped: 'Couldn’t open the Frame.io link' };
  const deliverables = await frameio.deliverablesForTarget(target);
  if (!deliverables.length) return { skipped: 'No videos at the Frame.io link' };
  const { normIssues, commentText } = require('./video');
  const out = { deliverables: deliverables.length, not_read: [], issues: [], pct: null, products: [] };
  const toPost = [];
  for (const d of deliverables) {
    const head = d.head || d.rounds?.[d.rounds.length - 1];
    if (!head?.file_id) continue;
    // the newest read of this exact version (any check that finished — posted or not)
    const prev = (await db.query(`SELECT id, raw, asset FROM captain_checks WHERE dedupe_key = $1 AND status IN ('passed','issues') AND raw ? 'on_screen_text' ORDER BY created_at DESC LIMIT 1`, [`frameio:${head.file_id}`])).rows[0];
    if (!prev?.raw?.on_screen_text) { out.not_read.push(`${d.label} r${head.round}`); continue; }
    const priced = prices.forVideo({ onScreen: prev.raw.on_screen_text, voiceover: prev.raw.voiceover || [], item, list, struckKnown: !!prev.raw.struck_read });
    out.pct = out.pct ?? priced.pct;
    out.seen = [...new Set([...(out.seen || []), ...prices.pricesSeen(prev.raw.on_screen_text), ...prices.pricesSeen(prev.raw.voiceover || [])])];
    for (const p of priced.products) if (!out.products.includes(p)) out.products.push(p);
    if (!priced.issues.length) continue;
    const fps = Number(prev.asset?.fps) || 24;
    const issues = normIssues(priced.issues, fps, prev.asset?.duration || null).map(i => ({ ...i, where: `${d.label} at ${timeOf(i.start_s)}` }));
    out.issues.push(...issues);
    toPost.push({ d, head, issues });
  }
  if (dry || !out.issues.length) return out;
  let posted = 0, already = 0, firstCheck = null;
  for (const { d, head, issues } of toPost) {
    const checkId = await insertCheck({
      discipline: 'video', status: 'issues', trigger: 'price_sweep', board_id: item.board_id, item_id: item.id, item_name: item.name,
      department: item.department, product: item.product, campaign: item.campaign, person: item.person, scope_reason: 'Price sweep (price sheet)',
      deliverable: d.label, round: head.round, dedupe_key: `price:frameio:${head.file_id}:${crypto.createHash('sha1').update(JSON.stringify(issues.map(i => [i.frame, i.found, i.fix]))).digest('hex').slice(0, 12)}`,
      requested_by: actor, engine: 'code', model: 'price sheet', posting: posting.mode, issue_count: issues.length, cost_usd: 0,
      asset: { file_id: head.file_id, stack_id: d.stack_id, folder_id: target.folder_id, name: d.name, size: d.size, variant: d.variant, link: item.link }, started_at: new Date(), finished_at: new Date(),
    });
    firstCheck = firstCheck || checkId;
    for (const i of issues) await insertIssue(checkId, i);
    if (!posting.comments) continue;
    const said = await frameioMatcher(frameio, head.file_id, PREFIX);
    for (const i of issues) {
      const text = commentText(i);
      const p = said(text, i.frame);
      if (p) { already++; await setIssueComment(checkId, i.idx, p.id); continue; }
      let c;
      try { c = await frameio.createComment(head.file_id, { text, timestamp: i.frame, duration: i.duration_frames }); } catch (e) { if (!/\b422\b|timestamp/i.test(e.message)) throw e; c = await frameio.createComment(head.file_id, { text }); }
      if (c?.id) await setIssueComment(checkId, i.idx, c.id);
      posted++;
    }
  }
  const ping = posting.monday ? await pingPrices({ item, discipline: 'video', checkId: firstCheck, cfg, actor, where: 'Frame.io', issues: out.issues }) : { posted: false, reason: `posting is ${posting.mode}` };
  await logEvent({ kind: 'post', discipline: 'video', board_id: item.board_id, item_id: item.id, check_id: firstCheck, message: `Price sweep: ${out.issues.length} wrong price${out.issues.length === 1 ? '' : 's'} on ${item.name} — ${posted} Frame.io note${posted === 1 ? '' : 's'} posted${already ? `, ${already} already there` : ''}`, actor });
  return { ...out, posted, already, ping };
}

/**
 * { match: 'New Year 2027', dry: true, actor } → { match, list, items: [{ id, name, board, status, link, issues, skipped… }], totals }
 * onProgress(n, total) — for the HQ card.
 */
async function sweep({ match, dry = true, actor = null, onProgress = null } = {}) {
  const m = String(match || '').trim();
  if (m.length < 3) throw Object.assign(new Error('Type at least 3 letters of the campaign (e.g. New Year 2027)'), { status: 400 });
  const cfg = await getConfig();
  const pl = await prices.loadPriceList(cfg, { fresh: true });
  if (!pl.list.length) throw Object.assign(new Error(pl.error || pl.note || 'No price list'), { status: 400 });
  const { postingFor } = require('./video');
  const found = [];
  for (const [discipline, b] of Object.entries(BOARDS)) for (const i of await itemsNamed(b.board_id, m)) found.push({ ...i, discipline });
  const items = [];
  let n = 0;
  for (const f of found.slice(0, MAX_ITEMS)) {
    onProgress?.(n++, found.length);
    const row = { id: f.id, name: f.name, discipline: f.discipline };
    try {
      const item = await monday.readItem(f.id);
      if (!item) { items.push({ ...row, skipped: 'Not found on Monday' }); continue; }
      Object.assign(row, { status: item.status, group: item.group, product: item.product, person: item.person, link: item.link, link_from: item.link_from, monday_url: `https://particle-for-men.monday.com/boards/${item.board_id}/pulses/${item.id}` });
      if (!item.link) { items.push({ ...row, skipped: item.discipline === 'video' ? 'No Frame.io link yet' : 'No Figma link yet' }); continue; }
      const posting = postingFor(cfg, item.discipline === 'video' ? { frameioFolderId: null, itemId: item.id } : { figmaFileKey: figma.parseUrl(item.link)?.fileKey || null, itemId: item.id });
      const r = item.discipline === 'video' ? await sweepVideo({ item, list: pl.list, dry, posting, actor, cfg }) : await sweepDesign({ item, list: pl.list, dry, posting, actor, cfg });
      items.push({ ...row, ...r });
    } catch (e) {
      items.push({ ...row, error: String(e.message).slice(0, 300) });
    }
  }
  onProgress?.(found.length, found.length);
  const wrong = items.filter(i => i.issues?.length);
  const totals = { tickets: items.length, checked: items.filter(i => !i.skipped && !i.error).length, with_wrong_prices: wrong.length, wrong_prices: wrong.reduce((s, i) => s + i.issues.length, 0), skipped: items.filter(i => i.skipped).length, errors: items.filter(i => i.error).length, not_read: items.reduce((s, i) => s + (i.not_read?.length || 0), 0) };
  await logEvent({ kind: dry ? 'check' : 'post', message: `Price sweep "${m}"${dry ? ' (dry run)' : ''}: ${totals.wrong_prices} wrong price${totals.wrong_prices === 1 ? '' : 's'} on ${totals.with_wrong_prices} of ${totals.checked} checked tickets`, data: { match: m, dry, totals }, actor });
  return { match: m, dry, list: { products: pl.list.length, from: pl.from, fetched_at: pl.fetched_at || null }, totals, items };
}

module.exports = { sweep, itemsNamed };
