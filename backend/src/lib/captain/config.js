/**
 * Captain Caption settings: code defaults deep-merged with settings.captain_config (editable in HQ → Settings).
 *
 * Board facts verified against the live boards on 2026-11-09:
 *   - Video "Review" / Design "Quality Check" = first check; "For Approval" = second check (there is no "In Review").
 *   - The `link` column is Frame.io on the Video board and Figma on the Design board (same id, different service).
 *   - Design board departments are named differently (Marketing, Email…) and it has no Type column.
 *   - Product (12 Nov 2026): the new "Product" dropdown (product_dropdown) first, then label9 "Product (old)" — see studio/product.js.
 */
const db = require('../../db');

const BOARDS = {
  video: {
    board_id: '5433027071',
    service: 'frameio',
    columns: {
      status: 'status', department: 'label', type: 'label4', link: 'link', dropbox: 'link4__1', product: 'label9', product_dropdown: 'dropdown_mm8qh5b',
      brand: 'color_mm8q1bam',   // "Brands" (12 Nov 2026)
      person: 'people', requester: 'person', campaign: 'dropdown_mm3n9vjc', platform: 'single_selectu06tevn',   // person = the editor; requester = “Requested By”
      hook: 'short_text_mkn8n4bx', concept: 'long_text_mkn8c1ax', script: 'long_text_Mjj2uK4g',
      versions: 'numbers', sizes: 'multi_select_Mjj2VFZH',
    },
  },
  design: {
    board_id: '8036329818',
    service: 'figma',
    columns: {
      status: 'status', department: 'status_1__1', type: null, link: 'link', dropbox: 'link0__1', product: 'label9', product_dropdown: 'dropdown_mm8q7ysv',
      brand: 'color_mm8q3pn9',   // "Brands" (12 Nov 2026)
      person: 'people', requester: 'people_Mjj2RrZM', campaign: 'dropdown_mm3n7bw1', platform: 'single_selectrz7230p',   // person = the designer
      concept: 'long_textpvqldjpg', supporting_text: 'long_text_mkngjytf', versions: 'numberpuotbeaf',
      sizes: 'multi_select_Mjj2tEdu', other_sizes: 'short_text_Mjj2RnHq',
    },
  },
};

// Monday users (Requested By) whose tickets get notes only — editable in HQ → Settings → Autopilot
const NOTES_ONLY_FOR = [{ id: '40905843', name: 'Aviad Eilam' }, { id: '41215707', name: 'Anton Shpakovskiy' }, { id: '94852717', name: 'Tom Tabaritzi' }];

const DEFAULTS = {
  triggers: {
    video:  { first: ['Review'],        second: ['For Approval'] },
    design: { first: ['Quality Check'], second: ['For Approval'] },
  },
  // Later rounds keep being checked until the item reaches one of these (cut-downs are made after "Approved")
  done_statuses: ['Completed', 'Upload Complete'],
  scope: {
    video_departments:  ['Marketing/Media', 'Socials', 'Website', 'Retention'],
    design_departments: ['Marketing', 'Socials', 'Website', 'Email'],
    title_keywords: ['Meta'],
    tv_departments: ['TV'],
    tv_types: ['TV'],
  },
  auto_versions: { video: true, design: true },
  engines: {
    video:  { engine: 'gemini', model: 'gemini-3.8-flash' },
    design: { engine: 'claude', model: 'claude-sonnet-5-5' },
    brief:  { engine: 'claude', model: 'claude-sonnet-5-5' },
  },
  second_opinion: { video: false, design: false },
  max_reference_images: 4,
  insights: true,
  // Posting switch. 'test' = comments/updates only on the allow-listed test folder, Figma file and Monday items.
  posting: {
    mode: 'test',                                            // off | test | live
    test_frameio_folders: ['d2acf872-68a9-43bd-a0d4-81c64e6771b1'],   // Video › 2026 › 11_November › Not a Product Task › Captain Caption Test
    test_figma_files: ['qTzVZh3p4cEXc6OiK24sUY'],                     // "Captain Test"
    test_monday_items: [],
  },
  // Autopilot (16 Nov 2026): he notices a ticket entering a review status, checks it and moves it on — see autopilot.js.
  // notes_only_for (Tomer, 1 Dec 2026: "notes only for Aviad, Anton and Tom's requests — the rest should be autopilot"):
  // on tickets these people requested he only leaves notes; notes_only = notes only on every ticket.
  autopilot: { mode: 'off', notes_only: false, notes_only_for: NOTES_ONLY_FOR, first_clean_to: 'Approved', fixes_status: 'Fixes Round', approved_status: 'Approved', max_rounds: 3, start_delay_min: 3, wait_new_version_min: 60, test_items: [] },
  // prices vs the price sheet (13 Dec 2026): url = a link-shared Google Sheet (kept in the DB, never in the repo — the repo
  // is public); ping = who's tagged on Monday besides the designer / editor when a price is wrong (Aviad owns the sales)
  price_list: { url: null, enabled: true, ping: [{ id: '40905843', name: 'Aviad Eilam' }] },
  worker: { concurrency: 1 },
  // Brain bootstrap: what the history import reads (read-only)
  // Brands the studio makes ads for. The Captain uses only the matching brand's Brain items (+ general house style).
  // Which brand a task is: Monday's Brands column, else the name ("Clearstep | …"), else a product only that brand sells.
  brands: [
    { name: 'Particle', default: true, match: ['particle'], about: "the men's skincare brand Particle (DTC, particleformen.com)", site: 'particleformen.com' },
    { name: 'Ashford', match: ['ashford'], products: ['Bone & Joint', 'Bone and Joint', 'Testosterone and Hormone', 'Joint Mobility'], about: 'Ashford Formulary & Co., a men\'s joint and wellness supplement brand (DTC, houseashford.com)', site: 'houseashford.com' },
    { name: 'Clearstep', match: ['clearstep', 'clear step'], products: ['Antifungal Foot Treatment', 'Antifungal Nail Repair'], about: "Clearstep (written as one word with only the C capitalised — never 'ClearStep'), a foot and nail care brand (DTC, goclearstep.com)", site: 'goclearstep.com' },
    { name: 'Blurr', match: ['blurr'], about: 'Blurr, a skincare brand (DTC, blurrskin.com)', site: 'blurrskin.com' },
    { name: 'Biomella', match: ['biomella'], about: 'Biomella, a DTC brand (gobiomella.com)', site: 'gobiomella.com' },
  ],
  // Particle's four lanes (Medium spec §5). Brain items can be scoped to one lane (e.g. the CTA "Shop Now" is Particle-only).
  lanes: [
    { name: 'Particle', default: true, match: [], destination: 'particleformen.com', about: 'Particle direct — the ad sells the product now and leads to particleformen.com' },
    { name: 'SFY', match: ['science for you', 'sfy', 'scienceforyou'], destination: 'scienceforyou.co', about: 'Science For You — an editorial science magazine (scienceforyou.co). The ad qualifies the reader and earns the click; the article does the persuading. Statics carry no Particle branding.' },
    { name: 'GT', match: ['gentleman today', 'gt', 'gentlemantoday'], destination: 'gentlemantoday.co', about: "Gentleman Today — a men's lifestyle listicle magazine (gentlemantoday.co). The ad sparks curiosity about a ranking and never reveals the #1 product; the article reveals Particle." },
    { name: 'WAC', match: ['we are colognes', 'wac', 'wearecolognes'], destination: 'wearecolognes.com', about: 'We Are Colognes — a cologne magazine (wearecolognes.com): occasion and identity listicles that lead to Gravité.' },
  ],
  // Brief pre-flight (Medium → POST /api/captain/check-brief)
  brief: { max_words_per_second: 3, vo_max_words_per_second: 3.5, price_tolerance: 0.01, max_lines: 300, cache_hours: 24, batch_concurrency: 4 },
  import: { since: '2025-01-01', figma_folders: ['Media Ads'], exclude_reviewers: ['Natalie Blenford'], senior_reviewers: ['Aviad Eilam', 'Lilian Krumholz'] },
};

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
function merge(base, over) {
  if (!isObj(over)) return base;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = isObj(v) && isObj(base[k]) ? merge(base[k], v) : v;
  return out;
}

async function getConfig(brandId = 'particle') {
  const { rows } = await db.query('SELECT captain_config FROM settings WHERE brand_id = $1', [brandId]).catch(() => ({ rows: [] }));
  const saved = rows[0]?.captain_config;
  return merge(DEFAULTS, typeof saved === 'string' ? JSON.parse(saved) : saved);
}

const EDITABLE = ['triggers', 'done_statuses', 'scope', 'auto_versions', 'engines', 'second_opinion', 'max_reference_images', 'insights', 'posting', 'worker', 'import', 'brief', 'autopilot', 'price_list'];
async function saveConfig(patch, brandId = 'particle') {
  const clean = Object.fromEntries(Object.entries(patch || {}).filter(([k]) => EDITABLE.includes(k)));
  const { rows } = await db.query('SELECT captain_config FROM settings WHERE brand_id = $1', [brandId]);
  const current = rows[0]?.captain_config || {};
  const next = merge(typeof current === 'string' ? JSON.parse(current) : current, clean);
  if (next.posting && !['off', 'test', 'live'].includes(next.posting.mode)) throw Object.assign(new Error('posting.mode must be off, test or live'), { status: 400 });
  if (next.autopilot && !['off', 'test', 'live'].includes(next.autopilot.mode)) throw Object.assign(new Error('autopilot.mode must be off, test or live'), { status: 400 });
  if (next.autopilot && 'notes_only' in next.autopilot) next.autopilot.notes_only = next.autopilot.notes_only === true;
  if (next.autopilot && 'notes_only_for' in next.autopilot) {
    const seen = new Set();
    next.autopilot.notes_only_for = (Array.isArray(next.autopilot.notes_only_for) ? next.autopilot.notes_only_for : [])
      .filter(p => p && /^\d{1,15}$/.test(String(p.id)) && !seen.has(String(p.id)) && seen.add(String(p.id)))
      .slice(0, 40).map(p => ({ id: String(p.id), name: String(p.name || '').slice(0, 80) }));
  }
  if (next.price_list) {
    const pl = next.price_list;
    if (pl.url != null && pl.url !== '' && !/^https:\/\/docs\.google\.com\/spreadsheets\/d\/[\w-]{20,}/.test(String(pl.url))) throw Object.assign(new Error('The price list has to be a Google Sheets link'), { status: 400 });
    if (pl.url === '') pl.url = null;
    if ('enabled' in pl) pl.enabled = pl.enabled !== false;
    if ('ping' in pl) {
      const seen = new Set();
      pl.ping = (Array.isArray(pl.ping) ? pl.ping : []).filter(p => p && /^\d{1,15}$/.test(String(p.id)) && !seen.has(String(p.id)) && seen.add(String(p.id)))
        .slice(0, 10).map(p => ({ id: String(p.id), name: String(p.name || '').slice(0, 80) }));
    }
  }
  if (next.autopilot && !['Approved', 'For Approval'].includes(next.autopilot.first_clean_to)) throw Object.assign(new Error('A clean first review goes to Approved or For Approval'), { status: 400 });
  await db.query('UPDATE settings SET captain_config = $1 WHERE brand_id = $2', [JSON.stringify(next), brandId]);
  return getConfig(brandId);
}

const boardFor = (discipline) => BOARDS[discipline];
const disciplineOfBoard = (boardId) => Object.keys(BOARDS).find(k => BOARDS[k].board_id === String(boardId)) || null;

module.exports = { BOARDS, DEFAULTS, getConfig, saveConfig, boardFor, disciplineOfBoard, merge };
