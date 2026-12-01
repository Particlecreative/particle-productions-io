/**
 * SWIPE 🃏 — the house style (Tomer, 1 Dec 2026: "we want the fonts and structure to keep being like our designers'
 * hand-made ads in Figma").
 *
 * Read from the designers' own frames on the page a ticket lands on (the newest sections, tall frames first): which
 * typeface and weight each role uses (headline, subhead, body, CTA, badge, legal), how big relative to the frame, its
 * line height, letter spacing and case, and the names they give their layers. The picture engines are told those
 * fonts, and the Figma rebuild sets its live text in them, named the team's way. Cached a day per page.
 */
const ROLES = ['headline', 'subhead', 'body', 'cta', 'badge', 'legal', 'logo'];
const BY_NAME = [
  ['headline', /head|title|hook|main ?(text|copy)|^h1$/i],
  ['subhead', /sub|tagline|^h2$/i],
  ['cta', /cta|button|btn|shop now|learn more|read more/i],
  ['badge', /badge|sticker|stamp|% ?off|sale|discount/i],
  ['legal', /legal|disclaim|terms|\*|fine ?print/i],
  ['logo', /logo|brand ?mark|wordmark/i],
  ['body', /body|copy|desc|callout|bullet|benefit|text/i],
];
const CTA_WORDS = /^(shop now|learn more|read more|buy now|get yours|see the list|order now|try it|discover|claim)/i;

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const hex = (c) => (c ? `#${[c.r, c.g, c.b].map(v => Math.round((v || 0) * 255).toString(16).padStart(2, '0')).join('').toUpperCase()}` : null);

/** A text layer's role: its name when the designer named it, else its size and words. (pure) */
function roleOf(t, rank) {
  const named = t.name && t.name.trim() !== String(t.text || '').trim();   // Figma names an unnamed text layer after its words
  if (named) for (const [role, re] of BY_NAME) if (re.test(t.name)) return role;
  if (CTA_WORDS.test(String(t.text || '').trim())) return 'cta';
  if (/^\s*\*|terms|results may vary/i.test(t.text || '')) return 'legal';
  if (/\d+\s*%|\boff\b/i.test(t.text || '') && String(t.text).length < 24) return 'badge';
  return rank === 0 ? 'headline' : rank === 1 ? 'subhead' : 'body';
}

const WEIGHTS = { 100: 'Thin', 200: 'ExtraLight', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold', 900: 'Black' };
/** Figma's weight + italic → the style name fonts use ("Black Italic", "Italic"). (pure) */
function styleOf(weight = 400, italic = false) {
  const w = WEIGHTS[Math.round((Number(weight) || 400) / 100) * 100] || 'Regular';
  return italic ? (w === 'Regular' ? 'Italic' : `${w} Italic`) : w;
}

/** Every text layer in a frame, with its style, in frame coordinates. (pure) */
function textsOf(frame) {
  const fb = frame.absoluteBoundingBox || { x: 0, y: 0, width: 1, height: 1 };
  const out = [];
  const walk = (n, depth) => {
    if (!n || n.visible === false || depth > 12) return;
    if (n.type === 'TEXT' && String(n.characters || '').trim()) {
      const st = n.style || {};
      const b = n.absoluteBoundingBox || {};
      const fill = (n.fills || []).find(f => f.type === 'SOLID' && f.visible !== false);
      out.push({
        name: n.name, text: String(n.characters).slice(0, 200), family: st.fontFamily, style: st.fontStyle || styleOf(st.fontWeight, st.italic),
        weight: st.fontWeight || 400, size: st.fontSize || 0, line_height: st.lineHeightPercentFontSize || null, letter_spacing: st.letterSpacing && st.fontSize ? Math.round((st.letterSpacing / st.fontSize) * 1000) / 10 : 0,
        text_case: st.textCase || 'ORIGINAL', align: st.textAlignHorizontal || 'LEFT', color: hex(fill?.color), y: Math.round((b.y ?? 0) - fb.y),
      });
    }
    for (const c of n.children || []) walk(c, depth + 1);
  };
  walk(frame, 0);
  return out;
}

/** Frames (as Figma documents) → the house style. (pure) */
function learn(frames = []) {
  const per = Object.fromEntries(ROLES.map(r => [r, []]));
  const names = Object.fromEntries(ROLES.map(r => [r, new Map()]));
  const layerPos = new Map();
  let n = 0;
  for (const f of frames) {
    const w = f.absoluteBoundingBox?.width || 0;
    if (!w) continue;
    n++;
    const texts = textsOf(f).filter(t => t.family && t.size);
    const bySize = [...texts].sort((a, b) => b.size - a.size);
    for (const t of texts) {
      const role = roleOf(t, bySize.indexOf(t));
      per[role].push({ ...t, ratio: t.size / w });
      if (t.name && t.name.trim() !== t.text.trim() && t.name.length <= 40) names[role].set(t.name, (names[role].get(t.name) || 0) + 1);
    }
    (f.children || []).forEach((c, i) => {
      const k = String(c.name || '').trim();
      if (!k || k.length > 40) return;
      const v = layerPos.get(k) || { n: 0, pos: 0 };
      layerPos.set(k, { n: v.n + 1, pos: v.pos + i / Math.max(1, (f.children || []).length - 1) });
    });
  }
  const roles = {};
  for (const r of ROLES) {
    const list = per[r];
    if (!list.length) continue;
    const fonts = new Map();
    for (const t of list) { const k = `${t.family}|${t.style}`; fonts.set(k, (fonts.get(k) || 0) + 1); }
    const [family, style] = [...fonts.entries()].sort((a, b) => b[1] - a[1])[0][0].split('|');
    const cases = new Map(); for (const t of list) cases.set(t.text_case, (cases.get(t.text_case) || 0) + 1);
    const colors = new Map(); for (const t of list) if (t.color) colors.set(t.color, (colors.get(t.color) || 0) + 1);
    roles[r] = {
      family, style: style && style !== 'null' ? style : 'Regular', n: list.length,
      size_ratio: Math.round(median(list.map(t => t.ratio)) * 10000) / 10000,
      line_height: median(list.map(t => t.line_height).filter(Boolean)),
      letter_spacing: median(list.map(t => t.letter_spacing)),
      text_case: [...cases.entries()].sort((a, b) => b[1] - a[1])[0][0],
      color: [...colors.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null,
    };
  }
  const layer_names = {};
  for (const r of ROLES) { const top = [...names[r].entries()].sort((a, b) => b[1] - a[1])[0]; if (top && top[1] >= 2) layer_names[r] = top[0]; }
  const layer_order = [...layerPos.entries()].filter(([, v]) => v.n >= Math.max(2, n / 2)).sort((a, b) => a[1].pos / a[1].n - b[1].pos / b[1].n).map(([k]) => k);
  return { frames: n, roles, layer_names, layer_order };
}

/** The style in words, for the picture engines. (pure) */
function describe(house) {
  const h = house?.roles?.headline; const b = house?.roles?.body || house?.roles?.subhead;
  if (!h) return '';
  const caps = (r) => (r.text_case === 'UPPER' ? ', all caps' : '');
  return `Typography like this team's own ads: the headline in ${h.family} ${h.style}${caps(h)}${b ? `; supporting text in ${b.family} ${b.style}${caps(b)}` : ''}${house.roles.cta ? `; the button in ${house.roles.cta.family} ${house.roles.cta.style}${caps(house.roles.cta)}` : ''}.`;
}

/** The plugin's font for a role: the team's, with a safe fallback. (pure) */
function fontFor(house, role, fallback) {
  const r = house?.roles?.[role] || (role !== 'headline' ? house?.roles?.body || house?.roles?.subhead : null);
  return r ? { family: r.family, style: r.style, fallback } : fallback;
}

// ── reading the page (Figma REST, read-only) ──
const cache = new Map();
/** The newest tall frames on the page a ticket lands on: [{ id, name, w, h }]. */
async function recentFrames(target, { max = 4 } = {}) {
  const fileKey = target?.route?.file_key; const pageId = target?.route?.page_id;
  if (!fileKey || !pageId) return { fileKey, frames: [] };
  const page = await require('./structure').page(fileKey, pageId);
  const sections = (page?.nodes || []).filter(x => x.type === 'SECTION').sort((a, b) => (b.y - a.y) || (b.x - a.x)).slice(0, 6);
  if (!sections.length) return { fileKey, frames: [] };
  const kids = await require('./figma').reader().nodes(fileKey, sections.map(s => s.id), { depth: 1 });
  const frames = [];
  for (const s of sections) {
    const fs = (kids[s.id]?.children || []).filter(c => c.type === 'FRAME' && c.w > 0 && c.h > 0);
    const tall = fs.find(f => /900\s*x\s*1600/i.test(f.name)) || [...fs].sort((a, b) => (b.h / b.w) - (a.h / a.w))[0];
    if (tall) frames.push(tall);
    if (frames.length >= max) break;
  }
  return { fileKey, frames };
}

async function houseStyle(target) {
  const key = `${target?.route?.file_key}:${target?.route?.page_id}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 24 * 3600 * 1000) return hit.house;
  let house = null;
  try {
    const { fileKey, frames } = await recentFrames(target, { max: 4 });
    if (frames.length) {
      const trees = await require('./figma').reader().trees(fileKey, frames.map(f => f.id));
      house = { ...learn(Object.values(trees)), page: target.route.page_label || null, read_at: new Date().toISOString() };
    }
  } catch (e) { console.warn('[swipe] house style skipped:', e.message); }
  cache.set(key, { at: Date.now(), house });
  if (cache.size > 80) cache.delete(cache.keys().next().value);
  return house;
}

module.exports = { roleOf, textsOf, styleOf, learn, describe, fontFor, recentFrames, houseStyle, ROLES };
