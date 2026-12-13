/**
 * MEDIUM → Monday: an approved brief becomes a ticket (spec §10), created with CP's token (Tomer's choice), in the
 * board's "Form Requests" group by default. The lane lives in the ticket name (no Lane column — Tomer's choice);
 * Product goes in the Product dropdown only, when it has the label (label9 "Product (old)" is locked on Monday since 13 Dec 2026).
 * The update IS the brief, in the team's format (Tomer, 11 Nov 2026: "it's not the brief") —
 * header line, concept, don'ts, hook, script by beat, test — with one 'Why' line at the end; then Captain Caption
 * locks the approved on-screen text to the item.
 * Only runs when medium_config.monday_submit is on, and only after a person clicked Approve.
 * A brief written from a reference (16 Nov 2026) carries it: the original image / video goes in Relevant Files and
 * the update names it right under the header ("Please look at attached reference…" is then true).
 */
const monday = require('../monday');
const { mondayQuery } = monday;
const R = require('./references');
const { BOARDS } = require('./config');
const { composeBrief } = require('./style');
const { productValues } = require('../studio/product');
const C = require('./campaign');
const SF = require('./storyFilm');

const VIDEO_TYPE = [[/higgsfield|drama/i, 'AI Project'], [/creator edit|footage|iteration|cut/i, 'Iterations/Cuts/Edits'], [/ai creator/i, 'AI Creator'], [/cgi|motion/i, 'Motion Design'], [/ugc|creator/i, 'UGC/Creator'], [/script/i, 'Script (<1 min)']];
const LANE_NAME = { SFY: 'Science For You', GT: 'GT', WAC: 'WAC' };
const DEPARTMENT = { video: 'Marketing/Media', design: 'Marketing' };

/** Status labels per column on a board → so an unknown label is skipped instead of failing the whole create. */
const labelCache = new Map();
const normLabel = (x) => String(x || '').toLowerCase().replace(/\s+/g, ' ').trim();

async function boardLabels(boardId) {
  const hit = labelCache.get(boardId);
  if (hit && Date.now() - hit.at < 3600000) return hit.v;
  const d = await mondayQuery('query ($b: [ID!]) { boards(ids: $b) { columns { id type settings_str } } }', { b: [String(boardId)] });
  const v = {};
  // Active labels only; a status is written by its index (a deactivated twin with the same name would fail the create)
  const index = {};
  for (const c of d?.boards?.[0]?.columns || []) {
    try {
      const s = JSON.parse(c.settings_str || '{}');
      const off = new Set((s.deactivated_labels || []).map(String));
      if (c.type === 'status') {
        const active = Object.entries(s.labels || {}).filter(([i, l]) => l && !off.has(String(i)));
        v[c.id] = active.map(([, l]) => l);
        index[c.id] = Object.fromEntries(active.map(([i, l]) => [normLabel(l), Number(i)]));
      } else if (c.type === 'dropdown') v[c.id] = (s.labels || []).filter(l => !off.has(String(l.id))).map(l => l.name);
    } catch { /* not a labelled column */ }
  }
  Object.defineProperty(v, '__index', { value: index, enumerable: false });
  labelCache.set(boardId, { at: Date.now(), v });
  return v;
}

/**
 * The ticket name, with the lane in it for magazine lanes (that's how the team filters — no Lane column), and the
 * campaign second when there is one — Lilian's "Product | Campaign | Meta | Name" (17 Nov 2026).
 */
function ticketName(b, campaign = null) {
  let name = String(b.ticket_name || `${b.product} | Meta | Medium | ${b.fields?.hook || 'Brief'}`).slice(0, 255);
  const ln = LANE_NAME[b.lane];
  if (ln && !name.toLowerCase().includes(ln.toLowerCase()) && !name.toLowerCase().includes(String(b.lane).toLowerCase())) {
    const parts = name.split('|').map(s => s.trim());
    parts.splice(1, 0, ln);
    name = parts.join(' | ').slice(0, 255);
  }
  return campaign ? C.withCampaign(name, campaign) : name;
}

/**
 * Column values for create_item (pure — tested). labels = boardLabels(); unknown labels are left out.
 * Returns { values, skipped: [what couldn't be set] }.
 */
function columnValues(b, { labels = {}, requesterId = null, campaign = null } = {}) {
  const f = b.fields || {};
  const format = b.format === 'design' ? 'design' : 'video';
  const cols = BOARDS[format].columns;
  const values = {}, skipped = [];
  const status = (col, label) => {
    if (!col || !label) return;
    if (labels[col] && !labels[col].includes(label)) { skipped.push(`${col}: "${label}" isn't a label on the board`); return; }
    values[col] = { label };
  };
  // Product: the dropdown only, with a label it has — never "Product (old)" (locked on Monday since 13 Dec 2026)
  const product = productValues(b.product, cols, (col, v) => (labels[col] ? labels[col].includes(v) : null));
  Object.assign(values, product.values);
  if (b.product && !product.written.length) skipped.push(`Product: "${b.product}" isn't in the board's Product dropdown`);
  status(cols.department, DEPARTMENT[format]);
  status(cols.brand, b.request?.brand || 'Particle');   // Brands — both boards (a film can be for Clearstep, Blurr…)
  status(cols.platform, 'Meta');
  // Campaign (one label): Monday's spelling when the board has it; a new one is added right after the create
  let campaignNew = null;
  if (campaign && cols.campaign) {
    const have = (labels[cols.campaign] || []).find(l => C.same(l, campaign));
    if (have) values[cols.campaign] = { labels: [have] };
    else campaignNew = campaign;
  }
  const sizes = (f.sizes || []).filter(s => !labels[cols.ratio] || labels[cols.ratio].includes(s));
  if (sizes.length) values[cols.ratio] = { labels: sizes };
  if (requesterId) values[cols.requester] = { personsAndTeams: [{ id: Number(requesterId), kind: 'person' }] };
  values[cols.brief] = { text: composeBrief(f) };
  if (format === 'video') {
    if (f.hook) values[cols.hook] = String(f.hook).slice(0, 2000);
    if (f.script) values[cols.script] = { text: f.script };
    if (f.duration) values[cols.duration] = String(Math.round(Number(f.duration)));
    const type = VIDEO_TYPE.find(([re]) => re.test(f.video_type || ''))?.[1];
    if (type) status(cols.type, type);
  } else {
    if (f.copy) values[cols.copy] = { text: f.copy };
  }
  // statuses by index when the board's active labels are known (never a deactivated twin)
  for (const [col, val] of Object.entries(values)) {
    const idx = val && typeof val === 'object' && 'label' in val ? labels.__index?.[col]?.[normLabel(val.label)] : undefined;
    if (idx != null) values[col] = { index: idx };
  }
  return { values, skipped, campaignNew };
}

/**
 * The brief as the Monday update, the way the team writes them (pure — tested): a header line, then Video Concept /
 * Concept, Don'ts, Hook (or hook variations), Script / Message laid out by beat (or Supporting Text), Test, and a
 * one-line Why at the end. Monday updates take simple HTML.
 */
function briefHtml(b, approver, refs = [], { asUser = false, author = null, folders = null } = {}) {
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const br = (s) => esc(s).replace(/\n/g, '<br>');
  const f = b.fields || {};
  const video = b.format !== 'design';
  const sizes = (f.sizes || []).map(x => String(x).replace('x', '×')).join(', ');
  const header = [
    ['Department', DEPARTMENT[video ? 'video' : 'design']], [video ? 'Product' : 'Product / Bundle', b.product], ['Platform', 'Meta'],
    b.lane && b.lane !== 'Particle' ? ['Lane', LANE_NAME[b.lane] || b.lane] : null,
    video ? ['Type', f.video_type] : null, ['Sizes Needed', sizes], video && f.duration ? ['Est. Duration', `${Math.round(Number(f.duration))} sec`] : null,
    f.template ? ['Template', f.template] : null,
  ].filter(x => x && x[1]).map(([k, v]) => `<strong>${k}:</strong> ${esc(v)}`).join(' | ');
  const section = (title, html) => (html ? `<p><strong>${title}</strong></p>${html}` : '');
  // the concept: the Brief field (its first line is the lane's opening, e.g. "Page: …" / "Ad leads to: …")
  const concept = String(f.brief || '').trim().split(/\n{2,}/).map(par => `<p>${br(par.trim())}</p>`).join('');
  const donts = (Array.isArray(f.donts) ? f.donts : String(f.donts || '').split('\n')).map(d => String(d).replace(/^[-•–]\s*/, '').trim()).filter(Boolean);
  const hooks = String(f.hook || '').split('\n').map(h => h.trim()).filter(Boolean);
  // the script by beat: "0–4s — THE HOOK" lines bold, SCRIPT: / VISUALS: / VO: / SUPER: labels bold
  const script = String(f.script || '').trim().split('\n').map(line => {
    const t = line.trim();
    if (!t) return '';
    if (/^(?:\d{1,3}\s*[–-]\s*\d{1,3}\s*s\b|HOOK\s*\d|V\d\b|BEAT\s*\d)/i.test(t)) return `<p><strong>${esc(t)}</strong></p>`;
    const m = t.match(/^(SCRIPT|VISUALS?|VO|SUPERS?|ON[- ]SCREEN|SFX|MUSIC|CTA|LINES|DIALOGUE|END CARD(?: TEXT)?)\s*:\s*(.*)$/i);
    return m ? `<p><strong>${esc(m[1].toUpperCase())}:</strong> ${esc(m[2])}</p>` : `<p>${esc(t)}</p>`;
  }).join('');
  // the reference it's written from — where the file is, and a link to the original
  const money = (n) => `$${Math.round(n).toLocaleString('en-US')}`;
  const refLine = (r) => {
    const st = r.stats || {};
    const perf = [st.roas != null ? `ROAS ${Number(st.roas).toFixed(2)}` : null, st.spend ? `${money(st.spend)} spend` : null, st.percentile != null ? `${st.percentile}th pct` : null].filter(Boolean).join(' · ');
    const where = r.attached === 'column' ? '📎 in Relevant Files' : r.attached === 'update' ? '📎 attached below' : null;
    const link = r.link ? `<a href="${esc(r.link)}">${r.kind === 'winner' || r.kind === 'upspring' ? 'Open in Upspring' : r.kind === 'monday' || r.kind === 'template' ? 'Open that ticket' : 'Open'}</a>` : null;
    const tail = [where, link].filter(Boolean);
    const from = r.kind === 'template' && r.example?.name ? ` — as on “${esc(r.example.name)}”${r.example.date ? ` (${esc(new Date(r.example.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }))})` : ''}` : '';
    return `<li>${esc(r.label)}${r.kind === 'winner' ? ` — ${r.format === 'video' ? 'video' : 'static'} winner${perf ? ` (${esc(perf)})` : ''}` : from}${tail.length ? ` · ${tail.join(' · ')}` : ''}</li>`;
  };
  const shown = (refs || []).filter(r => r && r.label);
  const customer = (b.evidence?.items || []).filter(e => /survey|outersignal/i.test(String(e?.source || ''))).slice(0, 6);
  // a Higgsfield story film reads in story order (Tomer, 13 Dec 2026: "super unclear and tangled"): the idea, the beats,
  // who and where, then how to make it — the Ads Studio steps last, not before the story
  const film = video && SF.isStoryFilm(b) ? SF.storyFilm(f) : null;
  if (film) {
    const li = (xs) => xs.map(x => `<li>${x}</li>`).join('');
    const beat = (bt) => [
      `<p><strong>Beat ${bt.n}${bt.time ? ` · ${esc(bt.time)}` : ''}${bt.title ? ` · ${esc(bt.title)}` : ''}</strong></p>`,
      bt.shots.length ? `<p><em>What we see</em></p><ol>${li(bt.shots.map(s => `${s.hero ? '⭐ <strong>Hero shot:</strong> ' : ''}${esc(s.text)}`))}</ol>` : '',
      bt.lines.length ? `<p><em>What they say</em></p><ul>${li(bt.lines.map(l => `<strong>${esc(l.who)}:</strong> “${esc(l.text)}”`))}</ul>` : '',
      bt.notes.length ? `<p>${bt.notes.map(esc).join('<br>')}</p>` : '',
    ].join('');
    const people = film.cast.map(c => (c.who ? `<strong>${esc(c.who)}</strong> — ${esc(c.text)}` : esc(c.text)));
    const making = [['Look', film.look], ['Music', film.music], ['Captions', film.captions], ...film.extra.map(x => [x.label, x.text])].filter(([, v]) => v);
    return [
      `<p>${header}</p>`,
      shown.length ? section(shown.length > 1 ? 'References' : 'Reference', `<ul>${shown.map(refLine).join('')}</ul>`) : '',
      customer.length ? section('From our customer data', `<ul>${customer.map(e => `<li>${esc(e.claim)} <em>(${esc(e.source)})</em></li>`).join('')}</ul>`) : '',
      section('🎬 The idea', [film.opening ? `<p>${esc(film.opening)}</p>` : '', film.logline ? `<p><strong>In one line:</strong> ${esc(film.logline)}</p>` : ''].join('')),
      section(`The story, beat by beat (${film.beats.length})`, film.beats.map(beat).join('')),
      film.end_card_text || film.end_card ? section('End card', `<p>${esc(film.end_card_text || film.end_card)}</p>${film.end_card_text && film.end_card ? `<p><em>${esc(film.end_card)}</em></p>` : ''}`) : '',
      film.product_moment ? section('The product moment', `<p>${esc(film.product_moment)}</p>`) : '',
      people.length || film.location ? section('Who and where', `${people.length ? `<ul>${li(people)}</ul>` : ''}${film.location ? `<p><strong>Location:</strong> ${esc(film.location)}</p>` : ''}`) : '',
      making.length ? section('Look and sound', making.map(([k, v]) => `<p><strong>${esc(k)}:</strong> ${esc(v)}</p>`).join('')) : '',
      film.hooks.length > 1 ? section('Other openings to test (first 3 seconds)', `<ol>${li(film.hooks.map(esc))}</ol>`) : '',
      film.weakest ? section('Watch out for', `<p>${esc(film.weakest)}</p>`) : '',
      donts.length ? section('Don’ts', `<ul>${donts.map(d => `<li>${esc(d)}</li>`).join('')}</ul>`) : '',
      film.steps.length ? section('How to make it in Higgsfield Ads Studio', `<ol>${li(film.steps.map(esc))}</ol>`) : '',
      f.test ? section('What we’re testing', `<p>${esc(String(f.test).replace(/^test:\s*/i, ''))}</p>`) : '',
      f.why ? `<p><em>Why: ${esc(String(f.why).replace(/^why:\s*/i, ''))}</em></p>` : '',
      ...require('../studio/ticketFolders').folderLines(folders).map(l => `<p>${l}</p>`),
      `<p><em>${briefSignature({ approver, author: author || b.author, asUser })}</em></p>`,
    ].filter(Boolean).join('');
  }
  return [
    `<p>${header}</p>`,
    shown.length ? section(shown.length > 1 ? 'References' : 'Reference', `<ul>${shown.map(refLine).join('')}</ul>`) : '',
    // the customer data it's built on — survey answers, who's buying (Tomer: "let us know the data, it's important")
    customer.length ? section('From our customer data', `<ul>${customer.map(e => `<li>${esc(e.claim)} <em>(${esc(e.source)})</em></li>`).join('')}</ul>`) : '',
    section(video ? 'Video Concept' : 'Concept / Idea', concept),
    donts.length ? section('Don\u2019ts', `<ul>${donts.map(d => `<li>${esc(d)}</li>`).join('')}</ul>`) : '',
    video && hooks.length ? section(hooks.length > 1 ? 'Hook Variations' : 'Hook', hooks.length > 1 ? `<ol>${hooks.map(h => `<li>${esc(h)}</li>`).join('')}</ol>` : `<p>${esc(hooks[0])}</p>`) : '',
    video ? section('Script / Message', script) : section('Supporting Text', f.copy ? `<p>${br(f.copy)}</p>` : ''),
    f.test ? section('What we\u2019re testing', `<p>${esc(String(f.test).replace(/^test:\s*/i, ''))}</p>`) : '',
    f.why ? `<p><em>Why: ${esc(String(f.why).replace(/^why:\s*/i, ''))}</em></p>` : '',
    // where the work goes — the ticket's own Dropbox / Frame.io folders
    ...require('../studio/ticketFolders').folderLines(folders).map(l => `<p>${l}</p>`),
    // who it's from (Tomer, 17 Nov 2026): the person who asked for it and who approved it, by name. Created with their
    // own Monday it already shows as theirs; created with CP's account it says who sent it.
    `<p><em>${briefSignature({ approver, author: author || b.author, asUser })}</em></p>`,
  ].filter(Boolean).join('');
}

/** "Brief by Medium for Dana · approved by Dana" (+ "· sent from CP by Dana" when CP's account created it). Pure — tested. */
function briefSignature({ approver, author, asUser = false }) {
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const auto = !author || /^(medium|autopilot|system)/i.test(String(author));
  const parts = [auto ? 'Brief written by Medium' : `Brief by Medium for ${esc(author)}`, `approved by ${esc(approver)}`];
  if (!asUser) parts.push(`sent from CP by ${esc(approver)}`);
  return parts.join(' · ');
}

/** The older evidence update (kept for reference; no longer posted). */
function evidenceHtml(b, approver) {
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const ev = b.evidence || {};
  const rows = [`<p><strong>🔮 Medium</strong> · ${esc(b.lane)} lane · ${esc(b.move)}${b.score?.total != null ? ` · score ${b.score.total} (uncalibrated)` : ''}</p>`];
  if (b.fields?.why) rows.push(`<p><strong>Why:</strong> ${esc(b.fields.why)}</p>`);
  const items = (ev.items || []).slice(0, 8);
  if (items.length) rows.push(`<p><strong>Evidence</strong></p><ul>${items.map(i => `<li>${esc(i.claim)} <em>(${esc(i.source)})</em></li>`).join('')}</ul>`);
  const src = Array.isArray(ev.winners) ? ev.winners : Array.isArray(ev.afterlife) ? ev.afterlife : [];
  const winners = src.slice(0, 3);
  if (winners.length) rows.push(`<p><strong>Source winners (${Array.isArray(ev.winners) ? 'Upspring' : 'AfterLife'})</strong></p><ul>${winners.map(w => `<li>${esc(w.label)} — ${w.percentile != null ? `${w.percentile}th pct` : ''}${w.roas != null ? ` · ROAS ${Number(w.roas).toFixed(2)}` : ''}${w.spend ? ` · $${Math.round(w.spend).toLocaleString()} spend` : ''}</li>`).join('')}</ul>`);
  if ((ev.examples || []).length) rows.push(`<p><strong>Written in the style of:</strong> ${ev.examples.map(e => esc(e.name)).join(' · ')}</p>`);
  if (ev.transfer) rows.push(`<p><strong>Transfer</strong> — keeps: ${esc((ev.transfer.keep || []).join('; '))}<br/>swaps: ${esc((ev.transfer.swap || []).map(s => `${s.from} → ${s.to}`).join('; '))}</p>`);
  if (b.preflight?.verdict) rows.push(`<p><strong>Captain Caption pre-flight:</strong> ${b.preflight.verdict === 'passed' ? 'passed ✅' : `${b.preflight.must_fix} must-fix (approved with an override)`}</p>`);
  rows.push(`<p><em>Generated by Medium · approved by ${esc(approver)}</em></p>`);
  return rows.join('');
}

async function mondayUserId(email) {
  if (!email) return null;
  const d = await mondayQuery('query ($e: [String]) { users(emails: $e) { id } }', { e: [String(email)] }).catch(() => null);
  return d?.users?.[0]?.id || null;
}

/**
 * Upload the reference media to the item: Relevant Files first; what the column refuses goes on the update (finish),
 * then the item is read back — a file counts only when Monday has it.
 */
async function attachReferences(itemId, format, refs) {
  const { files, failed } = await R.download(refs).catch(e => ({ files: [], failed: [`references: ${e.message}`] }));
  const column = BOARDS[format].columns.files;
  const done = [], later = [];
  for (const f of files) {
    try {
      const r = await monday.addFileToColumn(itemId, column, f);
      if (!r?.add_file_to_column?.id) throw new Error('Monday returned no file');
      done.push({ id: String(r.add_file_to_column.id), f, where: 'column' });
    } catch (e) { later.push({ f, why: e.message }); }
  }
  const finish = async (updateId) => {
    for (const { f, why } of later) {
      try {
        if (!updateId) throw new Error(why);
        const r = await monday.addFileToUpdate(updateId, f);
        if (!r?.add_file_to_update?.id) throw new Error('Monday returned no file');
        done.push({ id: String(r.add_file_to_update.id), f, where: 'update' });
      } catch (e) { failed.push(`${f.name} (${e.message})`); }
    }
    if (done.length) {
      const have = await monday.itemAssetIds(itemId).catch(() => null);
      if (have) for (const d of done.filter(x => !have.has(x.id))) { failed.push(`${d.f.name} (uploaded, but Monday doesn't show it on the ticket)`); d.lost = true; }
    }
    return { attached: done.filter(d => !d.lost).map(d => ({ name: d.f.name, where: d.where, label: d.f.ref.label })), failed };
  };
  return { done, later, failed, finish };
}

/** Create the ticket + the brief update (+ the reference files); returns { item_id, board_id, skipped, references }. */
async function submitBrief(b, { approver, approverEmail = null, cfg = {}, user = null } = {}) {
  const format = b.format === 'design' ? 'design' : 'video';
  const boardId = BOARDS[format].board_id;
  const group = cfg.monday_groups?.[format] || 'new_group__1';   // "Form Requests" on both boards
  // user = { token, monday_user_id } when the approver connected their own Monday: the ticket and the brief are theirs
  let as = user?.token ? { token: user.token } : {};
  const [labels, requesterId] = await Promise.all([boardLabels(boardId), user?.monday_user_id || mondayUserId(approverEmail)]);
  const campaign = C.campaignFor(b, { labels: labels[BOARDS[format].columns.campaign] || [] });
  const { values, skipped, campaignNew } = columnValues(b, { labels, requesterId, campaign: campaign.name });
  const made = await createItem({ boardId, group, name: ticketName(b, campaign.name), values, token: as.token || null });
  const itemId = made.id;
  if (!made.as_user) as = {};   // their Monday refused it — CP's account carries on (the brief still names them)
  skipped.push(...made.skipped);
  // A campaign the board doesn't have yet: added on this column only (every other column stays strict)
  if (campaignNew) {
    await mondayQuery(`mutation ($i: ID!, $b: ID!, $c: String!, $v: String!) { change_simple_column_value(item_id: $i, board_id: $b, column_id: $c, value: $v, create_labels_if_missing: true) { id } }`,
      { i: String(itemId), b: String(boardId), c: BOARDS[format].columns.campaign, v: campaignNew }, as)
      .then(() => labelCache.delete(boardId))
      .catch(e => skipped.push(`campaign “${campaignNew}”: ${e.message}`));
  }
  monday.clearCache('studio:');   // the Campaign Tracker shows it straight away
  // its folders, like a New ticket (Tomer, 25 Nov 2026): video → Dropbox + Frame.io, design → Dropbox, links in their columns
  const folders = await require('../studio/ticketFolders').makeTicketFolders({
    board: format, itemId, itemName: ticketName(b, campaign.name), department: DEPARTMENT[format], brand: b.request?.brand || 'Particle',
    product: b.product, platform: 'Meta', campaigns: campaign.name ? [campaign.name] : [],
  }).catch(e => ({ error: e.message }));
  for (const k of ['dropbox', 'frame']) if (folders?.[k]?.error) skipped.push(folders[k].error);
  // the reference first, so the update can say where it is
  const refs = await require('./templateRef').withTemplate(b, { upspringLink: cfg.upspring_link });
  const up = R.attachable(refs).length ? await attachReferences(itemId, format, refs) : null;
  const inColumn = new Set((up?.done || []).map(d => d.f.ref));
  const inUpdate = new Set((up?.later || []).map(l => l.f.ref));
  const shown = refs.map(r => ({ ...r, attached: inColumn.has(r) ? 'column' : inUpdate.has(r) ? 'update' : null }));
  const u = await mondayQuery('mutation ($i: ID!, $body: String!) { create_update(item_id: $i, body: $body) { id } }',
    { i: itemId, body: briefHtml(b, approver, shown, { asUser: made.as_user, folders }) }, as)
    .catch(e => { skipped.push(`brief update: ${e.message}`); return null; });
  const references = up ? await up.finish(u?.create_update?.id || null) : { attached: [], failed: [] };
  if (references.failed.length) skipped.push(`reference: ${references.failed.join('; ')}`);
  return { item_id: String(itemId), board_id: boardId, skipped, references, campaign: campaign.name, as_user: made.as_user,
    folders: { dropbox: folders?.dropbox?.url || null, frame: folders?.frame?.url || null } };
}

/**
 * Create the ticket. "User unauthorized to perform action" (13 Dec 2026: three Higgsfield story films Tomer approved —
 * refused for CP's own admin account too, so it's a column only some people may edit, like Efi's New tickets on 2 Dec):
 * their own Monday refused → CP's account; CP's account refused → create it bare and fill the columns one at a time,
 * leaving out (and naming) only the column Monday refuses. Any other Monday error still fails the send.
 * → { id, as_user, skipped: [what was left out] }
 */
async function createItem({ boardId, group, name, values, token = null }) {
  const W = require('../studio/write');
  const create = (vals, tok) => monday.mondayQuery(
    `mutation ($b: ID!, $g: String, $n: String!, $v: JSON) { create_item(board_id: $b, group_id: $g, item_name: $n, column_values: $v, create_labels_if_missing: false) { id } }`,
    { b: String(boardId), g: group, n: name, v: JSON.stringify(vals) }, { timeoutMs: 60000, ...(tok ? { token: tok } : {}) }).then(d => d?.create_item?.id || null);
  if (token) {
    try { return { id: await create(values, token), as_user: true, skipped: [] }; } catch (e) {
      if (!W.refused(e)) throw e;
      console.warn('[medium] their own Monday refused the ticket — CP’s account makes it:', e.message);
    }
  }
  try { return { id: await create(values, null), as_user: false, skipped: [] }; } catch (e) {
    if (!W.refused(e)) throw e;
    console.warn('[medium] Monday refused CP’s account too — making the ticket bare and filling it column by column:', e.message);
  }
  const id = await create({}, null);
  if (!id) return { id: null, as_user: false, skipped: [] };
  const titles = await monday.mondayQuery('query ($b: [ID!]) { boards(ids: $b) { columns { id title } } }', { b: [String(boardId)] })
    .then(d => Object.fromEntries((d?.boards?.[0]?.columns || []).map(c => [c.id, c.title]))).catch(() => ({}));
  const skipped = [];
  for (const [col, val] of Object.entries(values)) {
    try {
      await monday.mondayQuery('mutation ($b: ID!, $i: ID!, $v: JSON!) { change_multiple_column_values(board_id: $b, item_id: $i, column_values: $v, create_labels_if_missing: false) { id } }',
        { b: String(boardId), i: String(id), v: JSON.stringify({ [col]: val }) }, { retries: 0 });
    } catch (e) {
      const label = titles[col] || col;
      console.warn(`[medium] ticket ${id}: Monday refused the ${label} column (${col}): ${e.message}`);
      skipped.push(`${label} (Monday lets only some people edit it — it’s in the brief)`);
    }
  }
  return { id, as_user: false, skipped };
}

const forgetLabels = () => labelCache.clear();

module.exports = { createItem, briefHtml, briefSignature, submitBrief, columnValues, ticketName, evidenceHtml, boardLabels, attachReferences, forgetLabels };
