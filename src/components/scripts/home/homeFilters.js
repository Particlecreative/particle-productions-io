// The Scripts home's filters, sort and grouping — pure (tested in backend/test/scriptsHome.test.js).

export const DEFAULT_FILTERS = { q: '', status: 'all', product: 'all', production: 'all', owner: 'all', mine: false, sort: 'updated', group: false };

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** "All" leaves archived scripts out; the Archived tab shows only them. */
export function filterCards(cards = [], f = DEFAULT_FILTERS) {
  const words = norm(f.q).split(/\s+/).filter(Boolean);
  return cards.filter((c) => {
    if (f.status === 'all' ? c.status === 'archived' : c.status !== f.status) return false;
    if (f.product !== 'all' && (c.product || '') !== f.product) return false;
    if (f.production === 'none' ? !!c.production_id : f.production !== 'all' && c.production_id !== f.production) return false;
    if (f.owner !== 'all' && (c.owner || '') !== f.owner) return false;
    if (f.mine && !c.mine) return false;
    if (words.length) {
      const hay = norm(`${c.title} ${c.product || ''} ${c.project_name || ''} ${c.production_id || ''} ${c.owner || ''}`);
      if (!words.every(w => hay.includes(w))) return false;
    }
    return true;
  });
}

export function sortCards(cards = [], sort = 'updated') {
  const t = (v) => Date.parse(v) || 0;
  const list = [...cards];
  if (sort === 'title') return list.sort((a, b) => String(a.title).localeCompare(String(b.title), undefined, { numeric: true, sensitivity: 'base' }));
  if (sort === 'created') return list.sort((a, b) => t(b.created_at) - t(a.created_at));
  return list.sort((a, b) => t(b.updated_at) - t(a.updated_at));
}

/** Grouped by production — the most recently edited production first, scripts without one last. */
export function groupCards(cards = []) {
  const groups = new Map();
  for (const c of cards) {
    const k = c.production_id || '';
    if (!groups.has(k)) groups.set(k, { id: k || null, name: c.project_name || (k ? k : 'No production'), cards: [] });
    groups.get(k).cards.push(c);
  }
  const t = (g) => Math.max(...g.cards.map(c => Date.parse(c.updated_at) || 0));
  return [...groups.values()].sort((a, b) => (!a.id) - (!b.id) || t(b) - t(a));
}

/** Counts per status (for the tabs) and the choices in each filter, from all the cards. */
export function facets(cards = []) {
  const counts = { all: 0, draft: 0, review: 0, approved: 0, production: 0, archived: 0 };
  const products = new Set(); const owners = new Set(); const productions = new Map();
  for (const c of cards) {
    counts[c.status] = (counts[c.status] || 0) + 1;
    if (c.status !== 'archived') counts.all += 1;
    if (c.product) products.add(c.product);
    if (c.owner) owners.add(c.owner);
    if (c.production_id) productions.set(c.production_id, c.project_name || c.production_id);
  }
  const abc = (a, b) => a.localeCompare(b);
  return {
    counts,
    products: [...products].sort(abc),
    owners: [...owners].sort(abc),
    productions: [...productions].map(([id, name]) => ({ id, name })).sort((a, b) => abc(a.name, b.name)),
  };
}
