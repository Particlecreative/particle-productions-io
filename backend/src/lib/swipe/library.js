/**
 * SWIPE 🃏 — the archetype library (spec §5.6): the ad layouts the team used in 2026, recognised from section names in
 * the last crawl, with real past sections as examples. Template status (Built / Learning / Off) lives in settings;
 * nothing is Built until the auto-layout templates exist (build phase 2). AfterLife win rates join later.
 */
const G = require('./grammar');
const structure = require('./structure');

const ARCHETYPES = [
  { key: 'comparison', name: 'Comparison', re: /\bvs\.?\b|versus|comparison|compar|us\s*(?:vs|v)\s*them|instead of/i },
  { key: 'quote', name: 'Quote card', re: /\bquote|testimonial|\bsaid\b|\bsays\b/i },
  { key: 'before_after', name: 'Before & after', re: /before\s*(?:&|and|\/|-)?\s*after|\bb\s*[&/]\s*a\b|transformation/i },
  { key: 'annotated', name: 'Annotated face', re: /annotat|call-?outs?|face map|zones?\b|arrows?/i },
  { key: 'text_led', name: 'Text-led', re: /text[- ]?(?:led|only|static)|copy[- ]?only|headline[- ]?only|typograph|notes? app|tweet|post[- ]it/i },
  { key: 'social_proof', name: 'Social proof', re: /reviews?|rating|stars?\b|customers?|social proof|ugc|bubbles?|comments?/i },
  { key: 'model_slogan', name: 'Model + slogan', re: /model|slogan|man to man|portrait|lifestyle/i },
  { key: 'bold', name: 'Bold statement', re: /bold|statement|claim|press headline|manifesto|truth/i },
  { key: 'chart', name: 'Chart', re: /chart|graph|\bstats?\b|data|results?\b|\d+\s*%/i },
  { key: 'sale_hero', name: 'Sale hero', re: /\bsale\b|%\s*off|\boff\b|discount|bfcm|black friday|cyber|deal|extra \d+/i },
  { key: 'receipt', name: 'Receipt offer', re: /receipt/i },
  { key: 'amazon', name: 'Amazon badge', re: /amazon/i },
  { key: 'partner', name: 'Partner proof', re: /partner|as seen|featured|press\b|award|doctor|derm/i },
];

/** Which archetype a concept name reads as (first match), or null. (pure) */
function classify(concept) {
  const c = String(concept || '');
  return ARCHETYPES.find(a => a.re.test(c))?.key || null;
}

async function library(cfg) {
  const model = await structure.latest({ withNodes: true });
  const all = [];
  for (const f of model.files) {
    for (const p of f.pages) {
      for (const n of p.nodes || []) {
        if (n.type !== 'SECTION') continue;
        const parsed = G.parseSection(n.name);
        if (!parsed.ok) continue;
        all.push({ file_key: f.file_key, file: f.name, page: p.label, page_id: p.page_id, id: n.id, name: G.unescape(n.name), concept: parsed.concept, product: parsed.product, creator: parsed.creator, archetype: classify(parsed.concept) });
      }
    }
  }
  const status = cfg?.templates || {};
  return {
    version: model.version,
    sections: all.length,
    unclassified: all.filter(s => !s.archetype).length,
    archetypes: ARCHETYPES.map(a => {
      const mine = all.filter(s => s.archetype === a.key).sort((x, y) => G.idKey(y.id) - G.idKey(x.id));
      return { key: a.key, name: a.name, count: mine.length, share: all.length ? mine.length / all.length : 0, examples: mine.slice(0, 3), status: status[a.key] || 'learning', win_rate: null };
    }),
  };
}

module.exports = { ARCHETYPES, classify, library };
