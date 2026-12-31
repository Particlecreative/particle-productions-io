/**
 * MEDIUM — the weekly plan by product. Since 31 Dec 2026 (Tomer: "8 at most, instead of about 45") a week is a handful of
 * briefs, so each one has to count: Particle direct only (no SFY / GT / WAC), shared between the products by their spend
 * over the last 30 days (Upspring), each built on that product's best-performing ads. Pure — tested.
 */

/**
 * Share the week's slots by spend (pure). Every brief a product already got in the last 4 weeks divides its turn
 * (spend ÷ (briefs + 1)), so the biggest product gets the most, and the next ones still get theirs over a month.
 * products: [{ product, spend }]; had: { product → { video, design } }; at most `cap` briefs a product a week, one of
 * each format before a second of the same. → [{ product, format, k }] — k: how many this product had before it.
 */
function allocate(products, { video = 0, design = 0, cap = 2, had = {} } = {}) {
  const left = { video, design }, out = [];
  const st = products.filter(p => p.product).map((p, i) => ({ ...p, i, week: 0, n: { video: had[p.product]?.video || 0, design: had[p.product]?.design || 0 } }));
  while (left.video + left.design > 0) {
    const turn = (x) => (Number(x.spend) || 0) / (x.n.video + x.n.design + 1);
    const x = st.filter(p => p.week < cap).sort((a, b) => turn(b) - turn(a) || a.week - b.week || a.i - b.i)[0];
    if (!x) break;
    let format = x.n.video !== x.n.design ? (x.n.video < x.n.design ? 'video' : 'design') : (left.video >= left.design ? 'video' : 'design');
    if (!left[format]) format = format === 'video' ? 'design' : 'video';
    out.push({ product: x.product, format, k: x.n.video + x.n.design });
    x.n[format] += 1; x.week += 1; left[format] -= 1;
  }
  return out;
}

const good = (w) => w.winner || Number(w.percentile) >= 60;
const byStrength = (a, b) => (b.percentile ?? -1) - (a.percentile ?? -1) || b.spend - a.spend;

/**
 * products: [{ product, spend }] sorted by last-30-day spend; winners: Upspring-ranked rows (lane, product, format,
 * percentile, winner, key, headline?); recent: { source_key → briefs in the last 30 days }.
 * → [{ lane, format, move, product, winner, headline?, headline_from?, spend30 }]
 */
function planProducts({ products = [], winners = [], recent = {}, video = 3, design = 3, cap = 2, had = {}, lanes = ['Particle'], perWinner = 3 } = {}) {
  const spend = Object.fromEntries(products.map(p => [p.product, p.spend]));
  const pool = winners.filter(w => lanes.includes(w.lane) && w.product);
  const used = { ...recent };
  const pick = (product, format) => {
    const w = pool.filter(x => x.product === product && x.format === format && good(x) && (used[x.key] || 0) < perWinner).sort(byStrength)[0];
    if (w) used[w.key] = (used[w.key] || 0) + 1;
    return w || null;
  };
  const plan = [];
  const slots = allocate(products, { video, design, cap, had });
  for (const { product, k } of slots.filter(x => x.format === 'video')) {
    const vw = pick(product, 'video');
    if (vw) { plan.push({ lane: 'Particle', format: 'video', move: k % 2 === 0 ? 'ITERATE' : 'REFRESH', product, winner: vw, spend30: spend[product] }); continue; }
    const sw = pool.filter(x => x.product === product && x.format === 'static' && good(x) && x.headline && (used[`hl:${x.key}`] || 0) < 1).sort(byStrength)[0];
    if (sw) { used[`hl:${sw.key}`] = 1; plan.push({ lane: 'Particle', format: 'video', move: 'HEADLINE_HOOK', product, winner: sw, headline: sw.headline, headline_from: sw.headline_from, spend30: spend[product] }); continue; }
    plan.push({ lane: 'Particle', format: 'video', move: 'NEW_ANGLE', product, winner: null, spend30: spend[product] });
  }
  for (const { product, k } of slots.filter(x => x.format === 'design')) {
    const sw = pick(product, 'static');
    if (sw) { plan.push({ lane: 'Particle', format: 'design', move: k % 2 === 0 ? 'ITERATE' : 'REFRESH', product, winner: sw, spend30: spend[product] }); continue; }
    const vw = pool.filter(x => x.product === product && x.format === 'video' && good(x) && (used[x.key] || 0) < perWinner).sort(byStrength)[0];
    if (vw) { used[vw.key] = (used[vw.key] || 0) + 1; plan.push({ lane: 'Particle', format: 'design', move: 'TRANSFER_FORMAT', product, winner: vw, source_format: 'video', spend30: spend[product] }); continue; }
    plan.push({ lane: 'Particle', format: 'design', move: 'NEW_ANGLE', product, winner: null, spend30: spend[product] });
  }
  return plan;
}

/** Product spend over a set of Upspring rows, one lane (pure). → [{ product, spend, video, static, creatives }] sorted */
function productSpend(rows, lanes = ['Particle']) {
  const m = new Map();
  for (const r of rows) {
    if (!r.product || !lanes.includes(r.lane)) continue;
    const x = m.get(r.product) || { product: r.product, spend: 0, video: 0, static: 0, creatives: 0 };
    x.spend += Number(r.spend) || 0; x[r.format === 'static' ? 'static' : 'video'] += Number(r.spend) || 0; x.creatives += 1;
    m.set(r.product, x);
  }
  return [...m.values()].map(x => ({ ...x, spend: Math.round(x.spend), video: Math.round(x.video), static: Math.round(x.static) })).sort((a, b) => b.spend - a.spend);
}

module.exports = { allocate, planProducts, productSpend };
