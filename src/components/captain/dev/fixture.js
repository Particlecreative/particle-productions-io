// Local-dev fixture for Captain Caption HQ (vite dev without VITE_CAPTAIN_LIVE=1). Based on the real first test:
// the RESELLERS hooks where Gemini caught "CUSTUMER" and lowercase "particle".
const now = Date.now();
const ago = (min) => new Date(now - min * 60000).toISOString();

const issuesH1 = [
  { id: 1, idx: 0, start_s: 0, end_s: 2, frame: 1, duration_frames: 48, found: 'SAVE 10$ ON PARTICLE?', fix: 'Bought Particle from a reseller to save a few bucks?', type: 'script_mismatch', severity: 'check', note: 'Opening hook differs from the brief' },
  { id: 2, idx: 1, start_s: 1, end_s: 2, frame: 25, duration_frames: 24, found: '10$', fix: '$10', type: 'spelling', severity: 'must_fix', note: 'Currency symbol goes before the number' },
  { id: 3, idx: 2, start_s: 7.5, end_s: 8.5, frame: 181, duration_frames: 24, found: 'CUSTUMER', fix: 'CUSTOMER', type: 'spelling', severity: 'must_fix', note: null, comment_id: 'c1', feedback: 'good_catch' },
  { id: 4, idx: 3, start_s: 26.5, end_s: 28.5, frame: 637, duration_frames: 48, found: 'CUSTUMER', fix: 'CUSTOMER', type: 'spelling', severity: 'must_fix', note: null, comment_id: 'c2' },
  { id: 5, idx: 4, start_s: 31, end_s: 33.5, frame: 745, duration_frames: 60, found: 'particle', fix: 'Particle', type: 'brand_name', severity: 'must_fix', note: 'House rule: always capitalised' },
];

// A brief from Medium, checked before production (brief pre-flight)
const briefLines = [
  { id: 'l1', kind: 'headline', version: 'V1', size: '9x16', text: 'Your neck ages faster than your face — fix it', start: null, end: null, lang: 'en' },
  { id: 'l2', kind: 'super', version: null, size: null, text: 'The skin on your neck has fewer oil glands, so it thins first and nobody treats it', start: 0, end: 3, lang: 'en' },
  { id: 'l3', kind: 'subtitle', version: 'V2', size: null, text: 'Firms, lifts and moisturises in one night', start: null, end: null, lang: 'en' },
  { id: 'l4', kind: 'code', version: null, size: null, text: 'USE CODE: BLACK30 · Ends Dec 1', start: null, end: null, lang: 'en' },
  { id: 'l5', kind: 'price', version: null, size: null, text: '$59 → $42', start: null, end: null, lang: 'en' },
  { id: 'l6', kind: 'cta', version: null, size: null, text: 'Shop Now', start: null, end: null, lang: 'en' },
];
const briefIssues = [
  { id: 101, idx: 0, line_id: 'l1', found: '45 characters', fix: 'At most 32 for the headline in 9x16 — cut 13', type: 'fit', severity: 'must_fix', rule: 'Layout limit: 5 Bucks. 5 Problems.' },
  { id: 102, idx: 1, line_id: 'l2', found: '17 words in 3s', fix: 'Split across 0–3s / 3–6s (≤9 words each), or cut to 9 words', type: 'reading_speed', severity: 'must_fix', rule: 'Max ~3 words/second' },
  { id: 103, idx: 2, line_id: 'l3', found: 'moisturises', fix: 'moisturizes', type: 'spelling', severity: 'must_fix', rule: 'Spelling (US English)' },
  { id: 104, idx: 3, line_id: 'l3', found: 'in one night', fix: 'Use an approved claim, or add this one to the claims sheet', type: 'claim', severity: 'must_fix', rule: 'Claims sheet — no overnight results' },
  { id: 105, idx: 4, line_id: 'l4', found: 'BLACK30', fix: 'XMAS30', type: 'leftover_code', severity: 'must_fix', rule: 'Leftover code from Black Friday 2026' },
  { id: 106, idx: 5, line_id: 'l4', found: 'Dec 1', fix: 'Dec 21', type: 'leftover_date', severity: 'must_fix', rule: 'Leftover date from Black Friday 2026' },
  { id: 107, idx: 6, line_id: 'l5', found: '$42', fix: '$41.30', type: 'price', severity: 'must_fix', rule: 'List $59.00 × (1 − 30%) = $41.30' },
  { id: 108, idx: 7, line_id: null, found: 'No code on V2', fix: 'Add “USE CODE: XMAS30”', type: 'missing_code', severity: 'check', rule: 'Code + end date on every asset' },
];

const SAMPLE_REF = 'https://storage.googleapis.com/spring-assets-prod/images/afdd1598-1b12-4b42-8e87-722038c38c6d_570810726_25185427484477995_552842309205868905_n.jpg';
const checks = [
  { id: '66666666-6666-4666-8666-666666666666', reference_image: SAMPLE_REF, discipline: 'brief', status: 'issues', trigger: 'medium', item_name: 'Neck Cream | Christmas 2026 | Meta | 5 Bucks. 5 Problems. — Medium', product: 'Neck Cream', campaign: 'Christmas 2026', person: 'Medium', deliverable: '6 lines · 5 Bucks. 5 Problems.', scope_reason: 'Brief pre-flight · Particle', engine: 'claude', model: 'claude-sonnet-5-5', issue_count: 8, cost_usd: 0.014, duration_ms: 9200, created_at: ago(3), asset: { brief_id: 'mb_123', lane: 'Particle', brand: 'Particle', board: 'design', layout_ref: '5 Bucks. 5 Problems.', offer: { tier: 30, code: 'XMAS30', ends: '2026-12-21' }, lines: 6 },
    top_issues: briefIssues.slice(0, 4).map(({ idx, found, fix, type, severity }) => ({ idx, found, fix, type, severity })) },
  { id: '11111111-1111-4111-8111-111111111111', discipline: 'video', status: 'issues', trigger: 'manual', board_id: '5433027071', item_id: '12818442030', item_name: 'Face Cream | Meta | Claude | COPYCAT Campaign | RESELLERS', department: 'Marketing/Media', product: 'Face Cream', person: 'Omri Tabachnik', scope_reason: 'Department: Marketing/Media', deliverable: 'Version 1 · 16x9', round: 2, engine: 'gemini', model: 'gemini-3.8-flash', issue_count: 5, cost_usd: 0.021, duration_ms: 16400, posting: 'test', posted_at: ago(4), created_at: ago(5), asset: { view_url: 'https://next.frame.io/' }, top_issues: issuesH1.map(({ idx, found, fix, type, severity }) => ({ idx, found, fix, type, severity })) },
  { id: '22222222-2222-4222-8222-222222222222', discipline: 'video', status: 'running', trigger: 'manual', item_name: 'Face Cream | Meta | Claude | COPYCAT Campaign | RESELLERS', deliverable: 'Version 2 · 16x9', round: 2, person: 'Omri Tabachnik', product: 'Face Cream', issue_count: 0, created_at: ago(1), asset: {} },
  { id: '33333333-3333-4333-8333-333333333333', discipline: 'video', status: 'skipped', skip_reason: 'TV project (Department: TV)', trigger: 'review', item_name: 'Face Cream | Claude | The Hunt TV commercial Offline', department: 'TV', issue_count: 0, created_at: ago(90), asset: {} },
  { id: '44444444-4444-4444-8444-444444444444', discipline: 'video', status: 'passed', trigger: 'for_approval', item_name: 'Gravité | Meta | Summer Nights | Hook test', deliverable: 'Version 1 · 9x16', round: 3, person: 'Yael Ben-Dor', product: 'Gravité', model: 'gemini-3.8-flash', issue_count: 0, cost_usd: 0.018, duration_ms: 15100, created_at: ago(240), asset: {} },
  { id: '55555555-5555-4555-8555-555555555555', discipline: 'video', status: 'error', trigger: 'review', item_name: 'Deodorant | Meta | Gym bag', deliverable: 'Version 1 · 4x5', round: 1, error: 'Frame.io has no playable copy of this file yet', issue_count: 0, created_at: ago(600), asset: {} },
];

const brain = [
  ...['Particle', 'Face Cream', 'Instant Eye Firming Cream', 'Anti Gray Serum', 'Gravité', 'Deodorant'].map((t, i) => ({ id: i + 1, type: 'term', title: t, content: null, discipline: 'both', active: true, status: 'approved', source: 'seed', added_by: 'spec', created_at: ago(2000) })),
  { id: 20, type: 'rule', title: 'Particle is always capitalised', content: 'The brand name “Particle” is ALWAYS capitalised, even inside lowercase-style subtitles.', discipline: 'both', active: true, status: 'approved', source: 'seed', added_by: 'Tomer Wilf Lezmy', created_at: ago(1000) },
  { id: 21, type: 'rule', title: 'Currency symbol before the number', content: 'Prices use US formatting: “$10”, never “10$”.', discipline: 'both', active: true, status: 'approved', source: 'seed', added_by: 'Tomer Wilf Lezmy', created_at: ago(1000) },
  { id: 30, type: 'do_not_flag', title: 'gonna', content: 'Marked “not a typo”', discipline: 'video', active: true, status: 'pending', source: 'feedback', added_by: 'Omer Barak', created_at: ago(30) },
  { id: 40, type: 'rule', title: 'No period at the end of on-screen text', content: 'Captions and on-screen lines never end with a full stop, unless they contain two sentences.', discipline: 'both', active: true, status: 'pending', source: 'import', added_by: 'History import', created_at: ago(5),
    evidence: { count: 64, reviewers: ['Aviad Eilam', 'Lilian Krumholz'], products: [], confidence: 'high', examples: [
      { id: 1, source: 'frameio', author: 'Aviad Eilam', product: 'Deodorant', text: 'Remove the period', found: 'Stay fresh all day.', fix: 'Stay fresh all day', outcome: 'fixed' },
      { id: 2, source: 'figma', author: 'Aviad Eilam', product: null, text: 'Remove quotation mark', found: null, fix: null, outcome: 'cant_tell' }] } },
  { id: 41, type: 'term', title: 'Gravité', content: 'Often written without the accent (“Gravite”).', discipline: 'both', active: true, status: 'pending', source: 'import', added_by: 'History import', created_at: ago(5),
    evidence: { count: 14, reviewers: ['Aviad Eilam'], products: ['Gravité'], confidence: 'high', examples: [{ id: 3, source: 'frameio', author: 'Aviad Eilam', product: 'Gravité', text: '*Gravité', found: 'Gravite', fix: 'Gravité', outcome: 'fixed' }] } },
  { id: 42, type: 'learned', title: 'Price Goes Back Up November 23', content: 'Holiday price line used on Ab Firming Cream designs.', discipline: 'design', active: true, status: 'pending', source: 'import', added_by: 'History import', created_at: ago(5),
    evidence: { count: 3, reviewers: ['Lilian Krumholz'], products: ['Ab Firming Cream'], confidence: 'medium', possibly_expired: true, examples: [] } },
  { id: 50, type: 'offer', title: 'Christmas 2026', content: 'Code XMAS30 · 30% off · 2026-12-10 → 2026-12-21', data: { code: 'XMAS30', tiers: [30], starts: '2026-12-10', ends: '2026-12-21' }, discipline: 'both', active: true, status: 'approved', source: 'manual', added_by: 'Tomer', created_at: ago(60), scope: {} },
  { id: 51, type: 'price', title: 'Neck Cream', content: 'List price $59.00', data: { list_price: 59, currency: 'USD' }, discipline: 'both', active: true, status: 'approved', source: 'manual', added_by: 'Tomer', created_at: ago(60), scope: { brand: 'Particle' } },
  { id: 52, type: 'layout_limit', title: '5 Bucks. 5 Problems.', content: 'headline · 9x16 · 32 chars\nheadline · 4x5 · 40 chars', data: { limits: [{ kind: 'headline', size: '9x16', max: 32 }, { kind: 'headline', size: '4x5', max: 40 }] }, discipline: 'design', active: true, status: 'approved', source: 'manual', added_by: 'Tomer', created_at: ago(60), scope: {} },
  { id: 53, type: 'claim', title: 'Firms, lifts and moisturizes', content: null, discipline: 'both', active: true, status: 'approved', source: 'manual', added_by: 'Tomer', created_at: ago(60), scope: { brand: 'Particle', product: 'Neck Cream' } },
  { id: 54, type: 'rule', title: 'SFY CTA', content: 'Science For You ads end on “SEE WHY IT WON →”, never “Shop Now”.', discipline: 'both', active: true, status: 'approved', source: 'manual', added_by: 'Tomer', created_at: ago(60), scope: { lane: 'SFY' } },
  { id: 43, type: 'insight', title: 'Keep the bottle on screen while stats show', content: 'When claims or percentages appear, keep the product visible instead of cutting to stock footage.', discipline: 'video', active: true, status: 'pending', source: 'import', added_by: 'History import', created_at: ago(5),
    evidence: { count: 9, reviewers: ['Lilian Krumholz'], products: ['Face Cream', 'Instant Eye Firming Cream'], confidence: 'medium', examples: [] } },
];

const settings = {
  triggers: { video: { first: ['Review'], second: ['For Approval'] }, design: { first: ['Quality Check'], second: ['For Approval'] } },
  done_statuses: ['Completed', 'Upload Complete'],
  scope: { video_departments: ['Marketing/Media', 'Socials', 'Website', 'Retention'], design_departments: ['Marketing', 'Socials', 'Website', 'Email'], title_keywords: ['Meta'], tv_departments: ['TV'], tv_types: ['TV'] },
  auto_versions: { video: true, design: true },
  engines: { video: { engine: 'gemini', model: 'gemini-3.8-flash' }, design: { engine: 'claude', model: 'claude-sonnet-5-5' } },
  second_opinion: { video: false, design: false }, max_reference_images: 4, insights: true,
  posting: { mode: 'test', test_frameio_folders: ['d2acf872'], test_figma_files: ['qTzVZh3p4cEXc6OiK24sUY'], test_monday_items: [] },
  autopilot: { mode: 'off', notes_only: false, notes_only_for: [{ id: '1', name: 'Sample Requester' }, { id: '2', name: 'Demo Person' }], first_clean_to: 'Approved', fixes_status: 'Fixes Round', approved_status: 'Approved', max_rounds: 3, start_delay_min: 3, wait_new_version_min: 60, test_items: [] },
  worker: { concurrency: 1 },
  price_list: { url: 'https://docs.google.com/spreadsheets/d/FAKE-SAMPLE-SHEET-0000000000/edit', enabled: true, ping: [{ id: '2', name: 'Demo Person' }] },
};

export function fixtureCall(path, { method = 'GET', body } = {}) {
  const p = path.split('?')[0];
  if (p === '/status') return { frameio: { configured: true, connected: false }, figma: { configured: true, connected: true, user_name: 'Captain Caption' }, monday: { configured: false, connected: false }, gemini: { configured: true }, anthropic: { configured: true }, worker: { alive: true, at: new Date().toISOString() }, posting: settings.posting, engines: settings.engines, queue: { done: 4 } };
  if (p === '/export/email') {
    const brand = new URLSearchParams(path.split('?')[1] || '').get('brand') || 'Particle';
    return { filename: `captain-caption-email-proofreader-${brand.toLowerCase()}.md`, brand, exported_at: new Date().toISOString().slice(0, 10),
      md: `---\nname: captain-caption-email-proofreader\n---\n\n# Captain Caption — email proofreader (${brand})\n\n(dev sample — the real file is built from the Brain on the server)\n`,
      counts: { terms: 42, rules: 18, learned: 31, do_not_flag: 6, mistakes: 24, offers: 2, ended: 5, prices: 14, claims: 9, website: true, left_out: 7, video_checks: 310, design_checks: 220 } };
  }
  if (p === '/jobs') return { jobs: [{ id: 9, kind: 'video_check', status: 'running' }] };
  if (p === '/checks') {
    const q = new URLSearchParams(path.split('?')[1] || '');
    let list = checks;
    if (q.get('status')) list = list.filter(c => q.get('status').split(',').includes(c.status));
    if (q.get('q')) { const s = q.get('q').toLowerCase(); list = list.filter(c => JSON.stringify(c).toLowerCase().includes(s)); }
    return { total: list.length, checks: list };
  }
  if (p.startsWith('/checks/') && !p.endsWith('/rerun')) {
    const c = checks.find(x => x.id === p.split('/')[2]) || checks[0];
    if (c.discipline === 'brief') {
      return {
        check: { ...c, raw: { request: { brief_id: 'mb_123', lines: briefLines, product: 'Neck Cream', campaign: 'Christmas 2026', offer: c.asset.offer }, notes: ['No article text was sent — claims weren’t checked against the article'], claims: [{ line_id: 'l3', claim: 'Firms, lifts and moisturises in one night', in_sheet: 'no', in_article: 'n/a', note: 'no overnight results' }] } },
        issues: briefIssues,
        events: [{ id: 1, created_at: c.created_at, message: 'Checking brief “Neck Cream · Christmas 2026” (6 lines)' }, { id: 2, created_at: c.created_at, message: 'Brief: 7 must-fix issues' }],
        references: [{ kind: 'winner', key: 'w1', label: 'Gravite Deodorant product shoot image 1 headline 1 text Gravite Fans', format: 'static', image: SAMPLE_REF, link: null,
          headline: 'Gravité Deodorant for Men: Smell Great, Feel Invincible', stats: { roas: 4.95, spend: 2978, purchases: 159, percentile: 99, account: 'Particle Body', campaign: null } }],
        medium: { id: 'b2', status: 'PENDING_REVIEW', monday_refs: null },
      };
    }
    return {
      check: { ...c, monday_url: c.item_id ? `https://particle-for-men.monday.com/boards/5433027071/pulses/${c.item_id}` : null, raw: c.status === 'issues' ? { on_screen_text: [{ start: 0.5, text: 'SAVE 10$ ON PARTICLE?' }, { start: 2.5, text: 'IT MIGHT COST YOU MORE' }, { start: 7.5, text: 'TO THE NEXT CUSTUMER' }, { start: 26.5, text: 'DEDICATED CUSTUMER SUPPORT' }], voiceover: [{ start: 0.4, text: 'Save ten dollars on Particle?' }, { start: 3.9, text: 'Here’s the problem.' }], issues: [] } : {}, usage: { promptTokenCount: 29448 } },
      issues: c.status === 'issues' ? issuesH1 : [],
      events: [{ id: 1, created_at: c.created_at, message: 'Checking Version 1 · 16x9 round 2' }, { id: 2, created_at: c.created_at, message: 'Posted 5 Frame.io comment(s)' }],
    };
  }
  if (p.endsWith('/rerun')) return { queued: true };
  if (p.startsWith('/issues/')) return { ok: true, learned: body?.feedback === 'not_a_typo' ? 99 : null };
  if (p === '/check') return { queued: true, job_id: 10 };
  if (p === '/check-brief') {
    const lines = (body?.lines || []).map((l, i) => ({ ...l, id: l.id || `l${i + 1}` }));
    const bad = lines.find(l => /recieve|moisturises/i.test(l.text));
    return { verdict: bad ? 'issues' : 'passed', check_id: checks[0].id, lines_checked: lines.length, must_fix: bad ? 1 : 0, notes: body?.layout_ref ? [`No layout limits stored for “${body.layout_ref}” — fit not checked`] : [],
      issues: bad ? [{ id: 1, line_id: bad.id, found: 'moisturises', fix: 'moisturizes', type: 'spelling', severity: 'must_fix', rule: 'Spelling (US English)' }] : [], claims: [] };
  }
  if (p === '/insights') {
    return { days: 90, approved_items: 12, overrides: 1,
      stages: [{ discipline: 'brief', checks: 48, with_issues: 21, issues: 63, cost: 0.71 }, { discipline: 'video', checks: 212, with_issues: 96, issues: 301, cost: 6.4 }, { discipline: 'design', checks: 133, with_issues: 51, issues: 118, cost: 9.3 }],
      types: [
        { discipline: 'brief', type: 'spelling', severity: 'must_fix', n: 14, good: 6, wrong: 1 }, { discipline: 'brief', type: 'reading_speed', severity: 'must_fix', n: 11, good: 3, wrong: 0 },
        { discipline: 'brief', type: 'leftover_code', severity: 'must_fix', n: 5, good: 2, wrong: 0 }, { discipline: 'brief', type: 'price', severity: 'must_fix', n: 4, good: 1, wrong: 0 },
        { discipline: 'brief', type: 'claim', severity: 'must_fix', n: 9, good: 2, wrong: 2 }, { discipline: 'brief', type: 'fit', severity: 'must_fix', n: 8, good: 0, wrong: 0 },
        { discipline: 'video', type: 'spelling', severity: 'must_fix', n: 120, good: 40, wrong: 9 }, { discipline: 'video', type: 'brand_name', severity: 'must_fix', n: 44, good: 12, wrong: 3 },
        { discipline: 'video', type: 'script_mismatch', severity: 'check', n: 60, good: 8, wrong: 11 }, { discipline: 'video', type: 'brief_mismatch', severity: 'check', n: 6, good: 2, wrong: 0 },
        { discipline: 'design', type: 'spelling', severity: 'must_fix', n: 51, good: 20, wrong: 4 }, { discipline: 'design', type: 'inconsistent', severity: 'must_fix', n: 22, good: 5, wrong: 1 },
      ] };
  }
  if (p === '/brain/brand-sort') return method === 'POST' ? { queued: true } : { status: 'done', items: 301, cost_usd: 0.14, finished_at: new Date().toISOString(), proposals: [
    { id: 18, type: 'insight', title: 'Proofread every bottle label and on-image word', status: 'approved', from: 'Particle', to: 'any', why: 'general proofreading craft' },
    { id: 197, type: 'learned', title: 'Vitamine → Vitamin', status: 'approved', from: 'Particle', to: 'any', why: 'ordinary spelling' },
    { id: 242, type: 'learned', title: '/ → • in feature lists', status: 'approved', from: 'Particle', to: 'any', why: 'house formatting' },
    { id: 229, type: 'learned', title: 'Shop Now → נסה עכשיו', status: 'approved', from: 'any', to: 'Particle', why: "Particle's Hebrew CTA" },
    { id: 538, type: 'do_not_flag', title: 'but the spots fade and your hands stop giving away your age.', status: 'pending', from: 'any', to: 'Biomella', why: 'a Biomella ad line kept on purpose' },
  ] };
  if (p === '/brain/brand-sort/apply') return { changed: (body?.changes || []).length };
  if (p === '/brain') return method === 'POST' ? { item: body } : { items: brain };
  if (p.startsWith('/brain/')) return { ok: true };
  if (p === '/settings') {
    if (method === 'PUT') Object.assign(settings, { ...body, posting: { ...settings.posting, ...(body?.posting || {}) }, autopilot: { ...settings.autopilot, ...(body?.autopilot || {}) } });
    return { settings };
  }
  // sample decisions (local dev only)
  if (p === '/price-list') return { url: settings.price_list.url, enabled: true, ping: settings.price_list.ping, from: 'sheet', fetched_at: new Date().toISOString(), error: null,
    products: [{ name: 'Sample Cream', price: 69, sale25: 51.75, original: null, subscription: null }, { name: 'Demo Bundle', price: 109, sale25: 81.75, original: 118, subscription: 89 }] };
  if (p === '/price-sweep' && method === 'POST') return { id: 'fake-sweep' };
  if (p.startsWith('/price-sweep/')) return { id: 'fake-sweep', state: 'done', done: 3, total: 3, result: { match: 'Sample Sale', dry: true, totals: { tickets: 3, checked: 2, with_wrong_prices: 1, wrong_prices: 2, skipped: 1, errors: 0, not_read: 0 },
    items: [
      { id: '1', name: 'Sample Cream | Sample Sale | Meta | Hero', discipline: 'design', status: 'Quality Check', person: 'Fake Designer', monday_url: '#', pct: 25, products: ['Sample Cream'], issues: [{ where: '9x16', found: '$59', fix: '$69', note: 'the full (struck-through) price doesn’t match the price sheet', rule: 'Sample Cream: $69 · 25% off = $51.75 ($52)' }, { where: '9x16', found: '$44', fix: '$52', note: 'doesn’t match 25% off the price sheet', rule: 'Sample Cream: $69 · 25% off = $51.75 ($52)' }] },
      { id: '2', name: 'Demo Bundle | Sample Sale | Meta | Hero', discipline: 'design', status: 'Completed', pct: 25, products: ['Demo Bundle'], issues: [] },
      { id: '3', name: 'Demo Bundle | Sample Sale | Meta | Video', discipline: 'video', status: 'Pending', skipped: 'No Frame.io link yet' },
    ] } };
  if (p === '/people') return { people: [{ id: '1', name: 'Sample Requester' }, { id: '2', name: 'Demo Person' }, { id: '3', name: 'Test Editor' }, { id: '4', name: 'Fake Designer' }] };
  if (p === '/autopilot/backfill') return { queued: 10, waiting: 10 };
  if (p === '/autopilot') return {
    waiting: 10, waiting_by: { Review: 1, 'For Approval': 4, 'Quality Check': 5 },
    recent: [
      { board_id: '5433027071', item_id: '1', item_name: 'Face Cream | Meta | Absorbs Fast', discipline: 'video', rounds: 2, needs_person: false, url: '#', updated_at: ago(12), last: { from: 'For Approval', to: 'Approved', must_fix: 0, notes: 2, why: 'Review 2: every must-fix is fixed (2 “please check” notes left for the editor to judge)' } },
      { board_id: '8036329818', item_id: '2', item_name: 'NeoRoot | Proof-First Statics | Meta | Red Circles', discipline: 'design', rounds: 1, needs_person: false, url: '#', updated_at: ago(40), last: { from: 'Quality Check', to: 'Fixes Round', must_fix: 3, notes: 1, why: 'Review 1: 3 must-fixes — back to the editor (1 “please check” note left for the editor to judge)' } },
    ],
    needs_person: [
      { board_id: '5433027071', item_id: '3', item_name: 'Ab Firming Cream | Timeline Videos | Meta | Day 1 To Day 90', discipline: 'video', rounds: 3, url: '#', updated_at: ago(90), last: { from: 'For Approval', to: null, must_fix: 1, why: 'Review 3: still 1 must-fix after 3 rounds — left for a person' } },
    ],
  };
  if (p === '/import') return { run: { id: 1, status: 'done', since: '2025-01-01', started_at: ago(400), finished_at: ago(200), plan: { frameio: { items: 1463 }, figma: { files: 12, items: 1081 }, learn: { phase: 'video', cost: { classify: 4.82, total: 4.82 }, counts: [{ source: 'frameio', cat: 'text', n: 3702, fixed: 0 }, { source: 'frameio', cat: 'creative', n: 5010 }, { source: 'figma', cat: 'text', n: 1405 }] } } }, progress: { done: 1476, all: 1476, failed: 0 }, assets: [{ source: 'frameio', n: 1180, items: 306 }, { source: 'figma', n: 480, items: 480 }], comments: [{ source: 'frameio', n: 2410, authors: 9 }, { source: 'figma', n: 1302, matched: 1104, authors: 7 }], authors: [{ author: 'Anton Shpakovskiy', n: 812 }, { author: 'Lilian Krumholz', n: 640 }, { author: 'Tomer Wilf Lezmy', n: 377 }], estimate: { total: 12.4 } };
  if (p === '/import/start') return { queued: true };
  if (p === '/frameio/connect') return { url: '#' };
  return {};
}
