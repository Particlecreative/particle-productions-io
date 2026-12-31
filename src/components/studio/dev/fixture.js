import { DEMO_GUIDE, DEMO_SOURCES } from '../../brandkit/devFixture';
// Offline dev data for the Studio (only used by `npm run dev` without VITE_STUDIO_LIVE=1).
// Synthetic people — the repo is public. Shapes mirror backend/src/lib/studio/data.js.
const VIDEO_ST = [['Completed', '#037f4c', 'delivered'], ['Approved', '#00c875', 'delivered'], ['Review', '#9cd326', 'review'], ['For Approval', '#cab641', 'review'], ['Fixes Round', '#fdab3d', 'fixes'], ['Working', '#579bfc', 'in_progress'], ['Pending', '#e2445c', 'queued'], ['Ready for Assignment', '#c4c4c4', 'queued'], ['Paused', '#9d99b9', 'paused'], ['Stuck', '#333333', 'stuck']];
const DESIGN_ST = [['Completed', '#00c875', 'delivered'], ['Approved', '#784bd1', 'delivered'], ['Quality Check', '#579bfc', 'review'], ['For Approval', '#ff158a', 'review'], ['Fixes Round', '#cab641', 'fixes'], ['Working', '#fdab3d', 'in_progress'], ['Pending', '#7eb6d4', 'queued'], ['Ready for Assignment', '#c4c4c4', 'queued'], ['Paused', '#9d99b9', 'paused'], ['Stuck', '#e2445c', 'stuck']];
const PRODUCTS = [['Face Cream', '#579bfc'], ['Gravité', '#037f4c'], ['NeoRoot', '#5559df'], ['Anti Gray Serum', '#9d50dd'], ['Hand Cream', '#175a63'], ['Shampoo', '#a1e3f6']];
// Monday's Brands-column colours; most work is Particle's
const BRANDS = [['Particle', '#579bfc'], ['Particle', '#579bfc'], ['Particle', '#579bfc'], ['Ashford', '#fdab3d'], ['Clearstep', '#00c875'], ['Biomella', '#037f4c'], ['Levitas', '#9d50dd'], ['Blurr', '#a1e3f6']];
const PEOPLE = [['101', 'Noa Peretz', 'video'], ['102', 'Itai Cohen', 'video'], ['103', 'Dana Mizrahi', 'video'], ['201', 'Tal Ben-Ami', 'design'], ['202', 'Lior Katz', 'design'], ['203', 'Shira Golan', 'design']];
const REQ = [['301', 'Avi Levi'], ['302', 'Maya Ron'], ['303', 'Gil Adar'], ['304', 'Rina Sol']];
const CAMPAIGNS = ['The Line Up', 'Heart Rate Test', 'Higgsfield Micro Dramas', 'Black Friday 2026', 'Creators Oct', 'Amazon UK', 'Skeptic Videos'];
const PRODUCTIONS = [['PRD26-09', 'Particle Gravité The Heart Rate Test Campaign', 'Post'], ['PRD26-20', 'The Hunt', 'Production'], ['PRD26-18', 'The Math', 'Production'], ['PRD26-73', 'The Triple Threat', 'Production']];

function sundayOf(s) { const d = new Date(`${s}T12:00:00Z`); return add(s, -d.getUTCDay()); }
function rng(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
const add = (d, n) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const at = (d, h) => new Date(`${d}T${String(h).padStart(2, '0')}:00:00+03:00`).toISOString();

export function studioFixture({ from, to }) {
  const r = rng(Number(from.replace(/-/g, '')) % 99991 + 7);
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
  const days = [];
  for (let d = from; d <= to; d = add(d, 1)) days.push(d);
  const st = (board) => (board === 'video' ? VIDEO_ST : DESIGN_ST).map(([label, color, category], i) => ({ label, color, category, index: i }));
  const boards = { video: { key: 'video', label: 'Video', board_id: '1', statuses: st('video') }, design: { key: 'design', label: 'Design', board_id: '2', statuses: st('design') } };
  const people = {};
  for (const [id, name, role] of PEOPLE) people[id] = { id, name, photo: null, email: null, role, counts: {}, effort_s: 0, effort_by_day: {}, bamboo: true, clock_by_day: {}, clocked_s: 0, unassigned_s: 0, out: [] };
  people['203'].out = [{ start: add(from, 2), end: add(from, 3), type: 'time_off', name: 'Vacation' }];
  const requesters = Object.fromEntries(REQ.map(([id, name]) => [id, { id, name, photo: null }]));
  const items = [];
  let n = 0;
  for (const [pid, , role] of PEOPLE) {
    const count = role === 'design' ? 14 : 9;
    for (let i = 0; i < count; i++) {
      const board = role;
      const sts = boards[board].statuses;
      const s = sts[Math.floor(r() * sts.length)];
      const [prod, color] = PRODUCTS[Math.floor(r() * PRODUCTS.length)];
      const camp = CAMPAIGNS[Math.floor(r() * CAMPAIGNS.length)];
      const [brand, brandColor] = BRANDS[Math.floor(r() * BRANDS.length)];
      const tv = board === 'video' && r() > 0.7;
      const effort = s.category === 'queued' ? 0 : Math.round(r() * 9 * 3600);
      const id = String(13000000000 + (++n));
      const it = {
        id, board, division: tv ? 'tv' : board, name: `${prod} | ${camp} | ${tv ? 'TV' : 'Meta'} | Concept ${n}`, title: `Concept ${n}`, subtitle: camp,
        product: { label: prod, color }, brand: { label: brand, color: brandColor, source: r() > 0.5 ? 'column' : 'name' }, type: null, department: { label: tv ? 'TV' : 'Marketing/Media', color: null }, platform: tv ? '' : n % 5 === 0 ? 'Google' : n % 7 === 0 ? 'TikTok' : 'Meta', campaign: camp,
        status: { label: s.label, color: s.color, category: s.category }, group: s.category === 'queued' && r() > 0.5 ? 'Form Requests' : s.label,
        people: s.category === 'queued' && r() > 0.6 ? [] : [pid], requested_by: [REQ[Math.floor(r() * REQ.length)][0]],
        timeline: (() => { const a = Math.floor(r() * days.length); return { from: days[a], to: days[Math.min(days.length - 1, a + Math.floor(r() * 4))] }; })(),
        priority: n % 7 === 0 ? { label: 'Critical ⚠️️', color: '#333333' } : n % 4 === 0 ? { label: 'High', color: '#e2445c' } : n % 3 === 0 ? { label: 'Medium', color: '#fdab3d' } : n % 5 === 0 ? { label: 'Low', color: '#579bfc' } : null,
        deadline: add(from, Math.floor(r() * 12) - 2), versions: 1, created_at: at(add(from, -2 - Math.floor(r() * 18)), 10), monday_url: 'https://monday.com',
        open: s.category !== 'delivered', active_now: ['in_progress', 'fixes'].includes(s.category),
        effort_s: effort, effort_by_person: { [pid]: effort }, effort_total_s: effort + Math.round(r() * 20 * 3600),
        timer_s: Math.round(effort * (1 + r() * 2)), timer_total_s: 0, running: r() > 0.8,
        delivered_in_period: s.category === 'delivered' && r() > 0.4, delivered_at: s.category === 'delivered' ? Date.parse(at(days[1], 15)) : undefined,
      };
      it.life = lifeFor(it, r);
      it.status_since = new Date(Date.now() - Math.floor(r() * 12) * 86400e3 - 3600e3).toISOString();
      // Time in the status now + review over the task's life (work seconds)
      it.in_status = { label: s.label, since: it.status_since, s: Math.round(r() * (s.category === 'review' ? 30 : 15) * 3600), partial: false };
      const rounds = s.category === 'queued' ? 0 : s.category === 'review' || s.category === 'delivered' ? 1 + Math.floor(r() * 3) : Math.floor(r() * 2);
      const qc = board === 'video' ? 'Review' : 'Quality Check';
      it.review = rounds ? { s: 0, rounds, by: { [qc]: Math.round(r() * 8 * 3600), ...(rounds > 1 ? { 'For Approval': Math.round(r() * 12 * 3600) } : {}) }, partial: false } : { s: 0, rounds: 0, by: {}, partial: false };
      it.review.s = Object.values(it.review.by).reduce((a, v) => a + v, 0) + (s.category === 'review' ? it.in_status.s : 0);
      it.effort_days = it.people[0] ? spreadEffort(it, pid, days, today, r) : {};
      if (tv) {
        const c = PRODUCTIONS.find(([, nm]) => nm.toLowerCase().includes(camp.toLowerCase().split(' ').pop()));
        it.tv = c ? { production_id: c[0], name: c[1], stage: c[2], source: 'auto', confidence: 'high', why: `matches “${camp}”`, suggestions: [{ id: c[0], name: c[1], score: 4 }] }
          : { production_id: null, name: null, source: 'ask', confidence: 'low', suggestions: PRODUCTIONS.slice(0, 2).map(([pid2, nm, stg]) => ({ id: pid2, name: nm, stage: stg, score: 1, why: 'partial name' })) };
      }
      items.push(it);
      if (it.people[0]) people[pid].effort_s += effort;
    }
  }
  for (const p of Object.values(people)) {
    // Clock-ins for earlier days someone worked on a task shown here
    for (const it of items) for (const d of Object.keys(it.effort_days?.[p.id] || {})) {
      if (d < from) p.clock_by_day[d] = { in: at(d, 9), out: at(d, 18), hours: 9, open: false };
    }
    for (const d of days) {
      const dow = new Date(`${d}T12:00:00Z`).getUTCDay();
      if (dow > 4 || d > today || p.out.some(o => o.start <= d && o.end >= d)) continue;
      const inH = 9 + Math.floor(r() * 2);
      const outH = 17 + Math.floor(r() * 3);
      p.clock_by_day[d] = { in: at(d, inH), out: d === today ? null : at(d, outH), hours: outH - inH, open: d === today };
      p.clocked_s += (outH - inH) * 3600;
      p.effort_by_day[d] = Math.round(p.effort_s / Math.max(1, days.length) );
    }
    p.unassigned_s = Math.max(0, p.clocked_s - p.effort_s);
  }
  const holidays = [{ start: add(sundayOf(today), 10), end: add(sundayOf(today), 10), type: 'holiday', name: 'Company holiday' }];
  for (const p of Object.values(people)) p.out = [...p.out, ...holidays];
  const emails = ['202', '203', '201'].flatMap((pid, i) => [0, 1].map(k => ({
    id: String(14000000000 + i * 10 + k), board: 'retention', division: 'email', name: `Email | ${CAMPAIGNS[(i + k) % CAMPAIGNS.length]} | Klaviyo flow ${i + k + 1}`, title: `Klaviyo flow ${i + k + 1}`,
    group: 'October Campaigns (2026)', status: k ? { label: 'Design Stage', color: '#fdab3d', category: 'in_progress' } : { label: 'Copy Review', color: '#a25ddc', category: 'review' },
    people: [pid], requested_by: [], deadline: add(from, 3 + i), launch: add(from, 6 + i), timeline: k ? { from: add(from, 1 + i), to: add(from, 2 + i) } : null,
    product: { label: PRODUCTS[i][0], color: PRODUCTS[i][1] }, brand: { label: 'Particle', color: '#579bfc', source: 'default' }, open: true, monday_url: 'https://monday.com',
  })));
  boards.retention = { key: 'retention', label: 'Email', board_id: '3', statuses: [] };
  return {
    emails, holidays,
    period: { from, to, partial: to >= today }, generated_at: new Date().toISOString(), build_ms: 10, today,
    boards, people, requesters, items, productions: PRODUCTIONS.map(([id, name, stage]) => ({ id, name, stage })),
    effort_source: 'bamboohr', capacity: { video: 3, design: 5 }, warnings: [],
  };
}

// Campaign Tracker: the same synthetic tickets over ~10 weeks, each with its campaign
export function fixtureCampaigns() {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
  const d = studioFixture({ from: add(today, -63), to: add(today, 14) });
  return {
    generated_at: d.generated_at, today, boards: { video: d.boards.video, design: d.boards.design }, people: d.people, requesters: d.requesters,
    // Own ids: the dashboard fixture reuses ids with different content per period
    items: d.items.map(it => ({ ...it, id: `9${it.id}`, campaigns: [it.campaign] })), warnings: [],
    // what the server's campaign groups send (lib/studio/campaignGroups.js)
    campaign_groups: {
      groups: [
        { key: 'higgsfield', name: 'Higgsfield Cinematic', icon: '🎬', color: '#7c3aed', about: 'AI story films the editor makes in Higgsfield' },
        { key: 'img2video', name: 'Images into Videos', icon: '🖼️', color: '#0891b2', about: 'Stills brought to life, statics turned into videos' },
        { key: 'holidays', name: 'Holidays & Sales', icon: '🎄', color: '#e2445c', about: 'Seasonal moments, sales and promos' },
        { key: 'launches', name: 'Launches & Retail', icon: '🚀', color: '#ff7a1a', about: 'New products, new markets and retailers' },
        { key: 'faces', name: 'Faces & Partners', icon: '🗣️', color: '#00a36c', about: 'Talent, experts, creators and partnerships' },
        { key: 'tests', name: 'Tests & Other Brands', icon: '🧯', color: '#6b7280', about: 'Smoke tests and the sister brands' },
        { key: 'concepts', name: 'Concept Families', icon: '🧪', color: '#0808f8', about: 'One idea across products' },
        { key: 'evergreen', name: 'Evergreen', icon: '🌿', color: '#9aa1c7', about: 'Everything else' },
      ],
      of: { 'The Line Up': 'evergreen', 'Heart Rate Test': 'evergreen', 'Higgsfield Micro Dramas': 'higgsfield', 'Black Friday 2026': 'holidays', 'Creators Oct': 'faces', 'Amazon UK': 'launches', 'Skeptic Videos': 'concepts' },
    },
  };
}

// Submitted → (started) → completed, with where the calendar time went
function lifeFor(it, r) {
  const sub = Date.parse(it.created_at);
  const end = it.open ? Date.now() : it.delivered_at;
  const total = Math.max(3600e3, end - sub);
  const w = { queued: 0.05 + r() * 0.3, in_progress: 0.1 + r() * 0.25, review: r() * 0.4, fixes: r() * 0.2, paused: r() * 0.1 };
  if (it.status.category === 'queued') { for (const k of Object.keys(w)) w[k] = 0; w.queued = 1; }
  const sum = Object.values(w).reduce((a, v) => a + v, 0);
  const phases = Object.fromEntries(Object.entries(w).filter(([, v]) => v).map(([k, v]) => [k, Math.round((total * v) / sum / 1000)]));
  return {
    submitted: it.created_at,
    started: it.status.category === 'queued' ? null : new Date(sub + phases.queued * 1000).toISOString(),
    completed: it.open ? null : new Date(end).toISOString(),
    partial: false, fix_rounds: phases.fixes ? 1 + Math.floor(r() * 3) : 0, phases,
  };
}

// Hands-on seconds per day: this period's effort on up to 3 workdays, the rest on days before the period
function spreadEffort(it, pid, days, today, r) {
  const out = {};
  const put = (d, s) => { if (s > 0) out[d] = (out[d] || 0) + Math.round(s); };
  const recent = days.filter(d => d <= today && new Date(`${d}T12:00:00Z`).getUTCDay() <= 4).slice(0, 3);
  for (const d of recent) put(d, it.effort_s / recent.length);
  const before = [];
  for (let i = 1; before.length < 3 && i < 14; i++) { const d = add(days[0], -i); if (new Date(`${d}T12:00:00Z`).getUTCDay() <= 4 && r() > 0.3) before.push(d); }
  for (const d of before) put(d, (it.effort_total_s - it.effort_s) / before.length);
  return Object.keys(out).length ? { [pid]: out } : {};
}

// A task's conversation (25 Nov 2026 redesign): formatting, files, likes, seen by, a pin, replies, a status change
const fxPic = (hue, label) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},70%,62%)"/><stop offset="1" stop-color="hsl(${hue + 40},70%,40%)"/></linearGradient></defs><rect width="640" height="480" fill="url(#g)"/><text x="320" y="255" font-family="Arial" font-size="40" font-weight="700" fill="white" text-anchor="middle">${label}</text></svg>`)}`;
export function fixtureUpdates(itemId, page = 1) {
  const at = (h) => new Date(Date.now() - h * 3600e3).toISOString();
  const file = (id, name, ext, size, by, h, pic) => ({ id, name, ext, size, image: !!pic, url: pic || null, thumb: pic || null, at: at(h), by });
  const upd = (o) => ({ html: '', text: '', likes: [], seen: [], files: [], pinned: false, replies: [], ...o });
  if (page > 1) return { item_name: 'Philadelphia Bus Station Poster Campaign for Gravité', page, more: false, updates: [
    upd({ id: `${itemId}-0`, text: 'Kick-off: ticket opened from the Studio.', html: '<p>Kick-off: ticket opened from the Studio.</p>', at: at(170), by: { id: '301', name: 'Avi Levi' } }),
  ] };
  const updates = [
    upd({ id: `${itemId}-6`, text: 'Philadelphia Bus Station Poster Campaign for Gravité Status was changed from Working to Review', at: at(2), by: { id: '202', name: 'Lior Katz' } }),
    upd({ id: `${itemId}-5`, at: at(4), by: { id: '102', name: 'Itai Cohen' },
      html: '<p><a class="user_mention_editor router" href="https://x.monday.com/users/301" data-mention-type="User" data-mention-id="301">@Avi Levi</a> first cut is up — <b>please check the hook in the first 3 seconds</b>.</p><ul><li>Version A: fox close-up opener</li><li>Version B: product first</li></ul><p>Frame.io: <a href="https://f.io/abc123">f.io/abc123</a></p>',
      text: '@Avi Levi first cut is up — please check the hook in the first 3 seconds.\nVersion A: fox close-up opener\nVersion B: product first\nFrame.io: f.io/abc123',
      likes: [{ id: '301', name: 'Avi Levi' }, { id: '202', name: 'Lior Katz' }], seen: [{ id: '301', name: 'Avi Levi' }, { id: '202', name: 'Lior Katz' }, { id: '103', name: 'Dana Mizrahi' }],
      files: [file('f1', 'Gravite_Poster_A.png', 'png', 812000, 'Itai Cohen', 4, fxPic(230, 'Poster A')), file('f2', 'Gravite_Poster_B.png', 'png', 790000, 'Itai Cohen', 4, fxPic(280, 'Poster B')), file('f3', 'Bus_Shelter_Specs.pdf', 'pdf', 1402831, 'Itai Cohen', 4)],
      replies: [
        upd({ id: `${itemId}-5r1`, text: 'Looks great — B is stronger. Just tighten the end card.', html: '<p>Looks great — <b>B</b> is stronger. Just tighten the end card.</p>', at: at(3), by: { id: '301', name: 'Avi Levi' }, likes: [{ id: '102', name: 'Itai Cohen' }] }),
        upd({ id: `${itemId}-5r2`, text: 'On it, new end card in an hour 👍', at: at(2.5), by: { id: '102', name: 'Itai Cohen' } }),
      ] }),
    upd({ id: `${itemId}-4`, at: at(26), by: { id: '301', name: 'Avi Levi' }, pinned: true,
      html: '<p><strong>Department:</strong> Marketing/Media | <strong>Product:</strong> Instant Eye Firming Cream | <strong>Platform:</strong> Meta | <strong>Type:</strong> AI Creator | <strong>Sizes Needed:</strong> 9×16, 4×5 | <strong>Est. Duration:</strong> 45 sec</p>'
        + '<p><strong>TASK NAME:</strong> CGI Mechanism V2</p><p><strong>VIDEO CONCEPT:</strong> CGI, no presenter, calm male voiceover, ~45s, vertical. A new cut of our IEFC CGI Mechanism Demo, same structure: bottle close-up, cross-section of the bottle dispensing a micro-dose, macro of the drop landing on skin, CGI of the film tightening the skin under the eye with a 90-second timer, before / after split, product and guarantee.</p>'
        + '<p><strong>Reference:</strong> <a href="https://storage.googleapis.com/spring-assets-prod/videos/dcc66743-52bc-4f9d-a9d7-c3f5e09742f2_AQOS76YeDbaKbJ35-TVFXEwunLQHVnJywtQ_sX27-HGg1RTU2OOe03DaghOLscOqkNVLta1uyi3HIJGi57ZmtyTbSTkBi6TVokbSoOFFp-SBgA.mp4">https://storage.googleapis.com/spring-assets-prod/videos/dcc66743-52bc-4f9d-a9d7-c3f5e09742f2_AQOS76YeDbaKbJ35.mp4</a></p>'
        + '<p><strong>HOOK VARIATIONS</strong></p><ol><li>Twenty years of eye bags. Ninety seconds. Here’s what actually happens.</li><li>This is what ninety seconds does to an eye bag.</li><li>Watch the film form under the eye.</li></ol>'
        + '<p><strong>0–4s — THE HOOK</strong></p><p><strong>VO:</strong> Twenty years of eye bags. Ninety seconds.</p><p><strong>SUPER:</strong> 90 SECONDS</p>'
        + '<p>Files: <a href="https://www.dropbox.com/scl/fo/abc123/Gravit%C3%A9%20Cologne%20Raw?rlkey=x&dl=0">https://www.dropbox.com/scl/fo/abc123/Gravit%C3%A9%20Cologne%20Raw?rlkey=x&dl=0</a> · Review: <a href="https://f.io/Xy12ab">https://f.io/Xy12ab</a> · Design: <a href="https://www.figma.com/design/AbC123/Face-Wash-Packaging?node-id=1-2">https://www.figma.com/design/AbC123/Face-Wash-Packaging?node-id=1-2</a></p>'
        + '<p><em>— Avi Levi, via CP Studio</em></p>',
      text: 'Department: Marketing/Media | Product: Instant Eye Firming Cream | Platform: Meta | Type: AI Creator | Sizes Needed: 9×16, 4×5 | Est. Duration: 45 sec\nTASK NAME: CGI Mechanism V2\nVIDEO CONCEPT: CGI, no presenter, calm male voiceover, ~45s, vertical. A new cut of our IEFC CGI Mechanism Demo, same structure: bottle close-up, cross-section of the bottle dispensing a micro-dose, macro of the drop landing on skin, CGI of the film tightening the skin under the eye with a 90-second timer, before / after split, product and guarantee.\nReference: https://storage.googleapis.com/…mp4\nHOOK VARIATIONS\n1. Twenty years of eye bags. Ninety seconds.\n2. This is what ninety seconds does to an eye bag.\n3. Watch the film form under the eye.\n0–4s — THE HOOK\nVO: Twenty years of eye bags. Ninety seconds.\nSUPER: 90 SECONDS\nFiles: Dropbox · Review: Frame.io · Design: Figma\n— Avi Levi, via CP Studio',
      seen: [{ id: '102', name: 'Itai Cohen' }, { id: '202', name: 'Lior Katz' }],
      files: [file('f4', 'Gravite_Logo_Pack.ai', 'ai', 1635471, 'Avi Levi', 26), file('f5', 'Moodboard.jpg', 'jpg', 455000, 'Avi Levi', 26, fxPic(30, 'Moodboard'))] }),
    upd({ id: `${itemId}-3`, text: 'Philadelphia Bus Station Poster Campaign for Gravité Status was changed from Pending to Working', at: at(30), by: { id: '102', name: 'Itai Cohen' } }),
  ];
  const files = updates.flatMap(u => [...u.files, ...u.replies.flatMap(r => r.files)]);
  return { item_name: 'Philadelphia Bus Station Poster Campaign for Gravité', page: 1, more: true, updates, files };
}

export function fixtureActivity() {
  const at = (h) => new Date(Date.now() - h * 3600e3).toISOString();
  return { events: [
    { id: 'a6', at: at(2), by: { id: '202', name: 'Lior Katz' }, kind: 'status', from: 'Working', to: 'Review' },
    { id: 'a5', at: at(5), by: { id: '301', name: 'Avi Levi' }, kind: 'deadline', from: '2026-11-24', to: '2026-11-27' },
    { id: 'a4', at: at(28), by: { id: '301', name: 'Avi Levi' }, kind: 'people', added: [{ id: '102', name: 'Itai Cohen' }], removed: [{ id: '103', name: 'Dana Mizrahi' }] },
    { id: 'a3', at: at(29), by: { id: '301', name: 'Avi Levi' }, kind: 'timeline', from: { from: '2026-11-20', to: '2026-11-21' }, to: { from: '2026-11-24', to: '2026-11-26' } },
    { id: 'a2', at: at(30), by: { id: '102', name: 'Itai Cohen' }, kind: 'status', from: '', to: 'Working' },
    { id: 'a1', at: at(52), by: { id: '301', name: 'Avi Levi' }, kind: 'created' },
  ] };
}

export const fixtureInspiration = { date: '2026-10-21', line: 'Just keep swimming.', title: 'Finding Nemo', year: 2003, director: 'Andrew Stanton', image_url: null, source: null };
export const fixtureConnections = { monday: { connected: true }, bamboohr: { connected: false }, tmdb: { connected: false },
  dropbox: { connected: false, base: '/Creative Assets 2026 - MV Sync', redirect_uri: 'http://localhost:5173/api/studio/dropbox/callback' } };

const OPTS = {
  department: ['Marketing/Media', 'TV', 'Amazon', 'CRM', 'Website'], brand: ['Particle', 'Ashford', 'Levitas', 'Clearstep', 'Blurr', 'Biomella'], product: PRODUCTS.map(p => p[0]).concat('Not a Product Task'),
  type: ['Iterations/Cuts/Edits', 'UGC/Creator', 'TV', 'AI Project', 'Motion Design'], priority: ['Critical', 'High', 'Medium', 'Low'],
  sizes: ['9x16', '4x5', '1x1', '16x9'], ai_assist: ['None', 'Claude', 'ChatGPT'], platform: ['Meta', 'Google', 'AppLovin', 'TikTok'], campaign: CAMPAIGNS,
};
const fld = (key, label, type, required, options) => ({ key, label, type, required: !!required, options: options || null });
export const fixtureTicketForm = {
  boards: {
    video: { key: 'video', label: 'Video Projects', fields: [
      fld('department', 'Department', 'status', 1, OPTS.department), fld('brand', 'Brand', 'status', 1, OPTS.brand), fld('product', 'Product', 'status', 1, OPTS.product), fld('type', 'Type', 'status', 1, OPTS.type),
      fld('task_name', 'Task name', 'name', 1), fld('concept', 'Video concept', 'long_text', 1), fld('script', 'Script / message', 'long_text'),
      fld('requested_by', 'Requested by', 'people', 0, REQ.map(r => r[1])), fld('assignee', 'Editor', 'people', 0, PEOPLE.filter(p => p[2] === 'video').map(p => p[1])),
      fld('versions', 'Versions needed', 'number'), fld('priority', 'Priority', 'status', 0, OPTS.priority), fld('sizes', 'Sizes needed', 'dropdown', 0, OPTS.sizes),
      fld('deadline', 'Deadline', 'date'), fld('ai_assist', 'AI assist', 'status', 0, OPTS.ai_assist), fld('platform', 'Platform', 'status', 0, OPTS.platform)] },
    design: { key: 'design', label: 'Design Projects 2.0', fields: [
      fld('department', 'Department', 'status', 1, OPTS.department), fld('brand', 'Brand', 'status', 1, OPTS.brand), fld('product', 'Product', 'status', 1, OPTS.product), fld('task_name', 'Task name', 'name', 1),
      fld('concept', 'Concept', 'long_text', 1), fld('requested_by', 'Requested by', 'people', 0, REQ.map(r => r[1])),
      fld('assignee', 'Designer', 'people', 0, PEOPLE.filter(p => p[2] === 'design').map(p => p[1])), fld('sizes', 'Sizes', 'dropdown', 0, OPTS.sizes),
      fld('deadline', 'Deadline', 'date'), fld('priority', 'Priority', 'status', 0, OPTS.priority)] },
  },
  people: {}, recent: [],
  empty: Object.fromEntries(['department', 'brand', 'product', 'type', 'task_name', 'concept', 'script', 'hook', 'requested_by', 'assignee', 'versions', 'priority', 'sizes', 'deadline', 'ai_assist', 'platform', 'campaign', 'duration', 'supporting_text', 'other_sizes', 'website_task']
    .map(k => [k, ['sizes', 'campaign', 'requested_by', 'assignee'].includes(k) ? [] : ''])),
};
export function fixtureDraft({ messages, draft, files, batch }) {
  const last = batch?.focus || messages[messages.length - 1]?.content || '';
  const design = /static|banner|website|design/i.test(last);
  const product = PRODUCTS.map(p => p[0]).find(p => last.toLowerCase().includes(p.toLowerCase().split(' ')[0])) || draft.product || '';
  const brand = draft.brand || OPTS.brand.find(b => new RegExp(`\\b${b}\\b`, 'i').test(last)) || '';
  const fields = { ...draft, department: draft.department || 'Marketing/Media', brand, product, type: design ? '' : (draft.type || 'Iterations/Cuts/Edits'),
    task_name: draft.task_name || batch?.title || last.slice(0, 60), concept: draft.concept || last, versions: draft.versions || '1', priority: draft.priority || 'Medium',
    sizes: draft.sizes?.length ? draft.sizes : ['9x16'].filter(s => last.includes(s)) };
  const missing = (design ? ['department', 'brand', 'product', 'task_name', 'concept'] : ['department', 'brand', 'product', 'type', 'task_name', 'concept']).filter(k => !fields[k]);
  const links = (last.match(/https?:\/\/[^\s<>"']+/g) || []).map(url => ({ type: 'link', url, title: null, ok: !/fail/.test(url), note: /fail/.test(url) ? 'The page answered 403' : null }));
  const sources = [...(files || []).map(id => ({ type: 'file', id, name: 'attached file', ok: true })), ...links];
  return { reply: missing.length ? `Got it. Which ${missing[0]}?` : 'Ready — review the form and submit.', board: design ? 'design' : 'video', fields, missing, ready: !missing.length, sources };
}

// Local demo of the ticket planner (the real one asks Claude): a list ("1. …", "- …") → one ticket per line; "N statics" →
// ask "separate tickets or versions?"; "N separate tickets" / "split" → splits the request; in a batch, a message
// naming a ticket updates that one only.
export function fixturePlan({ messages, batch = [] }) {
  const users = (messages || []).filter(m => m.role === 'user').map(m => String(m.content || ''));
  const last = users[users.length - 1] || '';
  const isDesign = (t) => /static|banner|website|design|email|deck|amazon/i.test(t);
  const listed = last.split(/\n/).filter(l => /^\s*(?:\d+[.)]|[-•*])\s+/.test(l)).map(l => l.replace(/^\s*(?:\d+[.)]|[-•*])\s+/, '').trim()).filter(Boolean);
  const ticket = (t, i, ref = -1) => ({ ref, title: t.replace(/[|/]/g, ' ').slice(0, 60), board: isDesign(t) ? 'design' : 'video', focus: t, update: true, files: [] });
  if (listed.length >= 2) {
    const tickets = listed.slice(0, 8).map((t, i) => ticket(t, i, i === 0 && batch.length ? 0 : -1));
    return { mode: 'multi', reply: `(Local demo) I'll make ${tickets.length} tickets: ${tickets.map(t => t.title).join(', ')}.`, choices: [], tickets };
  }
  const n = last.match(/\b([2-8])\s+separate tickets\b/i)?.[1] || (/\b(split|separate)\b/i.test(last) ? '2' : null);
  if (n && batch.length <= 1) {
    const about = users.slice(0, -1).reverse().find(u => !/separate|split|one ticket/i.test(u)) || last;
    const tickets = Array.from({ length: Number(n) }, (_, i) => ticket(`${about.slice(0, 48)} — ${i + 1}`, i, i === 0 && batch.length ? 0 : -1));
    return { mode: 'multi', reply: `(Local demo) Split into ${n} tickets.`, choices: [], tickets };
  }
  if (batch.length > 1) {
    const words = last.toLowerCase();
    const hit = batch.findIndex(t => String(t.title || '').toLowerCase().split(/\s+/).some(w => w.length > 3 && words.includes(w)));
    return { mode: 'multi', reply: hit >= 0 ? `(Local demo) Updated ticket ${hit + 1}.` : '(Local demo) Updated all tickets.', choices: [],
      tickets: batch.map((t, i) => ({ ref: i, title: t.title, board: t.board, focus: `${t.title}. ${last}`, update: hit < 0 || hit === i, files: [] })) };
  }
  const many = last.match(/\b([2-8])\s+(statics|banners|videos|edits|ads|emails)\b/i);
  if (many && !/version|one ticket/i.test(last) && !users.slice(0, -1).some(u => /one ticket|separate/i.test(u))) {
    return { mode: 'ask', reply: `(Local demo) ${many[0]} — separate tickets, or one ticket with ${many[1]} versions?`, choices: [`${many[1]} separate tickets`, `One ticket, ${many[1]} versions`], tickets: [ticket(last, 0, batch.length ? 0 : -1)] };
  }
  return { mode: 'single', reply: '', choices: [], tickets: [ticket(last, 0, batch.length ? 0 : -1)] };
}

// Sample "who fits" answers for the local preview (the live ones come from 6 months of finished tickets)
export function fixtureFit(items) {
  const hash = (s) => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const fits = {};
  for (const it of items || []) {
    fits[it.key] = PEOPLE.filter(([, , role]) => role === it.board).map(([id]) => {
      const h = hash(`${it.key}:${id}`);
      const reasons = [];
      if (it.requested_by?.[0]) reasons.push({ kind: 'req', id: it.requested_by[0], n: 3 + (h % 12), of: 24 });
      if (it.type) reasons.push({ kind: 'type', label: it.type, n: 2 + (h % 15), spec: (h % 10) / 10 });
      if (it.product && h % 3) reasons.push({ kind: 'product', label: it.product, n: 2 + (h % 7) });
      return { person: id, score: (h % 100) / 100, days: it.board === 'video' ? 1 + (h % 3) : 1, days_from: 'theirs', done: 20 + (h % 40), reasons: reasons.slice(0, 3) };
    }).sort((a, b) => b.score - a.score);
  }
  return { learned: { since: '2026-05-20', video: 468, design: 818 }, fits };
}

// Sample auto-plan log for the local preview
let planState = null;
function planDemo() {
  if (planState) return planState;
  const at = (h) => new Date(Date.now() - h * 3600e3).toISOString();
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
  const work = (n) => { let d = today; for (let k = 0; k < n; k++) { d = add(d, 1); while (new Date(`${d}T12:00:00Z`).getUTCDay() > 4) d = add(d, 1); } return d; };
  const one = (d) => ({ from: d, to: d });
  planState = {
    settings: { mode: 'on', video_days: 2, design_days: 1, max_moves: 4 },
    suggestions: [
      { key: 'g1', at: at(0.3), person_name: 'Shira Golan', trigger_item: '68', trigger_board: 'design', trigger_name: 'Concept 68', warn: null, rows: [
        { id: 1, kind: 'start', board: 'design', item_id: '68', item_name: 'Concept 68', person_name: 'Shira Golan', before: { from: work(2), to: work(4) }, after: one(today), why: 'started 2 working days early' },
        { id: 2, kind: 'room', board: 'design', item_id: '71', item_name: 'NeoRoot | Social Proof Statics | Meta | Stat Badges', person_name: 'Shira Golan', before: one(today), after: one(work(3)), day: today, deadline: work(7), why: 'too much today' },
        { id: 3, kind: 'room', board: 'design', item_id: '72', item_name: 'Face Cream | Before & After | Meta', person_name: 'Shira Golan', before: one(today), after: one(work(4)), day: today, deadline: null, why: 'too much today' },
      ] },
      { key: 'g2', at: at(3), person_name: 'Dana Mizrahi', trigger_item: '22', trigger_board: 'video', trigger_name: 'Concept 22', warn: 'Still more than a full day tomorrow: everything else that day has already started.', rows: [
        { id: 4, kind: 'start', board: 'video', item_id: '22', item_name: 'Concept 22', person_name: 'Dana Mizrahi', before: null, after: { from: today, to: work(1) }, why: 'started without dates' },
      ] },
    ],
    recent: [
      { id: 9, at: at(26), kind: 'room', board: 'video', item_name: 'Gravité | Hook test | Meta', person_name: 'Dana Mizrahi', before: one(add(today, -1)), after: one(work(1)), why: 'too much yesterday, after “Concept 20” started', done_by: 'Admin User' },
      { id: 8, at: at(50), kind: 'start', board: 'design', item_name: 'Concept 61', person_name: 'Shira Golan', before: { from: add(today, -1), to: today }, after: one(add(today, -2)), why: 'started 1 working day early', done_by: null },
    ],
  };
  return planState;
}
export const fixtureAutoplan = () => JSON.parse(JSON.stringify(planDemo()));
export function fixturePlanSettings(patch) { const s = planDemo(); s.settings = { ...s.settings, ...patch }; return { settings: s.settings }; }
export function fixturePlanDecide(ids, how) {
  const s = planDemo();
  for (const g of s.suggestions) {
    if (how === 'applied') for (const r of g.rows.filter(x => ids.includes(x.id))) s.recent.unshift({ ...r, id: 100 + r.id, at: new Date().toISOString(), done_by: 'Admin User' });
    g.rows = g.rows.filter(r => !ids.includes(r.id));
  }
  s.suggestions = s.suggestions.filter(g => g.rows.length);
  return how === 'applied' ? { done: ids, failed: [] } : { dismissed: ids.length };
}
export function fixturePlanUndo(id) { const r = planDemo().recent.find(x => x.id === id); if (r) Object.assign(r, { undone_at: new Date().toISOString(), undone_by: 'Admin User' }); return { ok: true }; }

/**
 * Local demo of the Studio assistant (the real one asks Claude on the server). Understands one shape only:
 * "<first name> … next week … week after [… deadline]" → that person's tasks starting next week, +7 days.
 */
export function fixtureAssistant({ message = '', people = [], tasks = [] }) {
  const text = message.toLowerCase();
  const who = people.find(p => text.includes(String(p.name || '').split(' ')[0].toLowerCase()));
  const sun = (() => { const t = new Date(); t.setUTCHours(12, 0, 0, 0); return add(t.toISOString().slice(0, 10), -t.getUTCDay()); })();
  const thisWeek = /this week|השבוע/.test(text);   // the sample data mostly sits in the current week
  const [from, to] = thisWeek ? [sun, add(sun, 6)] : [add(sun, 7), add(sun, 13)];
  if (!who) return { reply: '', question: '(Local demo) Whose tasks? Name someone on the team, e.g. “Move Noa’s tasks from next week to the week after and change the deadlines accordingly”.', summaries: [], changes: [] };
  if (/update|comment|status|עדכון/.test(text)) {   // 3 Dec 2026: drafted updates, posted on a click
    const open = tasks.filter(t => t.open !== false && (t.people || []).includes(who.id)).slice(0, 3);
    const updates = open.map(t => ({ id: t.id, board: t.board, title: t.title, text: 'Can you send a status on this today? Where is it and when will it be ready?', mention: [who.id] }));
    return { reply: `(Local demo) Here’s the update for ${who.name.split(' ')[0]}’s ${updates.length} open tasks — edit it if you like, then press Post.`, question: null, summaries: [], changes: [], updates };
  }
  const deadlines = /deadline|דדליין/.test(text);
  const mine = tasks.filter(t => t.open !== false && (t.people || []).includes(who.id) && t.timeline?.from >= from && t.timeline?.from <= to);
  const changes = mine.map(t => ({
    id: t.id, board: t.board, title: t.title,
    next: { timeline: { from: add(t.timeline.from, 7), to: add(t.timeline.to || t.timeline.from, 7) }, ...(deadlines && t.deadline ? { deadline: add(t.deadline, 7) } : {}) },
    before: { timeline: t.timeline, ...(deadlines && t.deadline ? { deadline: t.deadline } : {}) },
  }));
  const first = who.name.split(' ')[0];
  return {
    reply: changes.length ? `(Local demo) Moved ${first}’s ${changes.length} task${changes.length === 1 ? '' : 's'} from ${thisWeek ? 'this week to next week' : 'next week to the week after'}${deadlines ? ' and pushed the deadlines a week' : ''}.` : `(Local demo) ${first} has nothing starting ${thisWeek ? 'this' : 'next'} week.`,
    question: null, summaries: changes.length ? [`${first}: ${thisWeek ? 'this week → next week' : 'next week → the week after'}`] : [], changes,
  };
}

// ── Task pictures + My reel (29 Nov 2026) — made-up creatives for the local preview ──────────────────────────────────
const esc = (s) => String(s || '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
function fxCreative(id, title, product, video) {
  const n = [...String(id)].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const hue = n % 360;
  const w = video ? 540 : 640, h = video ? 960 : 800;
  const words = String(title || 'New creative').toUpperCase().split(/\s+/).slice(0, 4);
  const lines = [words.slice(0, 2).join(' '), words.slice(2).join(' ')].filter(Boolean);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<defs><linearGradient id="g" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="hsl(${hue},55%,78%)"/><stop offset="1" stop-color="hsl(${(hue + 30) % 360},45%,32%)"/></linearGradient>
<linearGradient id="b" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#0b1b5c"/><stop offset="1" stop-color="#22389a"/></linearGradient></defs>
<rect width="${w}" height="${h}" fill="url(#g)"/>
<circle cx="${w * 0.72}" cy="${h * 0.18}" r="${w * 0.32}" fill="white" opacity="0.18"/>
<text x="${w * 0.08}" y="${h * 0.14}" font-family="Arial Narrow, Arial" font-weight="800" font-size="${w * 0.1}" fill="white">${esc(lines[0])}</text>
${lines[1] ? `<text x="${w * 0.08}" y="${h * 0.14 + w * 0.11}" font-family="Arial Narrow, Arial" font-weight="800" font-size="${w * 0.1}" fill="white">${esc(lines[1])}</text>` : ''}
<rect x="${w * 0.36}" y="${h * 0.42}" width="${w * 0.28}" height="${h * 0.42}" rx="${w * 0.05}" fill="url(#b)"/>
<rect x="${w * 0.43}" y="${h * 0.36}" width="${w * 0.14}" height="${h * 0.07}" rx="${w * 0.02}" fill="#d9dbe8"/>
<text x="${w * 0.5}" y="${h * 0.66}" font-family="Arial" font-weight="700" font-size="${w * 0.035}" fill="white" text-anchor="middle" letter-spacing="3">PARTICLE</text>
<text x="${w * 0.5}" y="${h * 0.71}" font-family="Arial" font-size="${w * 0.028}" fill="#c9d0ff" text-anchor="middle">${esc(product || '')}</text>
<text x="${w * 0.08}" y="${h * 0.95}" font-family="Arial" font-size="${w * 0.03}" fill="white" opacity="0.8">Sample picture · local preview</text>
</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
const WIP_CATS = ['in_progress', 'review', 'fixes', 'stuck', 'paused', 'queued'];
export function fixtureThumbs(ids = []) {
  const d = fixtureCampaigns();
  const byId = new Map(d.items.map(it => [String(it.id), it]));
  const thumbs = {};
  for (const id of ids) {
    const it = byId.get(String(id));
    if (!it) { thumbs[id] = null; continue; }
    const n = [...String(id)].reduce((a, ch) => (a + ch.charCodeAt(0)), 0);
    if (n % 7 === 3) { thumbs[id] = null; continue; }   // some tasks have nothing to show yet
    const video = it.board === 'video';
    const pic = fxCreative(id, it.title || it.name, it.product?.label, video);
    thumbs[id] = { thumb: pic, full: pic, play: null, kind: 'image', source: video ? 'frameio' : 'figma', wip: WIP_CATS.includes(it.status?.category) };
  }
  return { thumbs };
}
export function fixtureReel() {
  const d = fixtureCampaigns();
  const me = d.items.find(it => it.people?.length)?.people?.[0] || null;
  const titles = ['Before / after 9x16', 'Barber chair hook', 'Holiday gift set static', 'Founder story cut', 'Mirror test UGC', '3 reasons static', 'Black Friday banner', 'Packshot carousel', 'Dad joke hook', 'Gym bag teaser', 'Skeptic video v2', 'Amazon A+ module'];
  const products = ['Face Cream', 'Anti Gray Serum', 'NeoRoot', 'Gravité', 'Hand Cream', 'Shampoo'];
  const today = new Date();
  const items = titles.map((title, i) => {
    const day = new Date(today.getTime() - (i * 6 + 2) * 86400000).toISOString().slice(0, 10);
    const board = i % 3 === 1 ? 'design' : 'video';
    const id = String(990100 + i);
    const pic = fxCreative(id, title, products[i % products.length], board === 'video');
    return { id, board, title, name: title, product: { label: products[i % products.length], color: ['#e2445c', '#a25ddc', '#00c875', '#579bfc', '#ff7a00', '#0808f8'][i % 6] }, type: null,
      status: { label: 'Completed', category: 'delivered', color: '#00c875' }, date: day, thumb: i === 5 ? null : { thumb: pic, full: pic, play: null, kind: 'image', source: board === 'video' ? 'frameio' : 'dropbox', wip: false } };
  });
  return { me: me ? { id: me } : null, items, warnings: [], generated_at: new Date().toISOString() };
}
export function fixtureVersions(itemId) {
  const d = fixtureCampaigns();
  const it = d.items.find(x => String(x.id) === String(itemId));
  if (!it || it.board !== 'video') return { versions: [] };
  const n = 1 + ([...String(itemId)].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 3);
  return { versions: Array.from({ length: n }, (_, i) => {
    const v = n - i;
    const pic = fxCreative(`${itemId}-v${v}`, `${it.title || it.name} v${v}`, it.product?.label, true);
    return { name: `Cut_v${v}.mp4`, version: v, modified: new Date(Date.now() - i * 2 * 86400000).toISOString(), kind: 'video', thumb: pic, play: null };
  }) };
}
// Brand kit (29 Nov 2026) — made-up links for the local preview; saves stay in this tab
export function fixtureBrandKit() {
  let kit = null;
  try { kit = JSON.parse(sessionStorage.getItem('cp_dev_brandkit') || 'null'); } catch { kit = null; }
  if (kit && !kit.sources) kit.sources = DEMO_SOURCES;
  kit = kit || {
    general: { links: { logos: 'https://www.dropbox.com/scl/fo/demo/Logos', fonts_link: 'https://www.dropbox.com/scl/fo/demo/Fonts', guide: 'https://www.figma.com/design/DEMOdemo1234/Brand-guide' }, fonts: 'Sofia Sans Extra Condensed (titles) · Sofia Sans (text)', colors: [{ name: 'Navy', hex: '#030b2e' }, { name: 'Electric', hex: '#0808f8' }, { name: 'Ice', hex: '#e8ecff' }], notes: 'Logo always on navy or white. Never stretch it.' },
    products: {
      'Face Cream': { links: { packshots: 'https://www.dropbox.com/scl/fo/demo/FaceCream', figma: 'https://www.figma.com/design/DEMOdemo1234/Face-Cream' }, fonts: '', colors: [{ name: 'Jar blue', hex: '#1f3a93' }], notes: 'Use the 2026 jar (silver lid).' },
      NeoRoot: { links: { packshots: 'https://www.dropbox.com/scl/fo/demo/NeoRoot' }, fonts: '', colors: [{ name: 'NeoRoot green', hex: '#1e7a4c' }], notes: '' },
    },
    sources: DEMO_SOURCES,
  };
  const guideDefault = !kit.guide;
  if (guideDefault) kit = { ...kit, guide: DEMO_GUIDE };
  return {
    kit, guide_default: guideDefault, updated_by: 'Demo Admin', updated_at: new Date(Date.now() - 2 * 86400000).toISOString(),
    products: [['Face Cream', '#e2445c'], ['Anti Gray Serum', '#a25ddc'], ['NeoRoot', '#00c875'], ['Gravité', '#579bfc'], ['Hand Cream', '#ff7a00'], ['Shampoo', '#0808f8'],
      ['Neck Cream', '#00a37a'], ['Body Wash', '#1f6feb'], ['Sunscreen', '#ffb000'], ['Face Wash Cleanser', '#00c875'], ['Instant Eye Firming Cream', '#ff7a00']].map(([name, color]) => ({ name, color })),
    copy: {
      terms: [{ text: 'Gravité', brand: 'Particle' }, { text: 'NeoRoot', brand: 'Particle' }, { text: 'Clearstep', brand: 'Clearstep' }, { text: 'particleformen.com', brand: 'Particle' }],
      rules: [{ text: 'Prices end in .99 on Meta, never round numbers.', brand: null }, { text: 'Say “men 45+”, never “old men”.', brand: 'Particle' }, { text: 'One CTA per frame.', brand: null }],
      brands: [{ name: 'Particle', about: "the men's skincare brand Particle (sample)", site: 'particleformen.com', products: [] }, { name: 'Clearstep', about: 'written as one word, only the C capitalised (sample)', site: null, products: ['Antifungal Foot Treatment'] }],
    },
  };
}
export function fixtureSaveBrandKit(kit) {
  try { sessionStorage.setItem('cp_dev_brandkit', JSON.stringify(kit)); } catch { /* ignore */ }
  return fixtureBrandKit();
}
