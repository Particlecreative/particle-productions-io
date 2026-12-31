// MEDIUM — pure-logic tests:  cd backend && node --test test/medium.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/lib/medium/classify');
const { styleCheck, composeBrief } = require('../src/lib/medium/style');
const calendar = require('../src/lib/medium/calendar');

test('corpus: the kind of job comes from the opening line', () => {
  assert.equal(C.kindOf({ brief: 'Please look at attached reference (IEFC derma sticker static), copy style, apply to Particle design.' }), 'reference_adaptation');
  assert.equal(C.kindOf({ brief: 'Copy the layout exactly, swap the product to Hand Cream, refresh the background tone for fall.' }), 'template_swap');
  assert.equal(C.kindOf({ name: 'Ab Firming Cream | Black Friday 2026 | Meta | Extra 30 GIF', brief: 'Turn the approved Extra 30 static into a GIF design' }), 'static_gif');
  assert.equal(C.kindOf({ brief: 'FOOTAGE: https://dropbox.com/x\nEDIT: Go through the raw footage…' }), 'creator_edit');
  assert.equal(C.kindOf({ name: 'IEFC | Meta | Hooks for Ticker Hook', brief: 'We need 3–4 additional hooks we will add to the existing videos here' }), 'new_hooks');
  assert.equal(C.kindOf({ name: 'Face Cream | Meta | Italian translation', brief: 'Translate the approved static' }), 'translation');
  assert.equal(C.kindOf({ brief: 'A 55–60 man at his bathroom mirror, getting ready. Real, not styled.' }), 'original');
  // the team's real variants
  assert.equal(C.kindOf({ brief: 'REFERENCE — REPLICATE: app.upspring.ai/public/intelligence/ad/4036 (DADFUEL). Copy the reference exactly: shot types…' }), 'reference_adaptation');
  assert.equal(C.kindOf({ brief: 'Copy the attached reference beat for beat (Smileactives, https://app.upspring.ai/…): unboxing top-down…' }), 'reference_adaptation');
  assert.equal(C.kindOf({ brief: 'Same concept as reference just for neck cream' }), 'reference_adaptation');
  assert.equal(C.kindOf({ brief: 'Black Friday extra static for Shampoo, 30% offer, built on the phone-notification layout (reference: https://…)' }), 'reference_adaptation');
  assert.equal(C.kindOf({ brief: 'Same layout and fall background as the set. Product: Gravité.' }), 'template_swap');
  assert.equal(C.kindOf({ brief: 'Take the existing July 4th lineup design (attached reference) and rework for Labor Day: swap headline block and code pill.' }), 'template_swap');
  assert.equal(C.kindOf({ brief: 'Please turn assets into motion 7-10 seconds, no CTA needed' }), 'static_gif');
});

test('corpus: donor brands as written, not the ingredient', () => {
  const { donorPattern } = require('../src/lib/medium/corpus');
  assert.equal(donorPattern('Seed').test('Strikethrough price like the Seed ad'), true);
  assert.equal(donorPattern('Seed').test('Hyaluronic Acid, Coffee Seed Extract, caffeine'), false);
  assert.equal(donorPattern('Seed').test('seedless'), false);
  assert.equal(donorPattern('Mars Men').test('Mars Men multi-product layout'), true);
});

test('corpus: test brands are excluded — the campaign token beats a Particle product label', () => {
  assert.equal(C.testBrandOf({ name: 'Face Cream | Levitas 1.0 | Meta | Face Map', product: 'Face Cream' }), 'Levitas');
  assert.equal(C.testBrandOf({ name: 'Test Product | Ashford | Meta | Would You Date Him' }), 'Ashford');
  assert.equal(C.testBrandOf({ name: 'Joint support static', product: 'Bone & Joint' }), 'Ashford');
  assert.equal(C.testBrandOf({ name: 'Test Product | NeoRoot Launch | Meta | Comparison Series', product: 'Test Product' }), null);   // "Test Product" is not a brand signal
  assert.equal(C.testBrandOf({ name: 'x', brandColumn: 'Biomella' }), 'Biomella');
  assert.equal(C.testBrandOf({ name: 'x', brandColumn: 'Particle' }), null);
});

test('corpus: thin briefs, templates, personas, tool tokens, lanes', () => {
  assert.equal(C.isThin({ brief: 'tbd' }), true);
  assert.equal(C.isThin({ brief: 'see reference' }), true);
  assert.equal(C.isThin({ brief: 'https://dropbox.com/very/long/link/to/a/file/that/is/not/a/brief.png' }), true);
  assert.equal(C.isThin({ brief: 'A 55–60 man at his bathroom mirror, getting ready. Real, not styled. He is heading to a family event.' }), false);
  assert.equal(C.templateOf('Face Cream | Fall Flash Sale | Meta | Fall Flash Sale Static, Receipt Vertical, Face Cream'), 'Receipt Vertical');
  assert.equal(C.personaOf('Test Product | NeoRoot Launch | Meta | Comparison Series | 4 Executions - Younger'), 'Younger');
  assert.deepEqual(C.toolTokensOf('Gravité | Meta | Claude | Gravité Meta His Side'), ['Claude']);
  const c = C.classifyTicket({ name: 'Face Cream | Science For You | Meta | Understand the Why', brief: 'Ad leads to: https://scienceforyou.co/x\nA 55–65 man at the mirror, real not styled, native iPhone look. Fast 2s beats, five warning signs.' });
  assert.equal(c.lane, 'SFY');
  assert.equal(c.excluded, false);
});

const videoBrief = {
  format: 'video', kind: 'original', move: 'NEW_ANGLE', lane: 'Particle',
  fields: {
    brief: 'A 55–60 man at his bathroom mirror, getting ready. Real, not styled. Kizik structure carries it. Vertical 9:16, 30s. Reference attached.',
    script: '0–4s — THE HOOK\nSCRIPT: "Honestly — this is the fastest fix I could find."\nVISUALS: He holds the tube up.\n4–10s — THE CONTEXT\nSCRIPT: "…"\nVISUALS: …\nVO style: Conversational male, first person, native UGC.',
    why: 'Iterates the IEFC ticker winner [AfterLife]; the hook is the weak link.', test: 'Hook only — 3 versions, same body. Win = hook rate above 30% at $1k spend.',
    donts: ['no music'], hook: '"Honestly — this is the fastest fix I could find."',
  },
};

test('style: a house-style video brief passes', () => {
  assert.deepEqual(styleCheck(videoBrief), { passed: true, failures: [] });
});

test('style: each house rule fails on its own', () => {
  const f = (patch, opts) => styleCheck({ ...videoBrief, ...patch, fields: { ...videoBrief.fields, ...(patch.fields || {}) } }, opts).failures.join(' | ');
  assert.match(f({ fields: { brief: 'This ad shows a man using the cream. 9:16.' } }), /Opening/);
  assert.match(f({ fields: { script: 'He talks to camera and then shows the tube.' } }), /time-coded/);
  assert.match(f({ fields: { script: '0–4s — THE HOOK\nSCRIPT: "Hi"\nVISUALS: x\n4–8s\nSCRIPT: "Yo"\nVISUALS: y' } }), /VO style/);
  assert.match(f({ fields: { donts: [] } }), /Don’ts/);
  assert.match(f({ fields: { brief: `${videoBrief.fields.brief} I want this to feel luxurious.` } }), /first-person/);
  assert.match(f({ fields: { why: '' } }), /Why/);
  assert.match(f({ fields: { brief: `${videoBrief.fields.brief} Sizes 4x5 and 9x16.` } }), /house notation/);
  assert.match(f({ lane: 'SFY' }, { laneFirst: 'Ad leads to:' }), /first line must be “Ad leads to:/);
  const sfy = styleCheck({ ...videoBrief, lane: 'SFY', fields: { ...videoBrief.fields, brief: `Ad leads to: https://scienceforyou.co/neck\n${videoBrief.fields.brief}` } }, { laneFirst: 'Ad leads to:' });
  assert.equal(sfy.passed, true);
});

test('style: design copy must be labelled per element, in versions', () => {
  const d = {
    format: 'design', kind: 'reference_adaptation', move: 'REFRESH', lane: 'Particle',
    fields: { brief: 'Please look at attached reference (the "Respect Your Face" split-face static), copy style, apply to Particle design.\nSizes 4×5 · 1×1 · 9×16.', why: 'x', test: 'y', donts: ['no badges'],
      copy: 'On all versions: USE CODE XMAS30\n\nV1\nHeadline: Your neck ages first.\nCTA button: Shop Now\n\nV2\nHeadline: Nobody treats their neck.' },
  };
  assert.equal(styleCheck(d).passed, true);
  assert.match(styleCheck({ ...d, fields: { ...d.fields, copy: 'Your neck ages first. Shop now.' } }).failures.join(' | '), /versions.*\|.*Label/);
  assert.equal(composeBrief({ ...d.fields }).split('\n\n')[1], 'Why: x');
  assert.match(composeBrief(d.fields), /Don't:?s?:\n- no badges\n\nTest: y$/);
});

test('calendar: US sale holidays and brief-by dates', () => {
  const h = Object.fromEntries(calendar.holidaysOf(2026).map(x => [x.name, x.date.toISOString().slice(0, 10)]));
  assert.equal(h['Memorial Day'], '2026-05-25');
  assert.equal(h['Labor Day'], '2026-09-07');
  assert.equal(h["Father's Day"], '2026-06-21');
  assert.equal(h['Black Friday'], '2026-11-27');
  const up = calendar.upcoming(new Date('2026-11-11T09:00:00Z'), 3);
  assert.deepEqual(up.map(x => x.name), ['Black Friday 2026', 'Christmas 2026', "Valentine's Day 2027"]);
  assert.equal(up[1].brief_by, '2026-12-04');
  assert.equal(up[1].days_to_brief_by, 23);
});

test('writer: kinds per move, lane first lines, output cleaning', () => {
  const W = require('../src/lib/medium/writer');
  assert.equal(W.kindFor('ITERATE', 'video'), 'new_hooks');
  assert.equal(W.kindFor('TRANSFER_PRODUCT', 'design'), 'template_swap');
  assert.equal(W.kindFor('NEW_ANGLE', 'design', 'original'), 'original');
  assert.equal(W.laneFirstFor('WAC', 'design'), 'Page:');
  assert.equal(W.laneFirstFor('Particle', 'video'), null);
  const o = W.normalizeOut({ ticket_name: ' X ', kind: 'original', why: 'Why: because', test: 'Test: hook', hook: '', vo_style: '', brief: 'b', script: 's', copy: 'c', donts: ['a', ''], sizes: ['9x16'], duration: 30, video_type: 'UGC', template: '', persona: '', donor: '', evidence: [],
    lines: [{ id: 'l1', kind: 'Super', text: 'Hi', version: '', size: '9x16', start: -1, end: -1, lang: '' }, { id: 'l2', kind: 'vo', text: ' ', version: '', size: '', start: 0, end: 2, lang: 'en' }] }, 'video');
  assert.equal(o.fields.why, 'because');
  assert.equal(o.fields.copy, '');
  assert.deepEqual(o.fields.donts, ['a']);
  assert.deepEqual(o.lines, [{ id: 'l1', kind: 'super', text: 'Hi', version: null, size: '9x16', start: null, end: null, lang: 'en' }]);
});

test('writer: database parameters — Postgres arrays stay arrays, JSONB becomes JSON text', () => {
  const { toParam } = require('../src/lib/medium/writer');
  assert.deepEqual(toParam('exemplar_ids', [353, 364, 17]), [353, 364, 17]);   // INT[] — the bug that lost the first two test briefs
  assert.deepEqual(toParam('exemplar_ids', null), []);
  assert.equal(toParam('lines', [{ id: 'l1' }]), '[{"id":"l1"}]');
  assert.equal(toParam('fields', { why: 'x' }), '{"why":"x"}');
  assert.equal(toParam('status', 'PENDING_REVIEW'), 'PENDING_REVIEW');
});

test('score gate: only "block" violations block; warnings never do', () => {
  const { gate } = require('../src/lib/medium/writer');
  assert.equal(gate({ passed: false, violations: [{ text: 'Claim not in a claims sheet yet', severity: 'warn' }] }).passed, true);
  const g = gate({ passed: true, violations: [{ text: 'Reveals the #1 product', severity: 'block' }, { text: 'Article URL missing', severity: 'warn' }] });
  assert.equal(g.passed, false);
  assert.deepEqual(g.blocks, ['Reveals the #1 product']);
  assert.deepEqual(g.warnings, ['Article URL missing']);
  assert.equal(gate({ violations: ['old-style string'] }).passed, false);
  assert.equal(gate({}).passed, true);
});

test('Captain brief check: AI findings that change nothing are dropped; an empty fix means remove', () => {
  const { cleanAiIssues } = require('../src/lib/captain/brief');
  const ids = new Set(['l1']);
  const out = cleanAiIssues([
    { line_id: 'l1', found: '"My wife said I look younger." It\'s', fix: 'My wife said I look younger. It\'s', type: 'rule', severity: 'must_fix', rule: 'x' },
    { line_id: 'l1', found: 'Free Shipping', fix: 'null', type: 'rule', severity: 'should_fix', rule: 'y' },
    { line_id: 'zz', found: 'recieve', fix: 'receive', type: 'spelling', severity: 'must_fix', rule: 'Spelling' },
  ], ids);
  assert.equal(out.length, 2);
  assert.equal(out[0].fix, 'Remove it');
  assert.equal(out[1].line_id, null);
});

test('freshness: everyday brief words don\'t count; a gentler curve', () => {
  const { freshnessScore, tokenSet } = require('../src/lib/medium/writer');
  assert.equal(freshnessScore(0.15), 100);
  assert.equal(freshnessScore(0.44), 52);    // the WAC gift-guide variant of its own winner was 30 before
  assert.equal(freshnessScore(0.7), 0);
  assert.deepEqual([...tokenSet('Please look at attached reference, copy style, apply to Particle design. Gift guide.')], ['gift', 'guide']);
});

test('CTA: magazine-lane calls to action count', () => {
  const R2 = require('../src/lib/captain/briefRules');
  const req = (text, kind = 'pill') => R2.normalizeRequest({ lines: [{ kind, text }] }).req;
  for (const t of ['See The Full List', 'Read the article', 'See which cologne she picked', 'View the ranking', 'Check out the Top 5']) {
    assert.deepEqual(R2.requiredElements(req(t).lines, req(t), 'WAC').filter(i => i.type === 'missing_cta'), [], t);
  }
  const none = req('5 Colognes She Loves', 'headline');
  assert.equal(R2.requiredElements(none.lines, none, 'WAC')[0].type, 'missing_cta');
});

test('Captain brief check: the same claim in VO and subtitle is listed once', () => {
  const { claimsToIssues } = require('../src/lib/captain/brief');
  const out = claimsToIssues([
    { line_id: 'l1', claim: 'Neck skin is thinner and moves all day', in_sheet: 'no_sheet', on_site: 'no', in_article: 'n/a' },
    { line_id: 'l2', claim: 'Neck skin is thinner, and moves all day.', in_sheet: 'no_sheet', on_site: 'no', in_article: 'n/a' },
  ], { ids: new Set(['l1', 'l2']), product: 'Neck Cream', lane: { name: 'Particle' }, hasArticle: false });
  assert.equal(out.length, 1);
  assert.match(out[0].fix, /Not on the Neck Cream page/);
});

test('Captain claims: no claims sheet → the brand website is the reference; the generic note is gone', () => {
  const { claimsToIssues, cleanPreflight } = require('../src/lib/captain/brief');
  const ctx = { ids: new Set(['l1']), product: 'Face Cream', lane: { name: 'Particle' }, hasArticle: false };
  assert.equal(claimsToIssues([{ line_id: 'l1', claim: 'Fixes eye bags, dark spots and wrinkles', in_sheet: 'no_sheet', on_site: 'yes', in_article: 'n/a' }], ctx).length, 0);
  assert.equal(claimsToIssues([{ line_id: 'l1', claim: 'Rated 4.81 from 9,027 reviews', in_sheet: 'no_sheet', on_site: 'no_site', in_article: 'n/a' }], ctx).length, 0);
  assert.equal(claimsToIssues([{ line_id: 'l1', claim: 'Erases wrinkles in 3 days', in_sheet: 'no_sheet', on_site: 'no', in_article: 'n/a' }], ctx)[0].severity, 'should_fix');
  assert.equal(claimsToIssues([{ line_id: 'l1', claim: 'Cures aging', in_sheet: 'no', on_site: 'no', in_article: 'n/a' }], ctx)[0].severity, 'must_fix');
  const old = cleanPreflight({ verdict: 'passed', must_fix: 0, issues: [{ severity: 'should_fix', found: '6-in-1', fix: 'No approved claims stored for Face Cream — check it is substantiated' }] });
  assert.equal(old.issues.length, 0);
});

test('corpus: a Monday item becomes an exemplar row', () => {
  const { toRow } = require('../src/lib/medium/corpus');
  const { DEFAULTS } = require('../src/lib/medium/config');
  const row = toRow('design', { id: 1, name: 'Neck Cream | Meta | Respect Your Face V2', created_at: '2026-05-01T10:00:00Z', column_values: [
    { id: 'people_Mjj2RrZM', text: 'Lilian Krumholz' }, { id: 'label9', text: 'Neck Cream' }, { id: 'long_textpvqldjpg', text: 'Please look at attached reference (the "Respect Your Face" split-face static), copy style, apply to Particle design.' },
    { id: 'long_text_mkngjytf', text: 'V1\nHeadline: Respect your neck.' }], updates: [] }, DEFAULTS);
  assert.equal(row.kind, 'reference_adaptation');
  assert.equal(row.template, 'Respect Your Face');
  assert.equal(row.requester, 'Lilian Krumholz');
  assert.equal(row.excluded, false);
});

// ── phases 2–5 ───────────────────────────────────────────────────────────────
test('Monday: column values use the board labels; lane goes in the ticket name', () => {
  const M = require('../src/lib/medium/monday');
  const labels = { label9: ['Neck Cream', 'Gravité'], dropdown_mm8qh5b: ['Neck Cream', 'Gravité'], label: ['Marketing/Media'], single_selectu06tevn: ['Meta'], multi_select_Mjj2VFZH: ['4x5', '9x16', '1x1', '16x9'], label4: ['UGC/Creator', 'Script (<1 min)'] };
  const b = { format: 'video', lane: 'Particle', product: 'Neck Cream', ticket_name: 'Neck Cream | Meta | Medium | Mirror', fields: { brief: 'A man…', why: 'w', test: 't', donts: ['x'], hook: '"Hi"', script: '0–4s', sizes: ['9x16', '5x7'], duration: 29.4, video_type: 'UGC' } };
  const { values, skipped } = M.columnValues(b, { labels, requesterId: '101019167' });
  assert.equal(values.label9, undefined);   // Product (old) is locked on Monday (13 Dec 2026) — never written
  assert.deepEqual(values.dropdown_mm8qh5b, { labels: ['Neck Cream'] });
  assert.deepEqual(values.label, { label: 'Marketing/Media' });
  assert.deepEqual(values.multi_select_Mjj2VFZH, { labels: ['9x16'] });   // 5x7 isn't a size on the board
  assert.equal(values.numeric_mm209bwg, '29');
  assert.deepEqual(values.label4, { label: 'UGC/Creator' });
  assert.deepEqual(values.person, { personsAndTeams: [{ id: 101019167, kind: 'person' }] });
  assert.match(values.long_text_mkn8c1ax.text, /Why: w/);
  assert.deepEqual(skipped, []);
  const odd = M.columnValues({ ...b, product: 'Mystery Serum' }, { labels });
  assert.equal(odd.values.label9, undefined);
  assert.match(odd.skipped[0], /Mystery Serum/);
  assert.equal(M.ticketName({ ...b, lane: 'SFY', ticket_name: 'Face Cream | Meta | Medium | Why' }), 'Face Cream | Science For You | Meta | Medium | Why');
  assert.equal(M.ticketName({ ...b, lane: 'WAC', ticket_name: 'Gravité | WAC | Meta | Medium | Gift' }), 'Gravité | WAC | Meta | Medium | Gift');
});

test('Holiday Builder: the matrix, price math and derivative wording', () => {
  const H = require('../src/lib/medium/holiday');
  const prices = [{ title: 'Neck Cream', data: { list_price: 59 } }];
  const plan = H.planHoliday({ holiday: 'Christmas', ends: '2026-12-21', lanes: ['Particle'], tiers: [{ tier: 25, code: 'xmas25' }, { tier: 30, code: 'XMAS30' }], products: ['Neck Cream', 'Hand Cream'],
    static_templates: ['Hero', 'Extra / Stock-Up'], video_templates: ['Three Quick Reasons'], derivatives: { gif: true, imessage: true, translations: true, remarketing: false } }, { prices });
  assert.equal(plan.holiday, 'Christmas 2026');
  assert.deepEqual(plan.counts, { statics: 8, videos: 2, derivatives: 8 });   // 2 products × 2 templates × 2 tiers; 2 × 1; (2 gif + 1 imessage + 1 translation) × 2
  assert.equal(plan.parents[0].ticket_name, 'Neck Cream | Christmas 2026 | Meta | Medium | Hero 25');
  assert.equal(plan.parents[0].code, 'XMAS25');
  assert.equal(plan.parents[0].price.text, '$59.00 → $44.25 (25% off)');
  assert.match(plan.parents.find(p => p.product === 'Hand Cream').price.text, /\[PRICE\]/);
  assert.equal(plan.parents.find(p => p.kind === 'video').tier, 30);   // videos carry the top tier
  const gif = H.derivativeBrief('gif', { ticket_name: 'Neck Cream | Christmas 2026 | Meta | Medium | Extra / Stock-Up 30', monday_item_id: '123', request: { holiday: { template: 'Extra / Stock-Up', tier: 30 } } });
  assert.match(gif.fields.brief, /^Turn the approved Extra \/ Stock-Up 30 static into a GIF design: https:\/\/particle-for-men\.monday\.com\/boards\/8036329818\/pulses\/123 — keep the layout and copy as designed/);
  assert.equal(gif.format, 'video');
  assert.match(H.derivativeBrief('translation', { ticket_name: 'x', request: { holiday: {} } }).fields.brief, /Percentage only, no currency/);
});

test('autopilot: the weekly plan follows the lane mix, skips briefed winners, adds transfers', () => {
  const { planWeek } = require('../src/lib/medium/autopilot');
  const w = (key, lane, format, product, winner = true) => ({ key, lane, format, product, winner, percentile: 90, spend: 2000 });
  const winners = [w('a', 'Particle', 'video', 'Face Cream'), w('b', 'Particle', 'video', 'Shampoo'), w('c', 'Particle', 'static', 'Neck Cream'), w('d', 'SFY', 'static', 'Face Cream'), w('e', 'Particle', 'video', 'Gravité', false)];
  const plan = planWeek(winners, { mix: { Particle: { video: 1, static: 1 }, SFY: { video: 0, static: 1 }, transfers: { video: 1, static: 0 } }, recent: { a: 3 }, perWeek: 10, edges: [{ source: 'Shampoo', target: 'Hair Revival Kit', score: 0.7 }] });
  assert.deepEqual(plan.map(p => `${p.lane}:${p.format}:${p.move}:${p.product}`), ['Particle:video:ITERATE:Shampoo', 'Particle:design:REFRESH:Neck Cream', 'SFY:design:REFRESH:Face Cream', 'Particle:video:TRANSFER_PRODUCT:Hair Revival Kit']);
  assert.equal(planWeek(winners, { mix: { Particle: { video: 5, static: 5 } }, perWeek: 2 }).length, 2);
});

test('outcomes: decision rule and learned transfer scores', () => {
  const { decide, updatedEdge } = require('../src/lib/medium/outcomes');
  assert.equal(decide({ percentile: null, spend: 0 }), 'waiting');
  assert.equal(decide({ percentile: 75, spend: 400 }, { days: 5 }), 'running');
  assert.equal(decide({ percentile: 75, spend: 1200 }, { days: 5 }), 'won');
  assert.equal(decide({ percentile: 30, spend: 100 }, { days: 15 }), 'failed');
  assert.equal(decide({ percentile: 50, spend: 1500 }, { days: 3 }), 'inconclusive');
  assert.equal(updatedEdge(0.8, 0, true), 0.84);
  assert.equal(updatedEdge(0.8, 0, false), 0.64);
});

test('improve loop: up to 3 rounds, stops when a round gains under 3 points', () => {
  const { canImprove } = require('../src/lib/medium/writer');
  const b = { status: 'PENDING_REVIEW', score: { fixes: [{ fix: 'x' }] } };
  assert.equal(canImprove(b), true);
  assert.equal(canImprove({ ...b, versions: { improved: { round: 1, gain: 6 } } }), true);
  assert.equal(canImprove({ ...b, versions: { improved: { round: 1, gain: 2 } } }), false);
  assert.equal(canImprove({ ...b, versions: { improved: { round: 3, gain: 9 } } }), false);
  assert.equal(canImprove({ ...b, score: { fixes: [] } }), false);
});

test('articles: magazine links in lane tickets become the article list', () => {
  const { articlesFrom } = require('../src/lib/medium/corpus');
  const out = articlesFrom([
    { lane: 'WAC', product: 'Gravité', monday_created: '2026-10-01', t: 'Page: https://wearecolognes.com/most-colognes-die-in-the-cold.\nHeadline V1…' },
    { lane: 'WAC', product: 'Varros', monday_created: '2026-11-01', t: 'Page: https://www.wearecolognes.com/most-colognes-die-in-the-cold/' },
    { lane: 'SFY', product: 'Face Cream', monday_created: '2026-09-01', t: 'Ad leads to: https://scienceforyou.co/understand-the-why (see ref)' },
    { lane: 'SFY', product: 'Face Cream', t: 'no link here' },
  ]);
  assert.equal(out.length, 2);
  const wac = out.find(a => a.lane === 'WAC');
  assert.equal(wac.url, 'https://wearecolognes.com/most-colognes-die-in-the-cold');
  assert.equal(wac.title, 'Most Colognes Die In The Cold');
  assert.deepEqual(wac.products, ['Gravité', 'Varros']);
  assert.equal(wac.last_seen, '2026-11-01');
});

test('digestText: headline counts, decided tests, next holiday and cost', () => {
  const { digestText } = require('../src/lib/medium/digest');
  const t = digestText({
    briefs: { written: 9, approved: 4, submitted: 2, rejected: 1 },
    tests: [{ status: 'won', hypothesis: 'Neck carries thinnest-skin' }, { status: 'failed', hypothesis: 'x' }],
    edges: [{ source: 'Face Cream', target: 'Neck Cream', score: 0.71, won: 2, tested: 3 }],
    opportunities: [{ lane: 'SFY', title: 'Why hands give your age away' }],
    holiday: { name: 'Christmas 2026', brief_by: '2026-12-04', days_to_brief_by: 23 },
    cost: 1.123, link: 'https://example.test/medium',
  });
  assert.match(t, /9 briefs written · 4 approved · 2 on Monday · 1 rejected/);
  assert.match(t, /1 won, 1 failed — winners: Neck carries thinnest-skin/);
  assert.match(t, /Face Cream → Neck Cream 0\.71 \(2\/3\)/);
  assert.match(t, /SFY: Why hands give your age away/);
  assert.match(t, /Christmas 2026 — briefs due in 23 days/);
  assert.match(t, /\$1\.12 · <https:\/\/example\.test\/medium\|Open Medium>/);
  const empty = digestText({});
  assert.equal(empty.split('\n').length, 2);
});

test('extractHeadlines: labelled lines, option lists, Hebrew label, junk dropped', () => {
  const { extractHeadlines, headlinesForRow, cleanHeadline } = require('../src/lib/medium/headlines');
  const copy = [
    'Headline: “The Cream Men Are Quietly Switching To”',
    'Subheadline: Science-backed. Barber-approved.',
    'CTA: Shop Now',
    '',
    'Headline options:',
    '1. Your Neck Is Telling Everyone Your Age',
    '2) Why Is Nobody Talking About Neck Skin?',
    '- Same as reference',
    '',
    'כותרת: הקרם שגברים עוברים אליו',
    'Title: https://example.com/page',
    'H1: **Stop Looking Tired**',
  ].join('\n');
  const got = extractHeadlines(copy).map(c => c.text);
  assert.deepEqual(got, ['The Cream Men Are Quietly Switching To', 'Your Neck Is Telling Everyone Your Age', 'Why Is Nobody Talking About Neck Skin?', 'הקרם שגברים עוברים אליו', 'Stop Looking Tired']);
  assert.equal(cleanHeadline('TBD'), '');
  assert.equal(cleanHeadline('One'), '');
  assert.equal(cleanHeadline('"Barber asked if I dyed my hair"'), 'Barber asked if I dyed my hair');
  const row = headlinesForRow({ copy: 'Headline: Stop Looking Tired', brief: 'Headline: Stop looking tired\nTitle: Look Rested in 2 Minutes', hook: 'Look Rested in 2 Minutes' });
  assert.deepEqual(row.map(c => c.text), ['Stop Looking Tired', 'Look Rested in 2 Minutes']);
  assert.equal(row[0].from, 'brief copy');
});

test('planWeek: headline hooks only for winning statics with a known headline, once per static', () => {
  const { planWeek } = require('../src/lib/medium/autopilot');
  const W = (key, extra) => ({ key, lane: 'Particle', format: 'static', product: 'Neck Cream', winner: true, percentile: 90, ...extra });
  const winners = [W('a', { headline: 'Your Neck Is Telling Everyone Your Age', headline_from: 'brief copy' }), W('b', {}), W('c', { headline: 'Stop Looking Tired' }), W('d', { headline: 'x y', winner: false })];
  const plan = planWeek(winners, { mix: {}, perWeek: 10, hooks: 5, hooked: { c: 1 } });
  assert.deepEqual(plan.map(p => [p.move, p.winner.key, p.format]), [['HEADLINE_HOOK', 'a', 'video']]);
  assert.equal(plan[0].headline, 'Your Neck Is Telling Everyone Your Age');
  assert.equal(planWeek(winners, { mix: {}, perWeek: 10, hooks: 0 }).length, 0);
});

test('rebalance: a slot moves from the weakest cell to the strongest, total unchanged, plain reasons', () => {
  const { rebalance } = require('../src/lib/medium/mix');
  const mix = { Particle: { video: 3, static: 3 }, SFY: { video: 2, static: 2 }, GT: { video: 1, static: 0 }, WAC: { video: 0, static: 2 }, transfers: { video: 2, static: 2 } };
  const before = JSON.stringify(mix);
  const sum = (m) => Object.values(m).reduce((a, x) => a + x.video + x.static, 0);
  const r = rebalance(mix, [
    { lane: 'SFY', format: 'static', won: 4, failed: 1, inconclusive: 0 },
    { lane: 'Particle', format: 'video', won: 0, failed: 3, inconclusive: 1 },
    { lane: 'WAC', format: 'static', won: 1, failed: 0, inconclusive: 0 },     // < 3 decided → never moves
  ]);
  assert.equal(JSON.stringify(mix), before, 'input untouched');
  assert.equal(r.mix.SFY.static, 3);
  assert.equal(r.mix.Particle.video, 2);
  assert.equal(r.mix.WAC.static, 2);
  assert.equal(sum(r.mix), sum(mix));
  assert.deepEqual(r.changes.map(c => c.why), [
    'SFY statics won 4 of 5 tests — one more slot a week (2 → 3).',
    'Particle videos won 0 of 4 tests — one slot moves to SFY statics (3 → 2).',
  ]);
});

test('rebalance: no move without 3 decided tests, a 20-point gap, or when a lane would drop to zero', () => {
  const { rebalance } = require('../src/lib/medium/mix');
  const mix = { Particle: { video: 3, static: 3 }, GT: { video: 1, static: 0 }, transfers: { video: 2, static: 2 } };
  assert.equal(rebalance(mix, [{ lane: 'Particle', format: 'video', won: 2, failed: 0, inconclusive: 0 }, { lane: 'GT', format: 'video', won: 0, failed: 2, inconclusive: 0 }]).changes.length, 0);
  assert.equal(rebalance(mix, [{ lane: 'Particle', format: 'video', won: 2, failed: 2, inconclusive: 0 }, { lane: 'Particle', format: 'static', won: 1, failed: 2, inconclusive: 0 }]).changes.length, 0);
  // GT has one slot in total — it keeps it, however badly it tested
  assert.equal(rebalance(mix, [{ lane: 'Particle', format: 'static', won: 3, failed: 0, inconclusive: 0 }, { lane: 'GT', format: 'video', won: 0, failed: 5, inconclusive: 0 }]).changes.length, 0);
  // transfers move the same way (inside the transfers budget here)
  const t = rebalance(mix, [{ lane: 'transfers', format: 'video', won: 3, failed: 0, inconclusive: 0 }, { lane: 'transfers', format: 'design', won: 0, failed: 3, inconclusive: 0 }]);
  assert.deepEqual(t.mix.transfers, { video: 3, static: 1 });
  assert.match(t.changes[0].why, /^Video transfers won 3 of 3 tests/);
  assert.match(t.changes[1].why, /one slot moves to video transfers/);
});

test('rebalance: each cell moves at most one slot a week', () => {
  const { rebalance } = require('../src/lib/medium/mix');
  const mix = { Particle: { video: 3, static: 3 }, SFY: { video: 2, static: 2 } };
  const r = rebalance(mix, [
    { lane: 'SFY', format: 'video', won: 5, failed: 0, inconclusive: 0 }, { lane: 'SFY', format: 'static', won: 4, failed: 1, inconclusive: 0 },
    { lane: 'Particle', format: 'video', won: 0, failed: 5, inconclusive: 0 }, { lane: 'Particle', format: 'static', won: 0, failed: 4, inconclusive: 1 },
  ]);
  assert.deepEqual(r.mix, { Particle: { video: 2, static: 2 }, SFY: { video: 3, static: 3 } });
  assert.equal(r.changes.length, 4);
  assert.ok(r.changes.every(c => Math.abs(c.to - c.from) === 1));
});

test('market: winner norms, plain-sentence norms, slim ads and Upspring references', () => {
  const M = require('../src/lib/medium/market');
  const U = require('../src/lib/medium/upspring');
  const all = [{ id: 'problem_statement', label: 'Problem statement', share: 0.268 }, { id: 'demo', label: 'Demo', share: 0.035 }, { id: 'myth_correction', label: 'Myth correction', share: 0.11 }, { id: 'rare', label: 'Rare', share: 0.002 }];
  const win = [{ id: 'problem_statement', label: 'Problem statement', share: 0.278 }, { id: 'demo', label: 'Demo', share: 0.052 }, { id: 'myth_correction', label: 'Myth correction', share: 0.088 }, { id: 'pov_format', label: 'POV', share: 0.045 }];
  const n = M.computeNorms(all, win);
  assert.equal(n[0].id, 'pov_format');
  assert.deepEqual(n.find(r => r.id === 'demo'), { id: 'demo', label: 'Demo', all: 3.5, winners: 5.2, lift: 1.7 });
  assert.ok(!n.some(r => r.id === 'rare'));
  const text = M.normsText({ Hooks: n });
  assert.match(text, /winners use POV more \(4\.5% vs 0%\)/);
  assert.match(text, /less: Myth correction \(8\.8% vs 11%\)/);
  assert.equal(M.normsText({ Hooks: [] }), '');
  const now = Date.parse('2026-11-11T12:00:00Z');
  const a = M.slimAd({ id: 9, advertiser: { id: 5, name: 'Lumin' }, media_type: 'video', is_active: true, started_at: '2026-11-08T07:00:00Z', hook_text: 'Men over 50, listen', strength: { impressions: 4, engagement: 'high' }, media: { thumbnail_url: 't.webp' }, ad_library_url: 'https://fb/ad' }, now);
  assert.equal(a.new, true); assert.equal(a.backed, true); assert.equal(a.days, 3); assert.equal(a.image, 't.webp'); assert.equal(a.id, '9');
  assert.equal(U.upspringAdId('upspring-ad:1636030538'), '1636030538');
  assert.equal(U.upspringAdId('https://app.upspring.ai/ads/abc123def'), 'abc123def');
  assert.equal(U.upspringAdId('https://example.com/ads/abc123def'), null);
  const ref = U.adAsReference({ advertiser: { name: 'Caldera + Lab' }, media_type: 'image', is_active: true, one_line: 'Static product hero', hook_text: null, offer: { text: '20% off', cta_label: 'Shop now' }, dimensions: [{ field: 'persona', label: 'Men 50+' }], strength: { impressions: 3, engagement: 'observed' } });
  assert.match(ref, /Caldera \+ Lab \(image, running\)/);
  assert.match(ref, /Offer: 20% off · CTA “Shop now”/);
  assert.match(ref, /persona: Men 50\+/);
});

test('Upspring ranks: lane and product from names, percentile within peers, winners', () => {
  const R = require('../src/lib/medium/ranks');
  assert.equal(R.laneOf('NC Static V2', 'US | SFY | Listicle | Conversions'), 'SFY');
  assert.equal(R.laneOf('Gravité WAC top 7'), 'WAC');
  assert.equal(R.laneOf('Starter Bundle 25% Image V4 Dan Bundles Elpage', 'US | Limited-Time Bundle Deals | Winback'), 'Particle');
  assert.equal(R.productOf('Starter Bundle 25% Image V4 Dan Bundles Elpage'), 'Starter Bundle');
  assert.equal(R.productOf('Particle Instant Eye Firming Cream UGC'), 'Instant Eye Firming Cream');
  assert.equal(R.productOf('Gravite Deodorant static'), 'Gravité Deodorant');
  assert.equal(R.productOf('NC_Static_NeckTruth_4x5'), 'Neck Cream');
  assert.equal(R.productOf('Brand awareness video'), null);
  const row = R.fromUpspring({ creative_id: 'c1', adName: 'Neck Cream Mirror V1', adType: 'image', campaignName: 'US | Main', spend: 5093.4, roas: 2.62, headlines: ['Men! Save 25%'], copies: ['x'], descriptors: 'd', image_url: 'https://storage.googleapis.com/a.jpg', externalIds: ['9'] }, 'Particle Main');
  assert.deepEqual([row.key, row.format, row.product, row.lane, row.spend, row.account], ['c1', 'static', 'Neck Cream', 'Particle', 5093, 'Particle Main']);
  const rows = Array.from({ length: 10 }, (_, i) => ({ key: `k${i}`, lane: 'Particle', product: 'Neck Cream', format: 'static', spend: 400 + i * 200, roas: 1 + i * 0.2 }));
  rows.push({ key: 'tiny', lane: 'Particle', product: 'Neck Cream', format: 'static', spend: 100, roas: 9 });
  const ranked = R.rank(rows);
  assert.equal(ranked[0].key, 'k9');
  assert.equal(ranked[0].peer.level, 'lane · product · format');
  assert.equal(ranked[0].winner, true);                      // 95th pct, $2,200
  assert.equal(ranked.find(r => r.key === 'k8').winner, true);
  assert.equal(ranked.find(r => r.key === 'k2').winner, false);
  assert.equal(ranked.find(r => r.key === 'tiny').percentile, null);   // under the $300 floor
});

test('Upspring account: PKCE and reading MCP answers from JSON or an event stream', () => {
  const A = require('../src/lib/medium/upspringAccount');
  const p = A.pkce('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk');
  assert.equal(p.challenge, 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');   // RFC 7636 appendix B
  assert.equal(A.readRpc('{"jsonrpc":"2.0","id":3,"result":{"ok":1}}', 3).result.ok, 1);
  const sse = 'event: message\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\n\nevent: message\ndata: {"jsonrpc":"2.0","id":7,"result":{"content":[{"type":"text","text":"{}"}]}}\n\n';
  assert.ok(A.readRpc(sse, 7).result.content);
  assert.equal(A.readRpc(sse, 8), null);
});

test('Mass production: plans are clamped, products matched, 40 at most', () => {
  const M = require('../src/lib/medium/mass');
  const p = M.normalizePlan({ summary: 's', question: '', groups: [
    { lane: 'SFY', product: 'neck cream', format: 'design', move: 'NEW_ANGLE', count: 30, angle: 'a', note: 'n', campaign: 'Black Friday 2026' },
    { lane: 'Nope', product: 'Face Cream', format: 'video', move: 'MADE_UP', count: 20, angle: '', note: '', campaign: '' },
    { lane: 'GT', product: '', format: 'video', move: 'ITERATE', count: 3 },
  ] });
  assert.deepEqual(p.groups.map(g => [g.lane, g.product, g.format, g.move, g.count]), [['SFY', 'Neck Cream', 'design', 'NEW_ANGLE', 12], ['Particle', 'Face Cream', 'video', 'NEW_ANGLE', 12]]);
  assert.equal(p.total, 24); assert.equal(p.est_cost, 3.6); assert.equal(p.capped, true);
  assert.equal(p.groups[0].campaign, 'Black Friday 2026'); assert.equal(p.groups[1].campaign, null);
  const big = M.normalizePlan({ groups: Array.from({ length: 6 }, () => ({ lane: 'Particle', product: 'Face Cream', format: 'video', move: 'NEW_ANGLE', count: 10 })) });
  assert.equal(big.total, 40);
});

test('Headline → Hook from Upspring: on-image line first, then the Meta headline; link pattern', () => {
  const H = require('../src/lib/medium/headlines');
  const c = H.upspringCandidates({ on_image: '25% OFF THE STARTER BUNDLE — ON US', headlines: ['Men! Save 25% On This Bundle! Offer Ends Soon!', '25% off the starter bundle — on us'] });
  assert.deepEqual(c.map(x => [x.text, x.from]), [['25% OFF THE STARTER BUNDLE — ON US', 'on the ad'], ['Men! Save 25% On This Bundle! Offer Ends Soon!', 'its Meta headline']]);
  assert.equal(H.upspringLink('6a3c', 'https://app.example.ai/creatives/{id}'), 'https://app.example.ai/creatives/6a3c');
  assert.equal(H.upspringLink('6a3c', ''), null);
});

test('auto-improve: when it runs, when a round is kept, and Captain notes are weighed not obeyed', () => {
  const W = require('../src/lib/medium/writer');
  assert.equal(W.needsAutoFix({ total: 74, band: 'below_bar' }, { must_fix: 0 }), true);
  assert.equal(W.needsAutoFix({ total: 75, band: 'one_more_pass' }, { must_fix: 0 }), false);
  assert.equal(W.needsAutoFix({ total: 88, band: 'ready' }, { must_fix: 1 }), true);
  assert.equal(W.needsAutoFix({ total: null, band: 'blocked' }, { must_fix: 0 }), true);
  const v = (total, mf, band = 'below_bar', passed = true) => ({ score: { total, band }, pf: { must_fix: mf }, style: { passed } });
  assert.equal(W.isBetter(v(70, 0), v(62, 0)), true);           // clearly higher
  assert.equal(W.isBetter(v(63, 0), v(62, 0)), false);          // noise
  assert.equal(W.isBetter(v(60, 0), v(62, 2)), true);           // fixed Captain's notes, lost little
  assert.equal(W.isBetter(v(55, 0), v(62, 2)), false);          // fixed notes but lost too much
  assert.equal(W.isBetter(v(80, 0, 'ready', false), v(62, 0)), false);   // failed the house style
  assert.equal(W.isBetter(v(58, 0), v(null, 0, 'blocked')), true);       // out of a block
  const block = W.improveBlock({ hook: 'x' }, { fixes: [{ fix: 'Sharpen the hook', gain: 6.4, evidence: 'panel' }], guardrails: { violations: [{ text: 'Reveals the #1', severity: 'block' }, { text: 'Long VO', severity: 'warn' }] } },
    { issues: [{ severity: 'must_fix', found: 'Firms in 7 days', fix: 'Firmer-looking skin', rule: 'claims' }, { severity: 'info', found: 'note', rule: 'n' }] });
  assert.match(block, /Reveals the #1/); assert.doesNotMatch(block, /Long VO/);
  assert.match(block, /\+6 · panel/);
  assert.match(block, /not a checklist to apply word for word/);
  assert.match(block, /\[important\] Firms in 7 days → Firmer-looking skin/);
  assert.doesNotMatch(block, /\bnote \(n\)/);
  assert.match(block, /Keep the concept, the structure, the length/);
});

test('brand websites: sitemaps, product pages, schema.org data, page text and the Brain block', () => {
  const W = require('../src/lib/captain/site');
  assert.deepEqual(W.locs('<urlset><url><loc>https://a.com/product/x/</loc></url><url><loc> https://a.com/products/y?from=1&amp;to=2 </loc></url></urlset>'), ['https://a.com/product/x/', 'https://a.com/products/y?from=1&to=2']);
  assert.deepEqual(W.productUrls(['https://www.a.com/product/face-cream/', 'https://a.com/product/face-cream', 'https://a.com/product/face-cream-subscription/', 'https://a.com/blog/x', 'https://b.com/products/z', 'https://a.com/products/gift-card'], 'a.com'),
    ['https://www.a.com/product/face-cream/']);
  const html = `<html><head><script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebPage"},{"@type":"Product","name":"Particle Neck Cream","description":"Firms &amp; lifts","offers":{"@type":"Offer","price":"59","priceCurrency":"USD"},"aggregateRating":{"@type":"AggregateRating","ratingValue":4.81,"reviewCount":1041}}]}</script></head>
    <body><nav>Menu Face Hair</nav><header>Cart</header><h1>Particle Neck Cream</h1><p>Visibly tightens neck skin</p><script>var x=1</script><footer>© 2026</footer></body></html>`;
  assert.deepEqual(W.productFromJsonLd(html), { name: 'Particle Neck Cream', price: 59, price_high: null, currency: 'USD', rating: 4.81, reviews: 1041, description: 'Firms & lifts' });
  const t = W.mainText(html);
  assert.match(t, /^Particle Neck Cream\nVisibly tightens neck skin/);
  assert.doesNotMatch(t, /Menu|Cart|var x|2026/);
  assert.equal(W.productFromJsonLd('<html></html>'), null);
  const brandRow = { brand: 'Particle', read_at: '2026-11-11T10:00:00Z', data: { tagline: 'Aesthetic science for men', promises: ['30-day money-back guarantee'], guarantee: '30 days', shipping: 'Free US shipping', social_proof: ['Used by over 1 million men'] } };
  const products = [
    { data: { name: 'Particle Face Cream', price: 69, currency: 'USD', rating: 4.81, reviews: 9027, promise: 'Fixes eye bags, dark spots and wrinkles', claims: ['6-in-1'], ingredients: ['Retinol — smooths lines'] } },
    { data: { name: 'Particle Neck Cream', price: 59, currency: 'USD', rating: 4.81, reviews: 1041, promise: 'Firms and lifts the neck', claims: ['Visibly tightens neck skin'], ingredients: ['Collagen', 'Hyaluronic acid'], how_to_use: 'Twice a day', offers: '4 units $45 each' } },
  ];
  const all = W.siteBlock(brandRow, products);
  assert.match(all, /FROM THE PARTICLE WEBSITE \(public, read 2026-11-11\)/);
  assert.match(all, /approved claims and price list win over it/);
  assert.match(all, /• Particle Face Cream \$69 · 4\.81★ \(9,027\) — Fixes eye bags/);
  assert.doesNotMatch(all, /Key ingredients/);
  const one = W.siteBlock(brandRow, products, { product: 'Neck Cream' });
  assert.match(one, /This product:\n• Particle Neck Cream — \$59 · 4\.81★ from 1,041 reviews/);
  assert.match(one, /Key ingredients: Collagen, Hyaluronic acid/);
  assert.match(one, /Offers on the page: 4 units \$45 each/);
  assert.match(one, /Other products:\n• Particle Face Cream/);
  assert.equal(W.siteBlock(null, []), '');
});

test('language bank: comments are scrubbed of names, handles, links and emails', () => {
  const { scrub } = require('../src/lib/medium/accountRead');
  assert.equal(scrub('@John Smith this cream actually works on my neck'), 'this cream actually works on my neck');
  assert.equal(scrub('My wife noticed!! see https://x.co/abc or mail me a.b@c.com'), 'My wife noticed!! see or mail me');
  assert.equal(scrub('@mike_88 does it work for 60+?'), 'does it work for 60+?');
  assert.equal(scrub('x'.repeat(500)).length, 400);
});

test('autopilot by product: Particle only, shared by spend, built on each product\'s best ads', () => {
  const P = require('../src/lib/medium/productPlan');
  // by spend: the biggest gets a video and a static, then the next ones; nobody more than 2 a week
  const list = [{ product: 'A', spend: 100 }, { product: 'B', spend: 40 }, { product: 'C', spend: 30 }, { product: 'D', spend: 20 }, { product: 'E', spend: 1 }];
  const names = (had) => P.allocate(list, { video: 3, design: 3, had }).map(x => `${x.product}:${x.format}`);
  assert.deepEqual(names(), ['A:video', 'A:design', 'B:video', 'C:design', 'D:video', 'B:design']);
  assert.equal(P.allocate(list.slice(0, 2), { video: 3, design: 3 }).length, 4);          // capped at 2 each
  // the next week remembers what they had: C and D come before a third for B
  assert.deepEqual(names({ A: { video: 1, design: 1 }, B: { video: 1, design: 1 }, C: { video: 1, design: 0 }, D: { video: 0, design: 1 } }).slice(0, 4), ['A:video', 'A:design', 'C:design', 'B:video']);
  const spend = P.productSpend([
    { product: 'Neck Cream', lane: 'Particle', format: 'video', spend: 9000 }, { product: 'Neck Cream', lane: 'Particle', format: 'static', spend: 3000 },
    { product: 'Face Cream', lane: 'Particle', format: 'video', spend: 20000 }, { product: 'Face Cream', lane: 'SFY', format: 'static', spend: 50000 },
    { product: null, lane: 'Particle', format: 'video', spend: 99999 }]);
  assert.deepEqual(spend.map(x => [x.product, x.spend, x.video, x.static]), [['Face Cream', 20000, 20000, 0], ['Neck Cream', 12000, 9000, 3000]]);
  const products = ['Face Cream', 'Neck Cream', 'Hand Cream', 'Instant Eye Firming Cream', 'Face Wash', 'Anti-Gray Serum'].map((p, i) => ({ product: p, spend: 60000 - i * 8000 }));
  const W = (key, product, format, pct, extra = {}) => ({ key, product, format, lane: 'Particle', percentile: pct, winner: pct >= 80, spend: 2000, ...extra });
  const winners = [W('fv1', 'Face Cream', 'video', 95), W('fv2', 'Face Cream', 'video', 70), W('fs1', 'Face Cream', 'static', 88),
    W('ns1', 'Neck Cream', 'static', 90, { headline: 'Your Neck Is Telling Everyone Your Age', headline_from: 'on the ad' }),
    W('hv1', 'Hand Cream', 'video', 40), W('sfy', 'Hand Cream', 'video', 99, { lane: 'SFY' })];
  const plan = P.planProducts({ products, winners, video: 3, design: 3 });
  assert.equal(plan.length, 6);
  assert.ok(plan.every(p => p.lane === 'Particle'));
  const vids = plan.filter(p => p.format === 'video'), stat = plan.filter(p => p.format === 'design');
  assert.equal(vids.length, 3); assert.equal(stat.length, 3);
  // Face Cream spends three times the sixth product, so it gets a video and a static, and the sixth waits for next week
  assert.deepEqual([...new Set(plan.map(p => p.product))].sort(), ['Face Cream', 'Face Wash', 'Hand Cream', 'Instant Eye Firming Cream', 'Neck Cream']);
  assert.deepEqual([vids[0].product, vids[0].move, vids[0].winner.key], ['Face Cream', 'ITERATE', 'fv1']);
  assert.deepEqual([stat[0].product, stat[0].move, stat[0].winner.key], ['Neck Cream', 'ITERATE', 'ns1']);
  assert.deepEqual([vids[1].product, vids[1].move, vids[1].winner], ['Hand Cream', 'NEW_ANGLE', null]);   // 40th pct isn't strong; the SFY ad doesn't count
  const neck = P.planProducts({ products: products.slice(1, 2), winners, video: 1, design: 0 });
  assert.deepEqual([neck[0].move, neck[0].headline], ['HEADLINE_HOOK', 'Your Neck Is Telling Everyone Your Age']);
  const much = P.planProducts({ products, winners, video: 20, design: 20, cap: 10 });
  assert.ok(much.filter(p => p.winner?.key === 'fv1').length <= 3);           // one ad isn't briefed more than 3 times
});

test('request link: files uploaded through a link only work through that same link', () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-signing';
  const L = require('../src/lib/studio/ticketLinks');
  const id = '3f2b8c1e-9d4a-4b7e-a1c2-123456789abc';
  const signed = L.signFile(id, 'linkA_aaaaaaaaaaaaaaaa');
  assert.equal(L.readFile(signed, 'linkA_aaaaaaaaaaaaaaaa'), id);
  assert.equal(L.readFile(signed, 'linkB_bbbbbbbbbbbbbbbb'), null);          // another link can't use it
  assert.equal(L.readFile(id, 'linkA_aaaaaaaaaaaaaaaa'), null);              // a bare internal file id is refused
  assert.equal(L.readFile(`${id}.${'x'.repeat(22)}`, 'linkA_aaaaaaaaaaaaaaaa'), null);
});

test('product must-knows: Face Cream carries eye bags, dark spots and wrinkles into every Face Cream brief', () => {
  const { productNotes, DEFAULTS } = require('../src/lib/medium/config');
  const cfg = { product_notes: DEFAULTS.product_notes };
  const fc = productNotes(cfg, 'Face Cream');
  assert.equal(fc.length, 1);
  assert.match(fc[0].note, /eye bags, dark spots and wrinkles/);
  assert.equal(productNotes(cfg, 'face cream')[0].product, 'Face Cream');
  assert.equal(productNotes(cfg, 'Particle Face Cream').length, 1);       // a name that contains it
  assert.equal(productNotes(cfg, 'Starter Bundle').length, 0);
  assert.equal(productNotes(cfg, 'Neck Cream').length, 0);
  assert.equal(productNotes(cfg, null).length, 1);                        // Freeform: all of them
});

test('captain: review-attribution placeholders and reading speed are never reported — stored briefs cleaned on read', () => {
  const { cleanPreflight, notReported } = require('../src/lib/captain/brief');
  assert.equal(notReported({ found: '[First name + last initial | age, city]', fix: 'Insert the real attribution, e.g. - Mark R., Miami, FL' }), false);
  assert.equal(notReported({ found: '18 words in 4s', fix: 'Split across 31–35s / 35–39s (≤12 words each), or cut to 12 words', type: 'reading_speed' }), false);
  assert.equal(notReported({ found: 'Neck Creme', fix: 'Neck Cream', type: 'brand_name' }), true);
  const pf = { verdict: 'issues', must_fix: 2, issues: [{ severity: 'must_fix', found: '[First name + last initial | age, city]', fix: 'Insert the real attribution' }, { severity: 'must_fix', found: '18 words in 4s', fix: 'Split across…', type: 'reading_speed' }, { severity: 'should_fix', found: 'Tone', fix: 'Softer' }] };
  const c = cleanPreflight(pf);
  assert.deepEqual([c.verdict, c.must_fix, c.issues.length], ['passed', 0, 1]);
  assert.equal(cleanPreflight({ verdict: 'passed', must_fix: 0, issues: [] }).verdict, 'passed');
  assert.equal(cleanPreflight(null), null);
});

test('Monday: the update is the brief (header, concept, don\'ts, hook, script by beat, test, why) — not the evidence', () => {
  const { briefHtml } = require('../src/lib/medium/monday');
  const b = { format: 'video', lane: 'Particle', product: 'Face Cream', move: 'NEW_ANGLE', score: { total: 72 },
    fields: { video_type: 'AI Creator', sizes: ['4x5', '9x16'], duration: 40, brief: 'A 55–62 man at his bathroom sink, mid-morning light.\n\nStructure: proof-first POV hook, then the problem.',
      donts: ['Not an ad look', 'No real competitor brand on props'], hook: 'I don’t trust anything online. So I’m testing this on camera.',
      script: '0–4s — THE HOOK (talking to camera)\nSCRIPT: "I don’t trust anything online."\nVISUALS: He’s at the sink, bottle in hand.\n\n4–10s — THE PROBLEM\nSCRIPT: "Eye bags, dark spots, wrinkles."',
      test: 'Test: hook only — 3 versions.', why: 'Proof-first hooks win in men’s grooming (Upspring).' },
    evidence: { items: [{ claim: 'Men’s-grooming winners use Demo', source: 'Upspring' }] }, preflight: { verdict: 'issues', must_fix: 2 } };
  const h = briefHtml(b, 'Tomer Wilf Lezmy');
  assert.match(h, /^<p><strong>Department:<\/strong> Marketing\/Media \| <strong>Product:<\/strong> Face Cream \| <strong>Platform:<\/strong> Meta \| <strong>Type:<\/strong> AI Creator \| <strong>Sizes Needed:<\/strong> 4×5, 9×16 \| <strong>Est\. Duration:<\/strong> 40 sec<\/p>/);
  assert.match(h, /<p><strong>Video Concept<\/strong><\/p><p>A 55–62 man at his bathroom sink, mid-morning light\.<\/p><p>Structure: proof-first POV hook/);
  assert.match(h, /<li>Not an ad look<\/li>/);
  assert.match(h, /<p><strong>Hook<\/strong><\/p><p>I don’t trust anything online/);
  assert.match(h, /<p><strong>0–4s — THE HOOK \(talking to camera\)<\/strong><\/p><p><strong>SCRIPT:<\/strong> "I don’t trust anything online\."<\/p><p><strong>VISUALS:<\/strong>/);
  assert.match(h, /What we’re testing<\/strong><\/p><p>hook only — 3 versions\./);
  assert.match(h, /<em>Why: Proof-first hooks win/);
  assert.match(h, /approved by Tomer Wilf Lezmy/);
  assert.doesNotMatch(h, /Evidence|must-fix|pre-flight|score 72/);
});

test('Captain: the Figma / Frame.io link a designer posted in the updates or replies is found when the column is empty', () => {
  const { linkFromUpdates } = require('../src/lib/captain/monday');
  const updates = [
    { created_at: '2026-11-10T09:00:00Z', creator: { name: 'Lilian' }, body: '<p>Brief attached</p>', text_body: 'Brief attached', replies: [
      { created_at: '2026-11-11T12:00:00Z', creator: { name: 'Natalie' }, body: '<p>Here is the file: <a href="https://www.figma.com/design/AbCdEf1234567890/Neck-Cream?node-id=12-345&amp;t=x">Figma</a></p>', text_body: 'Here is the file: Figma' },
    ] },
    { created_at: '2026-11-11T15:00:00Z', creator: { name: 'Dan' }, body: '<p>whole file https://www.figma.com/file/ZzYyXx9876543210/Bundles</p>', text_body: 'whole file https://www.figma.com/file/ZzYyXx9876543210/Bundles', replies: [] },
  ];
  const f = linkFromUpdates(updates, 'design');
  assert.equal(f.url, 'https://www.figma.com/design/AbCdEf1234567890/Neck-Cream?node-id=12-345&t=x');   // a frame link wins over a newer whole-file link
  assert.equal(f.by, 'Natalie');
  assert.equal(linkFromUpdates([{ created_at: '2026-11-11', body: 'done → https://www.figma.com/file/ZzYyXx9876543210/Bundles.', replies: [] }], 'design').url, 'https://www.figma.com/file/ZzYyXx9876543210/Bundles');
  assert.equal(linkFromUpdates([{ created_at: '2026-11-11', body: '<a href="https://f.io/AbC12">v2</a>', replies: [] }], 'video').url, 'https://f.io/AbC12');
  assert.equal(linkFromUpdates([{ created_at: '2026-11-11', body: 'no links here', replies: [] }], 'design'), null);
});

test('Captain asset checks: an error copied from the brief stays an error, and says it came from the brief; no-op notes dropped', () => {
  const { tidy } = require('../src/lib/captain/briefed');
  // Hand Cream | Meta | Hand Cream Women LP Quote — the Supporting Text column, as written by the requester
  const item = { brief: { supporting_text: '★★★★★\n"After years of different women\'s hand creams, it was a man\'s hand cream that made the difference I\'d been looking for!"\n"Linda. E · Verified Buyer"' } };
  const out = tidy([
    { found: 'Linda. E', fix: 'Linda E.', type: 'wrong_word', severity: 'must_fix', note: 'Attribution rule is first name plus last initial.' },
    { found: '“After years of different women’s hand creams, it was a man’s hand cream that made the difference I’d been looking for!”', fix: '"After years of different women\'s hand creams, it was a man\'s hand cream that made the difference I\'d been looking for!"', type: 'baked_text', severity: 'check', note: 'fl. oz. on the label' },
    { found: 'Dark Spot Hand Creme', fix: 'Dark Spot Hand Cream', type: 'brand_name', severity: 'must_fix' },
  ], item);
  assert.equal(out.length, 2);                                   // the second note changed nothing → gone
  assert.equal(out[0].severity, 'must_fix');                       // "Linda. E" → "Linda E." is still wrong in the ad
  assert.match(out[0].note, /\(the brief has it too\)$/);
  assert.equal(out[0].from_brief, true);
  assert.deepEqual([out[1].severity, out[1].from_brief], ['must_fix', undefined]);   // a real designer typo stays a must-fix
  assert.equal(tidy([{ found: 'Linda', fix: 'Lynda', severity: 'must_fix' }], { brief: {} })[0].severity, 'must_fix');
});

test('Captain tidy: the B&A "differs from brief" that IS the brief, self-dismissed notes and per-frame duplicates go; real ones stay', () => {
  const { tidy } = require('../src/lib/captain/briefed');
  // Hand Cream Women LP B&A — Supporting Text: "Was made for men."
  const ba = tidy([{ found: 'Was made for men', fix: 'Particle Hand Cream was made for men', type: 'script_mismatch', severity: 'check', note: 'The headline has no subject. The brief says to use "Was made for men." exactly.' }],
    { brief: { supporting_text: '"Was made for men."' } });
  assert.equal(ba.length, 0);
  // Face Cream SFY Top 5 — five notes, two worth keeping
  const sfy = tidy([
    { found: 'Dermatologists Ranked 5 Face Creams for Eye Bags. One Clearly Stood Out.', fix: 'Keep headline as in sibling frames', type: 'inconsistent', severity: 'check', note: 'The render for Frame 7 matches it fine; no issue with the headline itself. Low-confidence check only.' },
    { found: 'See how the options compare →', fix: 'See how the most talked-about options compared.', type: 'script_mismatch', severity: 'check', note: '1x1 CTA wording differs from the brief subhead.', node_id: 'a', frame_id: 'f1' },
    { found: 'See how the options compare →', fix: 'See how the most talked-about options compared.', type: 'script_mismatch', severity: 'check', note: 'Same as Frame 1.', node_id: 'b', frame_id: 'f2' },
    { found: 'See how the most talked-about options compared', fix: 'See how the most talked-about options compared.', type: 'inconsistent', severity: 'check', note: 'Missing end period.' },
    { found: 'See how the most talked-about options compared', fix: 'The highest-rated option wasn’t the one we expected.', type: 'size_mismatch', severity: 'must_fix', note: 'Variation B headline paired with Variation A subhead.' },
  ], { brief: { supporting_text: 'Variation A — Headline: Dermatologists Ranked 5 Face Creams for Eye Bags. One Clearly Stood Out. Subhead: See how the most talked-about options compared.\nVariation B — Subhead: The highest-rated option wasn’t the one we expected.' } });
  // 18 Nov 2026 — the brief is read for intent: "See how the options compare →" for the brief's subhead is wording → no note
  // 23 Nov 2026 — copy approved on the ticket isn't second-guessed: "Missing end period" on the brief's own subhead goes too
  assert.equal(sfy.length, 1);
  assert.ok(!sfy.some(i => i.type === 'script_mismatch' || i.type === 'inconsistent'));
  assert.deepEqual([sfy[0].type, sfy[0].severity, sfy[0].from_brief], ['size_mismatch', 'must_fix', undefined]);   // wrong variant isn't "the brief's mistake"
  assert.doesNotMatch(sfy[0].note, /the brief has it too/);
  // the same real problem in two frames → one note
  const dup = tidy([{ found: 'recieve', fix: 'receive', type: 'spelling', severity: 'must_fix', note: 'typo', frame_id: 'f1' }, { found: 'recieve', fix: 'receive', type: 'spelling', severity: 'must_fix', note: 'typo', frame_id: 'f2' }], null);
  assert.equal(dup.length, 1); assert.match(dup[0].note, /\(also in 1 more frame\)$/);
  // a missing CTA still is one
  assert.equal(tidy([{ found: 'No CTA in any frame', fix: 'Add "Shop Now"', type: 'script_mismatch', severity: 'check', note: 'The brief asks for a CTA — missing CTA in every frame' }], null).length, 1);
});

// ── Product: Medium writes the Product dropdown only (Product (old) locked, 13 Dec 2026) and reads the dropdown first ──
test('Monday: Medium writes the product to the Product dropdown only, with its own labels — never Product (old)', () => {
  const M = require('../src/lib/medium/monday');
  const labels = {
    label9: ['Neck Cream', 'Face Cream'], dropdown_mm8qh5b: ['Neck Cream', 'Face Cream', 'Bone & Joint', 'Testosterone and Hormone'],
    dropdown_mm8q7ysv: ['Face Cream', 'Antifungal Foot Treatment'], label: ['Marketing/Media'], status_1__1: ['Marketing'], single_selectu06tevn: ['Meta'], single_selectrz7230p: ['Meta'],
  };
  const b = { format: 'video', lane: 'Particle', product: 'Neck Cream', ticket_name: 'Neck Cream | Meta | Medium | Mirror', fields: { brief: 'A man…' } };
  const both = M.columnValues(b, { labels });
  assert.equal(both.values.label9, undefined);
  assert.deepEqual(both.values.dropdown_mm8qh5b, { labels: ['Neck Cream'] });
  assert.deepEqual(both.skipped, []);
  // Ashford's Bone & Joint exists only in the new dropdown — no unknown label sent to label9, nothing skipped
  const ashford = M.columnValues({ ...b, product: 'Bone & Joint' }, { labels });
  assert.equal(ashford.values.label9, undefined);
  assert.deepEqual(ashford.values.dropdown_mm8qh5b, { labels: ['Bone & Joint'] });
  assert.deepEqual(ashford.skipped, []);
  // Design board: its own dropdown id
  const design = M.columnValues({ ...b, format: 'design', product: 'Antifungal Foot Treatment' }, { labels });
  assert.deepEqual(design.values.dropdown_mm8q7ysv, { labels: ['Antifungal Foot Treatment'] });
  assert.equal(design.values.label9, undefined);
  assert.equal(design.values.dropdown_mm8qh5b, undefined);
  // on neither column → nothing written, reported once
  const none = M.columnValues({ ...b, product: 'Mystery Serum' }, { labels });
  assert.equal(none.values.label9, undefined);
  assert.equal(none.values.dropdown_mm8qh5b, undefined);
  assert.equal(none.skipped.filter(s => /Mystery Serum/.test(s)).length, 1);
});

test('corpus: the exemplar product comes from the Product dropdown, then Product (old)', () => {
  const { toRow } = require('../src/lib/medium/corpus');
  const { DEFAULTS } = require('../src/lib/medium/config');
  const item = (cvs) => ({ id: 2, name: 'Gravité | Ulta Launch | Meta | Static 4', created_at: '2026-11-10T10:00:00Z', updates: [],
    column_values: [{ id: 'people_Mjj2RrZM', text: 'Lilian Krumholz' }, { id: 'long_textpvqldjpg', text: 'Copy the layout exactly, swap the product.' }, ...cvs] });
  assert.equal(toRow('design', item([{ id: 'label9', text: 'Hair Gummies' }, { id: 'dropdown_mm8q7ysv', text: 'Gravité' }]), DEFAULTS).product, 'Gravité');
  assert.equal(toRow('design', item([{ id: 'label9', text: 'Neck Cream' }, { id: 'dropdown_mm8q7ysv', text: null }]), DEFAULTS).product, 'Neck Cream');
  assert.equal(toRow('design', item([{ id: 'label9', text: null }]), DEFAULTS).product, null);
});

// ── Clearstep (12 Nov 2026): a separate brand — its tickets never teach Particle's house style ──
test('test brands: Clearstep tickets are a separate brand, by name, campaign, product or Brands column', () => {
  const C = require('../src/lib/medium/classify');
  const { DEFAULTS, withDefaultBrands } = require('../src/lib/medium/config');
  const reg = DEFAULTS.test_brands;
  assert.equal(C.testBrandOf({ name: 'Clearstep | Antifungal Foot Treatment | Meta | 48 Hours' }, reg), 'Clearstep');
  assert.equal(C.testBrandOf({ name: 'Meta — Meet Urea', product: 'Antifungal Nail Repair' }, reg), 'Clearstep');
  assert.equal(C.testBrandOf({ name: 'Meta — 2 Days', campaign: 'Clearstep Launch' }, reg), 'Clearstep');
  assert.equal(C.testBrandOf({ name: 'Meta — anything', brandColumn: 'Clearstep' }, []), 'Clearstep');
  assert.equal(C.testBrandOf({ name: 'Face Cream | Meta | Split Face', product: 'Face Cream' }, reg), null);
  // a panel that saved its brand list before Clearstep existed still gets it; saved entries are kept
  const saved = withDefaultBrands({ test_brands: [{ name: 'Ashford', tokens: ['ashford', 'house ashford'], campaigns: [], products: [] }] });
  assert.deepEqual(saved.test_brands.map(b => b.name).sort(), ['Ashford', 'Biomella', 'Blurr', 'Clearstep', 'Levitas']);
  assert.deepEqual(saved.test_brands.find(b => b.name === 'Ashford').tokens, ['ashford', 'house ashford']);
});

test('corpus: a Video ticket reads the Brands column too', () => {
  const { toRow } = require('../src/lib/medium/corpus');
  const { DEFAULTS } = require('../src/lib/medium/config');
  const row = toRow('video', { id: 3, name: 'Meta — Foot Story', created_at: '2026-11-12T10:00:00Z', updates: [],
    column_values: [{ id: 'person', text: 'Lilian Krumholz' }, { id: 'color_mm8q1bam', text: 'Clearstep' }, { id: 'long_text_mkn8c1ax', text: 'A man in his 50s takes off his socks at the gym bench and looks at his feet, embarrassed.' }] }, DEFAULTS);
  assert.equal(row.excluded, true);
  assert.match(row.exclude_reason, /Clearstep/);
});

test('brand websites: a store that isn\'t open yet is recognised, and its cookie is kept', () => {
  const S = require('../src/lib/captain/site');
  assert.ok(S.SITES.some(s => s.brand === 'Clearstep' && s.url === 'https://goclearstep.com'));
  assert.equal(S.lockedPage({ url: 'https://goclearstep.com/password' }), true);
  assert.equal(S.lockedPage({ url: 'https://goclearstep.com/' }), false);
  assert.equal(S.lockedPage({ url: 'https://goclearstep.com/products/password-reset-kit' }), false);
  assert.equal(S.lockedPage({}), false);
  assert.equal(S.cookieHeader(['storefront_digest=abc123; path=/; HttpOnly', '_shopify_s=xyz; Expires=Thu, 01 Jan 2027 00:00:00 GMT', 'junk']), 'storefront_digest=abc123; _shopify_s=xyz');
  assert.equal(S.cookieHeader([]), '');
});

test('Medium → Monday: a refused column is left out and named — the ticket is still made (13 Dec 2026, Higgsfield story films)', async () => {
  const monday = require('../src/lib/monday');
  const { createItem } = require('../src/lib/medium/monday');
  const real = monday.mondayQuery;
  const calls = [];
  const no = () => Object.assign(new Error('User unauthorized to perform action'), { name: 'MondayError' });
  try {
    monday.mondayQuery = async (q, vars, opts = {}) => {
      if (q.includes('create_item')) {
        const vals = JSON.parse(vars.v);
        calls.push(['create', opts.token || 'cp', Object.keys(vals).length]);
        if (Object.keys(vals).length) throw no();   // a restricted column in there: refused for everyone
        return { create_item: { id: '555' } };
      }
      if (q.includes('boards(ids')) return { boards: [{ columns: [{ id: 'label9', title: 'Product (old)' }, { id: 'text_a', title: 'Hook' }] }] };
      const vals = JSON.parse(vars.v);
      calls.push(['fill', Object.keys(vals)[0]]);
      if (vals.label9) throw no();
      return { change_multiple_column_values: { id: vars.i } };
    };
    const r = await createItem({ boardId: '1', group: 'g', name: 'T', values: { label9: { index: 105 }, text_a: 'Hi' }, token: 'their-token' });
    assert.equal(r.id, '555');
    assert.equal(r.as_user, false);
    assert.deepEqual(calls, [['create', 'their-token', 2], ['create', 'cp', 2], ['create', 'cp', 0], ['fill', 'label9'], ['fill', 'text_a']]);
    assert.equal(r.skipped.length, 1);
    assert.match(r.skipped[0], /^Product \(old\)/);
    // a real problem (a bad value) still fails the send
    monday.mondayQuery = async () => { throw new Error('ColumnValueException: invalid value'); };
    await assert.rejects(createItem({ boardId: '1', group: 'g', name: 'T', values: { a: 1 } }), /invalid value/);
  } finally { monday.mondayQuery = real; }
});

