// SWIPE 🃏 — local preview data. Every ticket, person and section here is made up; pages are laid out like the real
// MEDIA files (a month header, then a row of sections 500 px apart) so the mini-map and placement look true.
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const state = {
  mode: 'rehearsal',
  access: 'admin',
  switch_log: [{ id: 1, from_mode: null, to_mode: 'rehearsal', admin_name: 'Install', reason: 'default on install', at: '2026-11-30T08:00:00Z' }],
  overrides: {},
  crawling: false,
  version: 7,
  particle_life: { on: true, name: 'Particle Life', style_id: '00000000-0000-4000-8000-000000000000' },   // a made-up id
};

const row = (y, specs) => {
  let x = 0;
  return specs.map(([id, name, w]) => { const n = { id, type: 'SECTION', name, x, y, w, h: 3100 }; x += w + 500; return n; });
};
const PAGES = {
  '1:6': { label: 'Face Cream', group: '🧴 Single Products', nodes: [
    { id: '1:900', type: 'FRAME', name: '10', x: 0, y: 0, w: 30000, h: 572, band: true },
    ...row(1072, [['1:901', 'Face Cream | Meta | Morning Mirror Moment | ALEX', 4000], ['1:950', 'Face Cream | Meta | Comparison Grid | SAM', 2700], ['1:977', 'Face Cream | Meta | Before & After Slogan | Rae', 5300]]),
    { id: '2:100', type: 'FRAME', name: '11', x: 0, y: 4672, w: 30000, h: 572, band: true },
    ...row(5744, [['2:120', 'Face Cream | Meta | Review Bubbles Hero | ALEX', 4000], ['2:188', 'Face Cream | Meta | Quote Card Dark | SAM', 2700], ['2:240', 'Face Cream | Meta | Bold Claim Slogan | ALEX', 4000], ['2:301', 'Face Cream | Meta | Annotated Face Zones | Rae', 2700]]),
  ] },
  '1:7': { label: 'Neck Cream', group: '🧴 Single Products', nodes: [
    { id: '3:1', type: 'FRAME', name: '11', x: 0, y: 0, w: 30000, h: 572, band: true },
    ...row(1072, [['3:10', 'Neck Cream | Meta | Tech Neck Chart | SAM', 4000], ['3:44', 'Neck Cream | Meta | Model + Slogan | ALEX', 2700]]),
  ] },
  '3001:99': { label: 'Gravité', group: '🧴 PRODUCTS', nodes: [
    { id: '7367:47', type: 'FRAME', name: '3', x: 0, y: 0, w: 18300, h: 572, band: true },
    { id: '11127:2', type: 'FRAME', name: '4', x: 18800, y: 0, w: 30000, h: 572, band: true },
    { id: '11048:498', type: 'SECTION', name: 'Gravité | Meta | WAC | Top 5 Date-Night Colognes | ALEX', x: 0, y: 1050, w: 18300, h: 3100 },
    { id: '11127:4', type: 'SECTION', name: 'Gravité | Meta | WAC | Retire Your College Cologne | SAM', x: 18800, y: 1050, w: 6600, h: 3100 },
    { id: '11226:2', type: 'SECTION', name: 'Gravité | Meta | WAC | Five Bottles One Choice | Rae', x: 25900, y: 1050, w: 5300, h: 3100 },
  ] },
  '9:1': { label: 'BFCM SALE', group: null, nodes: [
    { id: '9:2', type: 'FRAME', name: '11', x: 0, y: 0, w: 30000, h: 572, band: true },
    ...row(1072, [['9:20', 'Neck Cream | Black Friday 2026 | Meta | Extra 25 | ALEX', 4000], ['9:31', 'Gravité | Black Friday 2026 | Meta | Sale Hero Gold | SAM', 4000], ['9:47', 'Face Cream | Black Friday 2026 | Meta | Receipt Offer | Rae', 2700]]),
  ] },
};
const FILES = [
  { file_key: 'FAKEPRODUCTS0000000000', name: 'MEDIA-Products-2026', role: 'products', year: 2026, pages: [
    { page_id: '1:6', label: 'Face Cream', group: '🧴 Single Products', sections: 7 },
    { page_id: '1:7', label: 'Neck Cream', group: '🧴 Single Products', sections: 2 },
    { page_id: '242:48', label: 'Gravité', group: '🧴 Single Products', sections: 31 },
    { page_id: '1:23', label: 'NeoRoot', group: '🧴 Single Products', sections: 22 },
    { page_id: '7353:1285', label: 'Multiple Products', group: '📦 Bundles', sections: 9 },
  ] },
  { file_key: 'FAKEWAC000000000000000', name: 'WE-ARE-COLOGNES-2026', role: 'products', lane: 'WAC', year: 2026, pages: [
    { page_id: '3001:99', label: 'Gravité', group: '🧴 PRODUCTS', sections: 3 },
    { page_id: '3001:285', label: 'Neck Cream', group: '🧴 PRODUCTS', sections: 4 },
  ] },
  { file_key: 'FAKEHOLIDAYS0000000000', name: 'MEDIA-Holidays-2026', role: 'holidays', year: 2026, pages: [
    { page_id: '9:1', label: 'BFCM SALE', group: null, sections: 3 },
    { page_id: '9:5', label: 'Easter', group: null, sections: 12 },
  ] },
];

const SIZES = ['1200x1200', '1080x1350', '900x1600'];
function layout(variants) {
  const frames = []; let y = 100;
  for (const s of SIZES) { const [w, h] = s.split('x').map(Number); for (let v = 0; v < variants; v++) frames.push({ size: s, w, h, v: v + 1, x: 100 + v * 1300, y }); y += h + 100; }
  return { width: 100 + 1300 * variants, height: y - 100 + 100, frames };
}
const TICKETS = [
  { id: '19000000001', name: 'Face Cream | Meta | Claude | Crow’s Feet Funnel Static', products: ['Face Cream'], campaigns: [], holiday: null, platform: 'Meta', brand: 'Particle', designer: { ids: ['11'], names: ['Alex Rivers'] }, requested_by: ['Jordan Lee'], versions: 3, status: 'Ready for Assignment', deadline: '2026-12-04', page: '1:6', file: 0, confidence: 0.98, rule: 5, reason: 'Product “Face Cream” → alias', concept: 'Crow’s Feet Funnel', creator: 'ALEX', arch: ['before_after', 'Before & after'],
    supporting: 'V1: Most face creams do nothing.\nV2: Your crow’s feet called. They’re leaving.\nV3: 8 minutes a day. 30 days. Look.', briefText: 'Static for Meta, 3 copy versions. Use the before & after split from the reference, warm light, product bottom right. Sizes 1x1, 4x5, 9x16.' },
  { id: '19000000002', name: 'Neck Cream | Black Friday 2026 | Meta | Extra 25', products: ['Neck Cream'], campaigns: ['Black Friday 2026'], holiday: null, platform: 'Meta', brand: 'Particle', designer: { ids: [], names: [] }, requested_by: ['Jordan Lee'], versions: 2, status: 'Ready for Assignment', deadline: '2026-12-01', page: '9:1', file: 2, confidence: 0.96, rule: 2, reason: 'Sale / holiday: “Black Friday 2026”', concept: 'Extra 25', creator: 'SWIPE', campaign: 'Black Friday 2026', arch: ['sale_hero', 'Sale hero'],
    supporting: 'V1: Extra 25% off — today only\nV2: The neck cream everyone’s gifting. Extra 25% off.', briefText: 'BFCM sale static, gold accents, extra 25% off on top of the bundle price.' },
  { id: '19000000003', name: 'Recovery Gel | Meta | Gym Bag Hero', products: ['Recovery Gel'], campaigns: [], holiday: null, platform: 'Meta', brand: 'Particle', designer: { ids: ['12'], names: ['Rae Morgan'] }, requested_by: ['Sam Cole'], versions: 4, status: 'Pending', deadline: null, page: null, file: 0, confidence: 0, rule: 6, reason: 'No page for “Recovery Gel” in MEDIA-Products-2026', concept: 'Gym Bag Hero', creator: 'Rae',
    supporting: '', briefText: 'Product hero in a gym bag, 4 hooks.' },
  { id: '19000000005', name: 'Gravité | WAC | Meta | Claude | Make Her Lean In', lane: 'WAC', products: ['Gravité'], campaigns: [], holiday: null, platform: 'Meta', brand: 'Particle', designer: { ids: ['13'], names: ['Sam Cole'] }, requested_by: ['Jordan Lee'], versions: 2, status: 'Ready for Assignment', deadline: '2026-12-05', page: '3001:99', file: 1, confidence: 0.98, rule: 5, reason: 'WAC lane · product “Gravité” → page name', concept: 'Make Her Lean In', creator: 'SAM', laneTag: 'WAC',
    supporting: 'V1: Make her lean in.\nV2: The cologne she asks about.', briefText: 'WAC listicle teaser, page link first, WAC look and feel.' },
  { id: '19000000004', name: 'Neck Cream | Meta | Upspring | Tech Neck Chart V2', products: ['Neck Cream'], campaigns: [], holiday: null, platform: 'Meta', brand: 'Particle', designer: { ids: ['13'], names: ['Sam Cole'] }, requested_by: ['Jordan Lee'], versions: 1, status: 'Working', deadline: '2026-12-09', page: '1:7', file: 0, confidence: 0.97, rule: 5, reason: 'Product “Neck Cream” → page name', concept: 'Tech Neck Chart', creator: 'SAM',
    supporting: 'Your phone weighs 60 lbs to your neck.', briefText: 'Chart static, one version.' },
];

function nextSlot(nodes, w, h) {
  const sections = nodes.filter(n => n.type === 'SECTION');
  const bands = nodes.filter(n => n.band).sort((a, b) => a.y - b.y);
  const last = bands[bands.length - 1];
  const row = sections.filter(s => !last || s.y >= last.y + last.h);
  const right = row.length ? Math.max(...row.map(s => s.x + s.w)) : 0;
  return { x: row.length ? right + 500 : 0, y: row.length ? Math.min(...row.map(s => s.y)) : (last ? last.y + last.h + 500 : 0), w, h, reason: last ? `after the newest section under month header “${last.name}”` : 'after the newest section on the page', gap: 500 };
}

function destination(t, withMap) {
  const variants = t.versions || 1;
  const lay = layout(variants);
  const ov = state.overrides[t.id];
  const pageId = ov?.page_id || t.page;
  const f = ov ? FILES.find(x => x.file_key === ov.file_key) : FILES[t.file];
  const route = pageId
    ? { rule: ov ? 'override' : t.rule, file_key: f.file_key, file_name: f.name, page_id: pageId, page_label: f.pages.find(p => p.page_id === pageId)?.label || PAGES[pageId]?.label, confidence: ov ? 1 : t.confidence, reason: ov ? 'Picked by Tomer Demo' : t.reason, inbox: false }
    : { rule: 6, file_key: f.file_key, file_name: f.name, page_id: null, page_label: null, confidence: 0, reason: t.reason, inbox: true };
  const base = { route, concept: t.concept, variants, variants_from: t.versions ? 'Versions column' : 'default (no Versions)', sizes: SIZES, layout: { width: lay.width, height: lay.height }, model_version: state.version };
  if (route.inbox) return base;
  const pg = PAGES[pageId] || { label: route.page_label, group: null, nodes: [] };
  const slot = ov?.slot ? { ...ov.slot, w: lay.width, h: lay.height, reason: 'Placed by Tomer Demo' } : nextSlot(pg.nodes, lay.width, lay.height);
  const parts = { product: t.campaign ? t.products[0] : pg.label, campaign: t.campaign || null, channel: 'Meta', lane: t.laneTag || null, concept: t.concept, creator: t.creator };
  const section = [parts.product, parts.campaign, parts.channel, parts.lane, parts.concept, parts.creator].filter(Boolean).join(' | ');
  return {
    ...base, slot, parts, section_name: section,
    frames: lay.frames.map(fr => ({ ...fr, name: `${section} ${fr.w}x${fr.h} V${fr.v}` })),
    figma_url: '#', page: withMap ? { label: pg.label, group: pg.group, nodes: pg.nodes, grid: { padding: 100, pitch: 1300, gap: 500 } } : { label: pg.label, group: pg.group }, rebuild: false,
  };
}
const listRow = (t) => ({ id: t.id, name: t.name, lane: t.lane || 'Particle', url: '#', status: t.status, group: t.status === 'Pending' ? 'Designer Pending' : 'Form Requests', requested_by: t.requested_by, products: t.products, campaigns: t.campaigns, platform: t.platform, brand: t.brand, designer: t.designer, versions: t.versions, deadline: t.deadline, created_at: '2026-11-29T10:00:00Z', destination: destination(t, false) });

const ARCH = [['comparison', 'Comparison', 41], ['social_proof', 'Social proof', 37], ['before_after', 'Before & after', 29], ['bold', 'Bold statement', 26], ['model_slogan', 'Model + slogan', 22], ['sale_hero', 'Sale hero', 19], ['quote', 'Quote card', 14], ['text_led', 'Text-led', 12], ['annotated', 'Annotated face', 9], ['chart', 'Chart', 7], ['receipt', 'Receipt offer', 5], ['partner', 'Partner proof', 4], ['amazon', 'Amazon badge', 3]];

// ── the deal (local preview): a fake Claude deal, a fake plugin that builds in a few seconds ──
const runs = {};
const CARDS = [
  ['Marker Note', 'text_led', 'bold', 'F*ck You, Thinning Crown.', '#F2F2F0', '#0808F8', '#030B2E', 1],
  ['Washed Away', 'comparison', 'comparison', 'It Sat On The Surface. It Washed Away.', '#030B2E', '#0808F8', '#FFFFFF', 2],
  ['Done Pretending', 'bold', 'bold', 'Done Pretending It’s Not Thinning.', '#0808F8', '#F5EDA0', '#FFFFFF', 3],
  ['Scalp Quote', 'quote', 'quote', 'Once a week. That’s the whole routine.', '#F2F2F0', '#030B2E', '#030B2E', 0],
  ['Crown Hero', 'model_slogan', 'model_slogan', 'Your Crown, Back On Duty.', '#030B2E', '#0808F8', '#FFFFFF', 0],
  ['Before It Shows', 'before_after', 'before_after', 'Most Products Sit On The Surface.', '#1b2038', '#F5EDA0', '#FFFFFF', 0],
];
function preview(c) {
  const W = 1080; const H = 1350; const L = [{ kind: 'rect', name: 'Background', x: 0, y: 0, w: W, h: H, fill: c.background }];
  const ink = c.text_color;
  L.push({ kind: 'text', name: 'Logo', x: 76, y: 76, w: 900, text: 'PARTICLE', font: { family: 'Inter' }, size: 34, color: ink, opacity: 0.8, tracking: 12 });
  if (c.template === 'comparison' || c.template === 'before_after') L.push({ kind: 'rect', name: 'Callouts', x: 0, y: 0, w: W / 2, h: H, fill: ink, opacity: 0.06 });
  if (c.template === 'model_slogan') { L.push({ kind: 'rect', name: 'Product', x: 0, y: 0, w: W, h: 880, fill: ink, opacity: 0.1, label: 'Model / lifestyle image' }); L.push({ kind: 'rect', name: 'Callouts', x: 0, y: 880, w: W, h: 470, fill: c.accent }); }
  if (c.template === 'quote') L.push({ kind: 'text', name: 'Callouts', x: 70, y: 120, w: 240, text: '“', font: { family: 'Sofia Sans Extra Condensed' }, size: 240, color: c.accent });
  L.push({ kind: 'text', name: 'Headline', x: 76, y: c.template === 'model_slogan' ? 930 : 170, w: c.template === 'bold' ? 600 : 900, text: c.headline, font: { family: 'Sofia Sans Extra Condensed' }, size: c.headline.length > 30 ? 104 : 130, color: c.template === 'model_slogan' ? '#fff' : ink });
  if (c.template !== 'model_slogan') L.push({ kind: 'rect', name: 'Product', x: 640, y: 690, w: 370, h: 460, fill: ink, opacity: 0.12, radius: 22, label: 'Product cutout' });
  L.push({ kind: 'rect', name: 'CTA', x: 76, y: 1180, w: 360, h: 92, fill: c.template === 'model_slogan' ? '#fff' : c.accent, radius: 46 });
  L.push({ kind: 'text', name: 'CTA', x: 76, y: 1205, w: 360, text: 'Shop Now', font: { family: 'Inter' }, size: 33, color: c.template === 'model_slogan' ? '#030B2E' : '#fff', align: 'CENTER' });
  return L;
}
const stepNow = (r, text) => r.steps.push({ at: new Date().toISOString(), text });

// ── picture engines (local preview: a slice of Higgsfield's real catalog, fake prices) ──
const ENGINES = [
  { id: 'nano_banana_pro', name: 'Nano Banana Pro', provider: 'Google', credits: 2, description: 'Ultimate quality, text and diagrams', tags: ['quality', 'text-rendering', 'photorealistic'], params: [{ name: 'resolution', options: ['1k', '2k', '4k'], default: '2k' }], elements: true, good_text: true },
  { id: 'gpt_image_2_6', name: 'GPT Image 2.6', provider: 'OpenAI', credits: 1.5, description: 'GPT Image 2.6 Sunburst image generation and editing', tags: ['text-rendering', 'editing'], params: [{ name: 'quality', options: ['auto', 'low', 'medium', 'high', 'xhigh', 'max'], default: 'low' }, { name: 'resolution', options: ['1k', '2k', '4k'], default: '1k' }], elements: true, good_text: true },
  { id: 'nano_banana_2_1', name: 'Nano Banana 2.1', provider: 'Google', credits: 1, description: 'Nano Banana 2.1 image generation with image and video references', tags: ['fast'], params: [{ name: 'resolution', options: ['1k', '2k', '4k'], default: '1k' }], elements: false, good_text: false, new: true },
  { id: 'seedream_v4_5', name: 'Seedream 4.5', provider: 'Bytedance', credits: 1, description: '4K output, precise control, transformations', tags: ['4k'], params: [{ name: 'quality', options: ['basic', 'high'], default: 'basic' }], elements: true, good_text: false },
  { id: 'flux_3_image', name: 'FLUX 3 Image', provider: 'Black Forest Labs', credits: 1.2, description: 'FLUX 3 image generation and editing with up to ten reference images', tags: ['multi-reference'], params: [{ name: 'resolution', options: ['768sq', '1k', '1.5k', '2k', '4k'], default: '1k' }], elements: false, good_text: false, new: true },
  { id: 'ideogram_4_6', name: 'Ideogram 4.6', provider: 'Ideogram', credits: 1.8, description: 'Ideogram 4.6 image generation, references and masked editing', tags: ['typography'], params: [{ name: 'quality', options: ['low', 'medium', 'high'], default: 'medium' }, { name: 'resolution', options: ['2k', '4k'], default: '2k' }], elements: false, good_text: true },
];
const priceOf = (model, params = {}) => { const e = ENGINES.find(x => x.id === model) || ENGINES[0]; let c = e.credits; if (params.resolution === '4k') c *= 2; if (/high|xhigh|max/.test(params.quality || '')) c *= params.quality === 'max' ? 4 : 2.5; return Math.round(c * 10) / 10; };
const swatch = (c) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 1600"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.background}"/><stop offset="1" stop-color="${c.accent}"/></linearGradient></defs><rect width="900" height="1600" fill="url(#g)"/><rect x="330" y="980" width="240" height="430" rx="30" fill="#ffffff" opacity=".18"/><text x="450" y="560" font-family="Sofia Sans Extra Condensed, sans-serif" font-weight="900" font-style="italic" font-size="96" fill="${c.text_color}" text-anchor="middle">${String(c.headline).replace(/[<&>]/g, '').slice(0, 22).toUpperCase()}</text><text x="450" y="660" font-family="Inter, sans-serif" font-size="34" fill="${c.text_color}" text-anchor="middle" opacity=".8">drawn (local preview)</text></svg>`)}`;
// a sample "our own" ad (navy band, all-caps headline, check row, photo, bottle, rating band) — local preview only
const T = (id, x, y, w, h, chars, size, color, extra = {}) => ({ id, type: 'TEXT', name: id, x, y, w, h, chars, style: { family: 'Sofia Sans Extra Condensed', weight: 900, size, align: 'CENTER', textCase: 'UPPER', lineHeight: { unit: 'PERCENT', value: 92 } }, fills: [{ type: 'SOLID', color, opacity: 1 }], ...extra });
const WHITE = { r: 1, g: 1, b: 1 }; const SKY = { r: 0.45, g: 0.75, b: 1 };
const SAMPLE_SPEC = { id: 's', type: 'FRAME', x: 0, y: 0, w: 1200, h: 1200, fills: [{ type: 'SOLID', color: { r: 0.01, g: 0.03, b: 0.16 }, opacity: 1 }], children: [
  { id: 'photo', type: 'RECTANGLE', name: 'Photo', x: 0, y: 330, w: 1200, h: 800, fills: [{ type: 'GRADIENT_LINEAR', handles: [{ x: 0.5, y: 0 }, { x: 0.5, y: 1 }, { x: 0, y: 0 }], stops: [{ position: 0, color: { r: 0.62, g: 0.5, b: 0.38, a: 1 } }, { position: 1, color: { r: 0.25, g: 0.2, b: 0.16, a: 1 } }], opacity: 1 }] },
  T('head', 84, 40, 1032, 180, 'NOW MY WIFE CAN’T STOP LOOKING AT ME', 92, WHITE),
  T('sub', 84, 225, 1032, 50, 'The 6-in-1 face cream for men', 44, SKY, { style: { family: 'Sofia Sans Extra Condensed', weight: 700, size: 44, align: 'CENTER' } }),
  T('checks', 84, 282, 1032, 36, '✓ EYE BAGS   ✓ DARK SPOTS   ✓ WRINKLES', 26, WHITE, { style: { family: 'Inter', weight: 700, size: 26, align: 'CENTER' } }),
  { id: 'bottle', type: 'RECTANGLE', name: 'Product bottle', x: 960, y: 820, w: 150, h: 340, radius: 22, fills: [{ type: 'SOLID', color: { r: 0.75, g: 0.8, b: 0.86 }, opacity: 1 }] },
  { id: 'band', type: 'RECTANGLE', name: 'Band', x: 0, y: 1130, w: 1200, h: 70, fills: [{ type: 'SOLID', color: { r: 0.01, g: 0.03, b: 0.16 }, opacity: 1 }] },
  T('rating', 200, 1148, 800, 36, 'RATED ★★★★★ BY 12,000+ REVIEWS', 28, WHITE, { style: { family: 'Inter', weight: 700, size: 28, align: 'CENTER' } }),
] };
function housePreview(card) {
  const spec = JSON.parse(JSON.stringify(SAMPLE_SPEC));
  const head = spec.children.find(n => n.id === 'head'); head.chars = String(card.headline || head.chars).toUpperCase(); head.replaced = true;
  if (card.subhead) { const sub = spec.children.find(n => n.id === 'sub'); sub.chars = card.subhead; sub.replaced = true; }
  return { size: '1200x1200', w: 1200, h: 1200, spec, refs: {}, svgs: {}, image_id: null };
}
function runView(r) {
  return { ...r, concepts: r.concepts.map(c => ({ ...c, preview: preview(c.card), ...(c.card.house_ready ? { house_preview: housePreview(c.card) } : {}) })) };
}
function buildPlan(r) {
  const shipped = r.concepts.filter(c => c.decision === 'ship');
  const frames = [];
  shipped.forEach((c, i) => ['1200x1200', '1080x1350', '900x1600'].forEach(sz => { const [w, h] = sz.split('x').map(Number); frames.push({ name: `NeoRoot | Meta | ${c.card.name} | NATALIE ${sz} V${i + 1}`, v: i + 1, size: sz, w, h, concept: c.card.name, issues: [] }); }));
  return { file_key: 'FAKETESTFILE0000000000', file_name: 'Captain Caption Test', page_name: '🧪 MEDIA-Products-2026 / ↪ NeoRoot', section: { name: 'NeoRoot | Meta | Marker Note | NATALIE', x: 74620, y: 1036, w: 100 + 1300 * shipped.length, h: 4550 }, frames, progress: { done: 0, total: frames.length }, claimed_at: null, built: null, ops: [] };
}

export async function fixtureCall(path, { method = 'GET', body } = {}) {
  const [p] = path.split('?');
  const qs = new URLSearchParams(path.split('?')[1] || '');
  if (p === '/overview') return {
    mode: state.mode, access: state.access, admin: true, test_file_key: 'FAKETESTFILE0000000000',
    structure: { version: state.version, crawled_at: '2026-11-30T03:02:00Z', files: FILES.map(f => ({ file_key: f.file_key, name: f.name, role: f.role, pages: f.pages.length, sections: f.pages.reduce((n, x) => n + x.sections, 0) })), crawling: state.crawling ? 'running' : null },
    runs: { n: 0, active: 0 },
    plugin: { key: false, key_made: null, seen: null },
    connections: { figma: { connected: true, account: 'captain', write: 'plugin', note: 'Reading with the Captain’s Figma account until Swipe has its own' }, monday: { connected: true, mode: 'read only in Rehearsal' }, claude: { connected: true }, higgsfield: { connected: true }, upspring: { connected: true }, afterlife: { connected: true } },
  };
  if (p === '/tickets') return { items: TICKETS.map(listRow), total: TICKETS.length, fallback: true, groups: ['Form Requests'], statuses: ['Pending', 'Ready for Assignment'], missing_trigger: ['Ready for Swipe'], model_version: state.version };
  const tm = p.match(/^\/tickets\/(\d+)(\/destination)?$/);
  if (tm) {
    const t = TICKETS.find(x => x.id === tm[1]);
    if (!t) throw Object.assign(new Error('No Monday ticket with that id — check the link (sample data here: try 19000000001)'), { status: 404 });
    if (tm[2] && method === 'PUT') state.overrides[t.id] = body;
    if (tm[2] && method === 'DELETE') delete state.overrides[t.id];
    return { ...listRow(t), sizes: ['1x1', '4x5', '9x16'], other_sizes: null, supporting: t.supporting, concept: '', brief: { text: t.briefText, by: t.requested_by[0], at: '2026-11-29T10:00:00Z' }, references: [], destination: destination(t, true), evidence: { match: t.arch ? { key: t.arch[0], name: t.arch[1], example: { page: 'Face Cream', name: `Face Cream | Meta | ${t.arch[1]} Slogan | Rae` }, seen: 29 } : null }, runs: [], mode: state.mode };
  }
  const dm = p.match(/^\/tickets\/(\d+)\/deal$/);
  if (dm && method === 'POST') {
    const id = Object.keys(runs).length + 1;
    const t = TICKETS.find(x => x.id === dm[1]) || TICKETS[0];
    const r = { id, monday_item_id: t.id, mode: state.mode, status: 'DEALING', started_by: 'Tomer Demo', started_at: new Date().toISOString(), ticket: { name: t.name, lane: t.lane || 'Particle' }, credits: {}, steps: [], concepts: [], build: null };
    stepNow(r, 'Read 3 copy variants from the ticket');
    runs[id] = r;
    setTimeout(() => { r.concepts = CARDS.map(([name, archetype, template, headline, background, accent, text_color, v], i) => ({ id: id * 100 + i, position: i, archetype, headline, decision: null, card: { name, archetype, template, headline, background, accent, text_color, copy_v: v, why: v ? `Ticket copy V${v} · ${template.replace('_', ' ')} is used on this page in 2026` : 'A new hook in a layout the team uses on NeoRoot', alt_hooks: ['Thinning Is A Choice Now.', 'Your Scalp Called. It Wants Back In.', 'Once A Week Beats Never.'], image_prompt: 'A man in his 40s in a sunlit bathroom, looking at his crown in a hand mirror, calm morning light',
      kind: ['house', 'competitor', 'reference'][i % 3], source_note: ['navy band + check row + bottle bottom-right, copied as is', 'split screen with a quote card, made ours', 'the reference’s close-up and caption bar'][i % 3],
      house: { file_key: 'FAKE', section_id: `1:${i + 1}`, name: ['Face Cream | Wife Witness Statics | Meta | She Noticed First | NATALIE', 'Face Cream | Meta | Stop Looking Tired Funnel | Kerry', 'Face Cream | Meta | Split Face His Question | Kerry'][i % 3], thumb: null },
      competitor: i % 3 === 1 ? { id: 'up1', advertiser: 'Hims', hook: 'Look like you slept 8 hours', image_url: null, link: null } : null } })); r.status = 'DEALT'; r.credits = { claude_usd: 0.11 }; stepNow(r, 'Dealt 6 concepts (Claude, 11¢)'); if (body?.choice) fixtureCall(`/runs/${id}/render`, { method: 'POST', body: { choice: body.choice } }); }, 1800);
    r.target = { choice: body?.choice || null };
    return runView(r);
  }
  if (p === '/engines') return { engines: ENGINES, choice: state.engine || { model: 'nano_banana_pro', params: { resolution: '2k' } }, clean_choice: { model: 'nano_banana_pro', params: { resolution: '2k' } }, meta: { refreshed_at: new Date(Date.now() - 4 * 3600e3).toISOString(), by: 'nightly', count: ENGINES.length, balance: { credits: 184322, plan: 'enterprise' }, added: ['flux_3_image'], gone: [] }, refreshing: false };
  if (p === '/engines/quote') { let params = {}; try { params = JSON.parse(qs.get('params') || '{}'); } catch { /* */ } return { model: qs.get('model'), params, credits: priceOf(qs.get('model'), params) }; }
  if (p === '/engines/refresh') return { queued: true, note: 'Reading Higgsfield’s engines — about a minute' };
  if (p === '/products' || p === '/products/refresh' || p.startsWith('/products/')) {
    if (p === '/products/refresh') return { queued: true, note: 'Reading the product sheets and Higgsfield elements — a minute or two' };
    state.products ||= [
      { key: 'facecream', label: 'Face Cream', has_sheet: true, elements: [{ id: 'el-fc', name: 'face-cream', project: 'Face cream_Comedy', description: '' }], element_id: null, auto_element: 'el-fc' },
      { key: 'instanteyefirmingcream', label: 'Instant Eye Firming Cream', has_sheet: true, elements: [{ id: 'el-on', name: 'prop_iefc-cap-on-v2', project: 'IEFC commercial', description: 'CAP ON (v2, with 360° product sheet)' }, { id: 'el-off', name: 'prop_iefc-cap-off-v2', project: 'IEFC commercial', description: 'CAP OFF (v2)' }], element_id: null, auto_element: 'el-on' },
      { key: 'shampoo', label: 'Shampoo', has_sheet: true, elements: [], element_id: null, auto_element: null },
    ];
    if (method === 'PUT') { const k = decodeURIComponent(p.split('/')[2]); state.products = state.products.map(x => (x.key === k ? { ...x, element_id: body.element_id === 'auto' ? null : body.element_id } : x)); return { products: state.products }; }
    return { products: state.products, sheets_url: 'https://www.dropbox.com/scl/fo/FAKE/sheets?dl=0', meta: { refreshed_at: new Date(Date.now() - 4 * 3600e3).toISOString(), notes: ['10 product sheets', '61 Higgsfield elements read, 4 show a product'] }, refreshing: false };
  }
  // ── the new Swipe: drafts (13 Dec 2026). Photos come from public/swipe-dev/ (local only, never committed).
  const dv = (x) => JSON.parse(JSON.stringify(x));   // a fresh copy, so the screen sees each change
  const xm = p.match(/^\/tickets\/(\d+)\/drafts$/);
  if (xm && method === 'POST') {
    const id = Object.keys(runs).length + 1;
    const t = TICKETS.find(x => x.id === xm[1]) || TICKETS[0];
    const dest = destination(t);
    const r = { id, kind: 'drafts', monday_item_id: t.id, mode: state.mode, status: 'READING', started_by: 'Tomer Demo', started_at: new Date().toISOString(), ticket: { name: t.name, lane: t.lane || 'Particle', products: t.products, campaigns: t.campaigns, requested_by: t.requested_by }, credits: {}, steps: [], drafts: [], brief: null, house: null,
      sizes: SIZES, zones: { '900x1600': { top: 224, bottom: 560, left: 54, right: 54 } }, lane: t.lane || 'Particle', cutouts: [{ key: 'facecream', label: 'Face Cream', image: null, src: '/swipe-dev/fc_cutout.png', w: 186, h: 817 }], particle_life: { ready: true, name: 'Particle Life', credits: 0.12 },
      target: { route: dest.route.inbox ? null : dest.route, choice: body?.choice || null }, build: null };
    stepNow(r, 'Reading the brief');
    runs[id] = r;
    const P = (src, sx, sy, sw, sh, keep = []) => ({ src: `/swipe-dev/${src}`, w: 752, h: 1344, subject: { x: sx / 752, y: sy / 1344, w: sw / 752, h: sh / 1344 }, keep: keep.map(([x, y, w, h]) => ({ x: x / 752, y: y / 1344, w: w / 752, h: h / 1344 })), text_found: false });
    // 28 Dec 2026: V1 and V3 are Particle Life photos (no product in them — the real bottle goes beside the words)
    const photos = [{ ...P('studio.jpg', 180, 260, 400, 760, [[230, 330, 300, 380]]), particle_life: true, engine: 'Particle Life (Soul 2.0)' }, { ...P('porch.jpg', 280, 220, 380, 1000, [[330, 240, 200, 260]]), engine: 'Nano Banana Pro' }, { ...P('wall.jpg', 60, 250, 640, 1000, [[90, 280, 260, 300]]), particle_life: true, engine: 'Particle Life (Soul 2.0)' }];
    setTimeout(() => {
      r.brief = { eyebrow: 'Particle Face Cream', cta: 'Shop Now', cta_from_brief: false, trust: 'Rated 4.8 · 30-day money-back guarantee', offer: '', look: 'Warm, discreet, at home — the plain box arriving, the cream on a shelf', notes: ['No subtitle in the brief — Swipe wrote one from the brief’s own words'] };
      r.drafts = [
        [1, 'Skip The Skincare Aisle', 'Delivered to your door in a plain box', 'side', 'top'],
        [2, 'No Drugstore. No Questions.', 'Order online, it shows up like any other package', 'panel', 'band'],
        [3, 'Nobody Needs To Know', 'The face cream made for men’s skin, shipped plain', 'top', 'poster'],
      ].map(([v, hl, sub, layout, alt], i) => ({ id: id * 100 + i, position: i, decision: null, v, layout, alt_layout: alt, words: { eyebrow: r.brief.eyebrow, hl, sub, cta: r.brief.cta, trust: r.brief.trust, offer: '' }, from_brief: { hl: true, sub: false, cta: false }, shot: ['lifestyle', 'problem', 'lifestyle'][i], particle_life: i !== 1, why: ['the plain wall leaves room for a big headline', 'the real bottle beside the words', 'the box at the door, words above it'][i], photo: 'A plain brown box on a porch step, soft morning light', photo_status: 'drawing', photo_img: null, price_check: { ok: true, none: true } }));
      r.status = 'PHOTOS'; stepNow(r, '3 versions — headlines word for word from the brief'); stepNow(r, 'Making 3 photos on Higgsfield (Nano Banana Pro) — no words in them, composed for each layout');
    }, 900);
    setTimeout(() => { r.drafts.forEach((d, i) => { d.photo_status = 'done'; d.photo_img = photos[i]; }); r.status = 'READY'; stepNow(r, 'Drafts ready — every one is laid out and checked on your screen'); }, 2600);
    return dv(r);
  }
  const xr = p.match(/^\/runs\/(\d+)(?:\/drafts\/(\d+)(\/photo)?|\/(prices|build))?$/);
  if (xr && runs[xr[1]]?.kind === 'drafts') {
    const r = runs[xr[1]];
    if (xr[4] === 'prices') return { ok: true, none: true };
    if (xr[4] === 'build') {
      r.status = 'BUILDING'; r.build = { file_name: 'Captain Caption Test', page_name: r.target.route?.page_label, claimed_at: null, built: null };
      setTimeout(() => { r.build.claimed_at = new Date().toISOString(); }, 1500);
      setTimeout(() => { r.status = 'DONE'; r.build.built = { frames: [] }; }, 4000);
      return dv(r);
    }
    if (xr[2]) {
      const d = r.drafts.find(x => x.id === Number(xr[2]));
      if (xr[3]) {
        const life = typeof body?.particle_life === 'boolean' ? body.particle_life : null;
        if (life !== null) d.particle_life = life;
        d.photo_status = 'drawing'; const was = d.photo_img; d.photo_img = null;
        setTimeout(() => { d.photo_status = 'done'; d.photo_img = life === null ? was : { ...was, particle_life: life, engine: life ? 'Particle Life (Soul 2.0)' : 'Nano Banana Pro' }; }, 1800);
        return dv(r);
      }
      if (body.action === 'keep' && !body.checks_ok) throw Object.assign(new Error('Only a draft that passes every check can be kept'), { status: 400 });
      d.decision = body.action === 'keep' ? 'ship' : body.action === 'drop' ? 'kill' : null;
      if (body.action === 'keep') { d.words = body.words; d.layout = body.layout; d.kept = true; d.measured = body.measured; }
      return dv(r);
    }
    return dv(r);
  }
  const rm = p.match(/^\/runs\/(\d+)(\/decide|\/build|\/thumbs|\/render|\/concepts\/(\d+)\/image)?$/);
  if (rm) {
    const r = runs[rm[1]];
    if (!r) throw Object.assign(new Error('No such run (the local preview forgets runs on reload)'), { status: 404 });
    if (rm[2] === '/decide') {
      const c = r.concepts.find(x => x.id === Number(body.concept_id));
      if (body.decision === 'undo') { c.decision = null; c.kill_reason = null; }
      else if (body.decision === 'remix') { c.card = { ...c.card, headline: body.hook, copy_v: 0 }; c.headline = body.hook; }
      else { c.decision = body.decision; c.kill_reason = body.kill_reason || null; c.decided_at = new Date().toISOString(); }
      return runView(r);
    }
    if (rm[2] === '/build') {
      r.status = 'BUILDING'; r.build = buildPlan(r); stepNow(r, `Planned ${r.build.frames.length} frames in Captain Caption Test › 🧪 MEDIA-Products-2026 / ↪ NeoRoot`); stepNow(r, 'Waiting for the Swipe plugin in the test file');
      setTimeout(() => { r.build.claimed_at = new Date().toISOString(); stepNow(r, 'The plugin picked it up in “Captain Caption Test”'); }, 2500);
      const tick = setInterval(() => {
        if (!r.build.claimed_at) return;
        r.build.progress.done += 1;
        if (r.build.progress.done >= r.build.frames.length) { clearInterval(tick); r.status = 'DONE'; r.build.built = { section_id: '99:1', frame_ids: r.build.frames.map((_, i) => `99:${i + 2}`), frames: r.build.frames.map((f, i) => ({ id: `99:${i + 2}`, v: f.v, size: f.size })) }; stepNow(r, `Built the section and ${r.build.frames.length} frames in the test file`); stepNow(r, 'Checked overlaps: none, and it sits where it was planned'); }
      }, 700);
      return runView(r);
    }
    if (rm[2] === '/thumbs') return { thumbs: {} };
    if (rm[2] === '/render') {
      const e = ENGINES.find(x => x.id === body?.choice?.model) || ENGINES[0];
      const todo = body?.concept_ids?.length ? r.concepts.filter(c => body.concept_ids.includes(c.id)) : r.concepts.filter(c => !c.card.render_id && c.decision !== 'kill');
      todo.forEach((c, i) => {
        c.card = { ...c.card, render_status: 'queued', render_error: null, render_engine: { model: e.id, name: e.name } };
        setTimeout(() => { c.card = { ...c.card, render_status: 'drawing' }; }, 400 + i * 300);
        setTimeout(() => { c.card = c.card.house ? { ...c.card, render_status: 'done', render_kind: 'house', house_ready: true } : { ...c.card, render_status: 'done', render_id: 9000 + c.id, render_preview: swatch(c.card), ...(body.prompt ? { image_prompt: body.prompt } : {}) }; }, 2600 + i * 700);
      });
      stepNow(r, `Drawing ${todo.length} cards on ${e.name} (${priceOf(e.id, body?.choice?.params)} credits each)`);
      return runView(r);
    }
    if (rm[3]) {
      const c = r.concepts.find(x => x.id === Number(rm[3]));
      const op = { id: `op${Date.now()}`, v: r.concepts.filter(x => x.decision === 'ship').indexOf(c) + 1, done: false };
      r.build.ops.push(op); c.card = { ...c.card, image_prompt: body.prompt };
      setTimeout(() => { op.done = true; op.ok = true; stepNow(r, `Swapped the new image into V${op.v} in Figma (3 frames)`); }, 3500);
      return { queued: true, note: 'Generating — about a minute' };
    }
    return runView(r);
  }
  if (p === '/bridge-key') return { key: 'swp_FAKEKEYFORTHELOCALPREVIEW', note: 'Shown once.' };
  if (p === '/library') return { version: state.version, sections: 412, unclassified: 184, archetypes: ARCH.map(([key, name, count]) => ({ key, name, count, share: count / 412, status: 'learning', win_rate: null, examples: [1, 2, 3].map(i => ({ file_key: FILES[0].file_key, file: 'MEDIA-Products-2026', page: 'Face Cream', page_id: '1:6', id: `${key}:${i}`, name: `Face Cream | Meta | ${name} ${i} | ALEX`, concept: `${name} ${i}` })) })) };
  if (p === '/thumbs') return { thumbs: Object.fromEntries((qs.get('ids') || '').split(',').map(id => [id, null])) };
  if (p === '/settings' && method === 'GET') return { settings: { mode: state.mode, access: state.access, test_file_key: 'FAKETESTFILE0000000000', trigger_statuses: ['Ready for Swipe'], queue_groups: ['Form Requests'], queue_statuses: ['Pending', 'Ready for Assignment'], handoff_status: 'Draft Ready', sizes: { '1200x1200': true, '1080x1350': true, '900x1600': true }, safe_zones: { '900x1600': { top: 224, bottom: 560, left: 54, right: 54 } }, caps: { higgsfield_per_run: 40, higgsfield_per_day: 400, rehearsal_higgsfield_per_run: 20, claude_usd_per_day: 20 }, layers: ['Background', 'Product', 'Headline', 'Subhead', 'Body', 'Callouts', 'Badge', 'CTA', 'Logo', 'Legal', 'Safe zone'], confidence_min: 0.8, creator_fallback: 'SWIPE', crawl: { hour: 5, tz: 'Asia/Jerusalem' }, particle_life: state.particle_life }, switch_log: state.switch_log };
  if (p === '/settings' && method === 'PUT') { if (body.access) state.access = body.access; if (body.engine) state.engine = body.engine; if (body.particle_life) state.particle_life = body.particle_life; return fixtureCall('/settings'); }
  if (p === '/mode' || p === '/kill') {
    const to = p === '/kill' ? 'rehearsal' : body.to;
    if (to === 'on_air' && String(body?.confirm || '').trim().toUpperCase() !== 'ON AIR') throw Object.assign(new Error('Type ON AIR to switch to live'), { status: 400 });
    if (state.mode !== to) state.switch_log.unshift({ id: Date.now(), from_mode: state.mode, to_mode: to, admin_name: 'Tomer Demo', reason: p === '/kill' ? 'kill switch' : null, at: new Date().toISOString() });
    state.mode = to;
    return { settings: (await fixtureCall('/settings')).settings, switch_log: state.switch_log };
  }
  if (p === '/structure') return {
    version: state.version, crawl: { version: state.version, finished_at: '2026-11-30T03:02:00Z', diff: { added: [{ label: 'Recovery Gel', group: '🧴 Single Products' }, { label: 'VARROS 2', group: '🧴 Single Products' }], removed: [], renamed: [], sections: [{ label: 'Face Cream', from: 5, to: 7 }], tables: { aliases: 3, creators: 1 } } },
    files: FILES.map(f => ({ ...f, pages: f.pages.map(x => ({ ...x, grid: { padding: 100, pitch: 1300, rows: ['1200x1200', '900x1600'], section_h: 3100, gap: 500, header_gap: 500 }, grammar: { channel_case: 'title', frame_creator: true, sep: ' ', v_pad: 1 } })) })),
    crawls: [{ version: 7, status: 'done', started_by: 'nightly', started_at: '2026-11-30T03:00:00Z', finished_at: '2026-11-30T03:02:00Z' }, { version: 6, status: 'done', started_by: 'nightly', started_at: '2026-11-29T03:00:00Z', finished_at: '2026-11-29T03:02:10Z' }],
    unparsed: [{ file: 'MEDIA-Products-2026', page: 'Face Cream', id: '5:1', name: 'Untitled section' }, { file: 'MEDIA-Products-2026', page: 'G Wash', id: '5:2', name: 'Article sponsor' }],
  };
  if (p === '/crawl') { state.crawling = true; setTimeout(() => { state.crawling = false; state.version += 1; }, 4000); return { job_id: 1, queued: true, note: 'Crawling the MEDIA files (read-only) — a minute or two' }; }
  if (p === '/aliases') return { aliases: [{ alias: 'Gravite', canonical: 'Gravité', source: 'learned', locked: false }, { alias: 'Sunscreen', canonical: 'Invisible Sunscreen™', source: 'admin', locked: true }, { alias: 'Face Cream', canonical: 'Face Cream', source: 'monday', locked: false }] };
  if (p === '/creators') return { creators: [{ figma_name: 'ALEX', person_name: 'Alex Rivers', seen: 61, locked: false }, { figma_name: 'SAM', person_name: 'Sam Cole', seen: 44, locked: false }, { figma_name: 'Rae', person_name: 'Rae Morgan', seen: 18, locked: true }] };
  if (p === '/rules') return { rules: [] };
  if (p === '/runs') return { runs: [] };
  if (p === '/jobs') return { jobs: [] };
  if (p === '/files') return { files: FILES };
  await sleep(10);
  return {};
}
