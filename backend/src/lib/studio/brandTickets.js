/**
 * Brand partners (Tomer, 2 Dec 2026): Efi & Roei run Clearstep, Levitas, Blurr and Biomella — "they are not Particle,
 * they are other brands that ask tickets from the Particle studio". Role "Brand": they see ONLY their brands' tickets.
 *
 * Every Video + Design ticket for a set of brands: Monday is asked for the tickets with the Brands column set to one of
 * them, the brand named in the ticket name (or the Design board's old Brand text), or asked for by someone on the brand
 * team — then each ticket's brand is decided the way the Studio does (studio/brand.js) and only those brands stay.
 * A ticket the team asked for that names no brand at all stays too (brand: null). Open tickets + the ones delivered in
 * the last year (Home shows the last 30 days; the Ads Library shows them all).
 *
 * The team: everyone with role Brand whose brands overlap — "Roei sees all of Efi's requests".
 */
const db = require('../../db');
const monday = require('../monday');
const { getCreativeConfig } = require('../creative/config');
const { normalizeItem, knownProductsOf } = require('../creative/snapshot');
const { boardStatuses } = require('./data');
const { mondayIdOf } = require('./myRequests');
const userBrands = require('../userBrands');

const SKIP = new Set(['working_time', 'files', 'concept', 'hook', 'finished_files']);
const DAY = 86400000;
const KEEP_DONE_DAYS = 365;

/** The Monday filter for one board: any of these rules (pure — tested). */
function rulesFor({ columns: c = {}, meta, brands, teamIds }) {
  const rules = [];
  if (teamIds.length && c.requested_by && meta.columns[c.requested_by]) rules.push({ column_id: c.requested_by, compare_value: teamIds.map(id => `person-${id}`), operator: 'any_of' });
  if (c.brand_status && meta.columns[c.brand_status]) {
    const map = meta.statusMaps?.[c.brand_status]?.byLabel || {};
    const idx = brands.map(b => map[String(b).trim().toLowerCase()]).filter(i => i != null).map(Number);
    if (idx.length) rules.push({ column_id: c.brand_status, compare_value: idx, operator: 'any_of' });
  }
  for (const b of brands) {
    rules.push({ column_id: 'name', compare_value: [b], operator: 'contains_text' });
    if (c.brand && meta.columns[c.brand]) rules.push({ column_id: c.brand, compare_value: [b], operator: 'contains_text' });
  }
  return rules;
}

/** Keep a ticket? Its brand is one of theirs — or the team asked for it and it names no brand. (pure — tested) */
function keepTicket(it, { brands, teamIds }) {
  if (brands.includes(it.brand?.label)) return true;
  const ours = (it.requested_by || []).some(id => teamIds.includes(String(id)));
  return ours && (!it.brand || it.brand.source === 'default');
}

async function buildBrandTickets({ brands, teamIds = [], brandId = 'particle', now = Date.now() }) {
  const config = await getCreativeConfig(brandId);
  const keys = Object.keys(config.boards);
  const metas = {};
  await Promise.all(keys.map(async bk => { metas[bk] = await monday.boardMeta(config.boards[bk].board_id); }));
  const knownProducts = new Set();
  for (const bk of keys) knownProductsOf(metas[bk], config.boards[bk].columns, knownProducts);
  const boards = {}, items = [], warnings = [];
  await Promise.all(keys.map(async (bk) => {
    const board = config.boards[bk];
    const meta = metas[bk];
    const c = board.columns;
    const rules = rulesFor({ columns: c, meta, brands, teamIds });
    if (!rules.length) return;
    const { statusCategory, legend } = boardStatuses(bk, board, meta);
    boards[bk] = legend;
    const cols = [...new Set(Object.entries(c).filter(([role, id]) => id && !SKIP.has(role)).map(([, id]) => id))].filter(id => meta.columns[id]);
    const { items: raws, truncated } = await monday.fetchAllItems(board.board_id, {
      cols, maxPages: 6, deadline: now + 45000, queryParams: { rules, operator: 'or' },
    });
    if (truncated) warnings.push(`${board.label}: more than 3,000 tickets — the oldest are missing`);
    const ctx = { boardKey: bk, board, meta, config, bounds: { fromMs: now, toMs: now }, now, knownProducts, statusCategory };
    for (const raw of raws) {
      const it = normalizeItem(raw, ctx);
      if (!keepTicket(it, { brands, teamIds })) continue;
      if (!brands.includes(it.brand?.label)) it.brand = null;   // the team's ticket that names no brand
      it.open = statusCategory(it.status.label) !== 'delivered';
      const touched = Date.parse(it.updated_at || it.created_at || 0) || 0;
      if (!it.open && now - touched > KEEP_DONE_DAYS * DAY) continue;
      it.team = (it.requested_by || []).some(id => teamIds.includes(String(id)));
      for (const k of ['_iv', 'tracked_s_week', 'tracked_days', 'assets', 'media_refs']) delete it[k];
      items.push(it);
    }
  }));
  // who's on them and who asked (names + pictures)
  const ids = [...new Set(items.flatMap(it => [...(it.people || []), ...(it.requested_by || [])]).concat(teamIds))];
  let users = [];
  try { users = await monday.usersByIds(ids); } catch (e) { warnings.push(`People lookup failed (${e.message})`); }
  const people = {};
  for (const u of users) {
    const t = config.team?.[String(u.id)] || {};
    people[String(u.id)] = { id: String(u.id), name: t.display_name || u.name, photo: u.photo_small || u.photo_thumb_small || null, role: t.role || null };
  }
  items.sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
  return { brands, items, people, boards, warnings, generated_at: new Date(now).toISOString() };
}

/** The brand team of someone: role Brand, brands overlapping theirs → [{ cp_id, name, email, monday_id }]. */
async function teamOf(brands) {
  if (!brands.length) return [];
  await userBrands.ensure();
  const { rows } = await db.query(`SELECT id, name, email, to_jsonb(u)->'studio_brands' AS b FROM users u
    WHERE role = 'Brand' AND COALESCE(active, true) AND deleted_at IS NULL`);
  const mates = rows.filter(r => Array.isArray(r.b) && r.b.some(x => brands.includes(x)));
  return Promise.all(mates.map(async (m) => ({ cp_id: String(m.id), name: m.name, monday_id: (await mondayIdOf({ id: m.id, email: m.email }).catch(() => null))?.id || null })));
}

/**
 * A person's brand tickets, shared for 2 minutes per brand set. brands: theirs (role Brand), or an admin's pick for a
 * preview. → { brands, team, me, items, people, boards, warnings, generated_at }
 */
async function getBrandTickets({ user, brands: pick = null, brandId = 'particle', force = false }) {
  const brands = userBrands.clean(pick?.length ? pick : await userBrands.of(user.id));
  if (!brands.length) return { brands: [], team: [], me: null, items: [], people: {}, boards: {}, warnings: ['No brands are set for you yet — ask the studio to set your brands in CP.'] };
  const team = await teamOf(brands);
  const teamIds = [...new Set(team.map(t => t.monday_id).filter(Boolean))].sort();
  const key = `studio:${brandId}:brandtickets:${brands.join(',')}:${teamIds.join(',')}`;
  if (force) monday.clearCache(key);
  const data = await monday.cached(key, 2 * 60 * 1000, () => buildBrandTickets({ brands, teamIds, brandId }));
  const me = team.find(t => t.cp_id === String(user.id)) || (await mondayIdOf(user).then(m => (m ? { cp_id: String(user.id), name: user.name, monday_id: m.id } : null)).catch(() => null));
  return { ...data, team, me };
}

/** Is this ticket one of their brands' (role Brand)? From the same 2-minute list — a miss reloads it (at most once a minute). */
const lastForced = new Map();
async function isBrandTicket(user, itemId) {
  const has = (d) => d.items.some(it => String(it.id) === String(itemId));
  const d = await getBrandTickets({ user });
  if (has(d)) return true;
  const k = d.brands.join(',');
  if (Date.now() - (lastForced.get(k) || 0) < 60000) return false;
  lastForced.set(k, Date.now());
  return has(await getBrandTickets({ user, force: true }));
}

module.exports = { getBrandTickets, buildBrandTickets, isBrandTicket, teamOf, rulesFor, keepTicket };
