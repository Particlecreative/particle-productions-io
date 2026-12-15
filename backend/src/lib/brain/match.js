/**
 * Reading a question for the Brain API (pure — tested in test/brainApi.test.js): which product it names ("fc", "Gravite",
 * "anti gray serum"), what kind of thing it wants (TV commercials, productions, brand files, product pictures) and the
 * words left over to look for. "give me all fc commercials files we did" → { product: 'Face Cream', types: ['commercials'],
 * words: [] }.
 */
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const words = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/** Names people use that aren't the product's name or its initials. */
const ALIASES = {
  facecream: 'Face Cream', gravite: 'Gravité', antigray: 'Anti-Gray Serum', antigrey: 'Anti-Gray Serum', antigreyserum: 'Anti-Gray Serum',
  eyecream: 'Instant Eye Firming Cream', eyefirming: 'Instant Eye Firming Cream', neoroot: 'Neoroot', sunscreen: 'Sunscreen', spf: 'Sunscreen',
};

/** Products → a matcher. `names`: every product name the sources use (deduped by spelling: "Gravite" = "Gravité"). */
function productIndex(names = []) {
  const byKey = new Map();          // norm(name) → display name (the first spelling seen with an accent wins)
  for (const n of names) {
    const s = String(n || '').trim();
    if (!s || /^(other|-|none)$/i.test(s)) continue;
    const k = norm(s);
    if (!k) continue;
    if (!byKey.has(k) || (/[^\x00-\x7f]/.test(s) && !/[^\x00-\x7f]/.test(byKey.get(k)))) byKey.set(k, s);
  }
  for (const v of Object.values(ALIASES)) { const k = norm(v); if (!byKey.has(k)) byKey.set(k, v); }
  // Initials ("fc", "ags", "iefc") — only when one product has them
  const initials = new Map();
  for (const [k, name] of byKey) {
    const ws = words(name);
    if (ws.length < 2) continue;
    const ini = ws.map(w => w[0]).join('');
    initials.set(ini, initials.has(ini) && initials.get(ini) !== k ? null : k);
  }
  /** Text → the product's key (norm), or null. */
  const keyOf = (text) => {
    const k = norm(text);
    if (!k) return null;
    if (byKey.has(k)) return k;
    if (ALIASES[k]) return norm(ALIASES[k]);
    if (k.length <= 5 && initials.get(k)) return initials.get(k);
    if (k.endsWith('s') && byKey.has(k.slice(0, -1))) return k.slice(0, -1);   // "face creams"
    return null;
  };
  return {
    keys: byKey,
    keyOf,
    nameOf: (text) => { const k = keyOf(text); return k ? byKey.get(k) : null; },
    /** Does a record's product (a name, or a list of names) match the wanted key? `loose`: "Face Cream Box" counts for Face Cream. */
    matches(value, wantKey, { loose = false } = {}) {
      if (!wantKey) return true;
      const vals = Array.isArray(value) ? value : [value];
      return vals.some((v) => {
        const k = keyOf(v) || norm(v);
        return k === wantKey || (loose && k.startsWith(wantKey));
      });
    },
    list: () => [...byKey.entries()].map(([k, name]) => {
      const ini = [...initials.entries()].find(([, v]) => v === k)?.[0] || null;
      const aliases = Object.entries(ALIASES).filter(([, v]) => norm(v) === k).map(([a]) => a);
      return { name, aliases: [...new Set([ini, ...aliases].filter(Boolean))] };
    }).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

// ── The kind of thing asked for ───────────────────────────────────────────────────────────────────────────────────────
const TYPE_WORDS = {
  commercials: ['commercial', 'commercials', 'tv', 'spot', 'spots', 'ad', 'ads', 'master', 'masters', 'video', 'videos', 'film', 'films'],
  productions: ['production', 'productions', 'shoot', 'shoots', 'project', 'projects', 'prd'],
  brand: ['brand', 'kit', 'brandkit', 'logo', 'logos', 'font', 'fonts', 'typeface', 'typefaces', 'colour', 'colours', 'color', 'colors', 'palette', 'guideline', 'guidelines', 'brandbook'],
  images: ['image', 'images', 'photo', 'photos', 'picture', 'pictures', 'packshot', 'packshots', 'cutout', 'cutouts', 'png', 'pngs', 'render', 'renders'],
};
const TYPE_OF = new Map(Object.entries(TYPE_WORDS).flatMap(([t, ws]) => ws.map(w => [w, t])));
/** Brand-kit words that also narrow which files ("logo" → files with logo in their folder or name). */
const KEEP_AS_FILTER = new Set(['logo', 'logos', 'font', 'fonts', 'typeface', 'typefaces', 'packshot', 'packshots', 'cutout', 'cutouts']);
const STOP = new Set(['the', 'a', 'an', 'all', 'our', 'we', 'us', 'did', 'do', 'done', 'made', 'give', 'me', 'of', 'for', 'with', 'file', 'files',
  'link', 'links', 'to', 'show', 'list', 'find', 'get', 'latest', 'newest', 'last', 'recent', 'and', 'in', 'on', 'from', 'please', 'what',
  'whats', 'are', 'is', 'which', 'where', 'can', 'i', 'have', 'has', 'any', 'every', 'some', 'my', 'you', 'there', 'about', 'version', 'versions',
  'particle', 'pfm', 'cp', 'new', 'current', 'need', 'want', 'send', 'download', 'it', 'its', 'that', 'this', 'those', 'these', 'how', 'many', 'much']);
const LATEST = new Set(['latest', 'newest', 'last', 'recent', 'current', 'new']);
const singular = (w) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w);

/** A question → { product, productKey, types, words, latest, year }. */
function parseQuery(q, index) {
  const ws = words(q).slice(0, 30);
  const used = new Array(ws.length).fill(false);
  let productKey = null;
  // The longest run of words that names a product ("anti gray serum", "face cream", "fc")
  for (let n = Math.min(4, ws.length); n >= 1 && !productKey; n--) {
    for (let i = 0; i + n <= ws.length; i++) {
      if (used.slice(i, i + n).some(Boolean)) continue;
      const phrase = ws.slice(i, i + n).join(' ');
      if (n === 1 && (STOP.has(phrase) || TYPE_OF.has(phrase))) continue;
      const k = index.keyOf(phrase);
      if (k) { productKey = k; for (let j = i; j < i + n; j++) used[j] = true; break; }
    }
  }
  const types = new Set();
  const rest = [];
  let latest = false;
  let year = null;
  ws.forEach((w, i) => {
    if (used[i]) return;
    if (/^20[1-3]\d$/.test(w)) { year = Number(w); return; }
    if (LATEST.has(w)) latest = true;
    const t = TYPE_OF.get(w);
    if (t) { types.add(t); if (KEEP_AS_FILTER.has(w)) rest.push(singular(w)); return; }
    if (STOP.has(w)) return;
    rest.push(w);
  });
  return { product: productKey ? index.keys.get(productKey) : null, productKey, types: [...types], words: [...new Set(rest)], latest, year };
}

/** Every word is somewhere in the text (word starts, so "lie" finds "Lying" but "ram" doesn't find "program"). */
function hasWords(text, ws) {
  if (!ws?.length) return true;
  const hay = ` ${words(text).join(' ')}`;
  return ws.every(w => hay.includes(` ${w}`) || hay.includes(` ${singular(w)}`));
}

module.exports = { norm, words, productIndex, parseQuery, hasWords, TYPE_WORDS };
