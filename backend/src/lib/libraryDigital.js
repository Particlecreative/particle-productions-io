/**
 * The Library ↔ digital versions (Tomer, 16 Dec 2026: "the library needs to be connected to the digital versions of each
 * commercial — you can find the dropbox links on Monday").
 *
 * Every "… Digital Versions" / "TV to Digital" ticket on the Video Projects board keeps its delivery folder in the Dropbox
 * column. This sync reads those tickets, matches each one to the TV commercial(s) it was cut from, lists the folder and keeps
 * its videos in the Library as 'digital' files (source 'monday'), one row per file (4x5, 9x16, 16x9 …).
 *  - a confident match is linked automatically; a close call is left for an editor, with suggestions
 *  - a link chosen by hand is kept: the sync never moves it again
 *  - read-only on Monday and Dropbox
 */
const db = require('../db');
const mondayApi = require('./monday');
const dbx = require('./creative/providers/dropbox');
const lib = require('./library');
const { linkKind } = require('./creative/snapshot');

const BRAND = 'particle';
const BOARD = '5433027071'; // Video Projects
const COL = { status: 'status', type: 'label4', product: 'dropdown_mm8qh5b', productOld: 'label9', dropbox: 'link4__1', frame: 'link', sizes: 'multi_select_Mjj2VFZH' };
const RELIST_MS = 24 * 3600 * 1000;
const MAX_LISTS_PER_RUN = 80;

// ── Which tickets are digital versions of a TV commercial ──
const DIGITAL = /\bdigital\s+versions?\b|\bversions?\s+for\s+digital\b|\bdigital\s+edit\b|\btv\s+to\s+digital\b|\btv\s+digital\b|\bcreate\s+digital\b|\bfor\s+digital\b|\bdigital\s+commercials?\b/i;
const NOT_DIGITAL = /\bdigital\s+script\b|\bdigital\s+cta\b/i;
const isDigitalTicket = (name) => DIGITAL.test(String(name || '')) && !NOT_DIGITAL.test(String(name || ''));

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const productKey = (s) => {
  const k = fold(s).replace(/[^a-z]/g, '');
  return !k || /^(multipleproducts|allproducts|brandformance|other)$/.test(k) ? null : k;
};
const urlIn = (text, host) => {
  const m = String(text || '').match(new RegExp(`https?://[^\\s]*${host}[^\\s]*`, 'i'));
  return m ? m[0].replace(/[),.;]+$/, '') : null;
};

// ── Words → tokens ──
const STOP = new Set([
  // the ticket's own vocabulary
  'digital', 'version', 'versions', 'edit', 'edits', 'cut', 'cuts', 'create', 'please', 'copy', 'new', 'hook', 'hooks', 'commercial', 'commercials',
  'tv', 'meta', 'youtube', 'google', 'chatgpt', 'claude', 'gemini', 'tiktok', 'instagram', 'facebook', 'sizes', 'size', 'resizes', 'resize',
  'sites', 'site', 'url', 'urls', 'screen', 'cta', 'vo', 'com', 'reframe', 'subtitles', 'seconds', 'sec', 'secs', 'project', 'video', 'videos',
  'final', 'finals', 'short', 'ugc', 'creator', 'campaign', 'production', 'test2',
  // filler
  'the', 'and', 'for', 'with', 'from', 'into', 'our', 'your', 'its', 'this', 'that', 'are', 'was', 'not', 'all', 'one', 'two', 'three',
  // brand / domains
  'particle', 'particlemen', 'particleformen', 'particlegray', 'particlesunscreen', 'particlecream', 'gravitemen', 'gogravite', 'products', 'product', 'multiple',
]);
// Real words, but too common to point at one commercial on their own
const WEAK = new Set(['you', 'most', 'men', 'man', 'guys', 'guy', 'more', 'sale', 'sales', 'have', 'she', 'won', 'what', 'why', 'would', 'get', 'back', 'old']);
const IRREGULAR = { wives: 'wife', women: 'woman' };

function stem(t) {
  if (IRREGULAR[t]) return IRREGULAR[t];
  let s = t;
  if (s.length > 4 && s.endsWith('ies')) s = `${s.slice(0, -3)}y`;
  else if (s.length > 3 && s.endsWith('s') && !s.endsWith('ss')) s = s.slice(0, -1);
  if (s.length > 6 && s.endsWith('ment')) s = s.slice(0, -4);
  else if (s.length > 4 && s.endsWith('ed')) s = s.slice(0, -2);
  else if (s.length > 5 && s.endsWith('ing')) s = s.slice(0, -3);
  return s;
}
function tokens(text) {
  return fold(text).split(/[^a-z0-9]+/).filter(t => t.length >= 3 && !/^\d+s?$/.test(t) && !/^x\d$/.test(t) && !STOP.has(t)).map(stem);
}
const same = (a, b) => a === b || (Math.min(a.length, b.length) >= 5 && (a.startsWith(b) || b.startsWith(a)));
const compact = (s) => fold(s).replace(/[^a-z]/g, '');

/** "Chosen AI 60s V1 Why Would You" → "chosen ai why would you": the commercial without its length / version marks. */
const familyOf = (title) => fold(title)
  .replace(/\(.*?\)/g, ' ').replace(/\bversion\s*#?\s*\d+\b/g, ' ').replace(/\bv\d+\b/g, ' ').replace(/\b\d{1,3}\s?s\b/g, ' ')
  .replace(/[^a-z0-9]+/g, ' ').trim();

/** A Monday item → the ticket, or null when it isn't a digital-versions ticket. */
function parseTicket(item) {
  if (!item || !isDigitalTicket(item.name)) return null;
  const col = Object.fromEntries((item.column_values || []).map(c => [c.id, c]));
  const text = (id) => String(col[id]?.text || '').trim();
  const folder = urlIn(text(COL.dropbox), 'dropbox\\.com');
  const frame = urlIn(text(COL.frame), 'frame\\.io') || urlIn(text(COL.frame), 'f\\.io');
  const product = text(COL.product).split(',')[0].trim() || text(COL.productOld) || null;
  const name = String(item.name).trim();
  const dur = name.match(/(?:^|[^0-9])(\d{2,3})\s?(?:s|sec|secs|seconds)\b/i);
  const lang = name.match(/\b(arabic|spanish|italian|hebrew|french|german)\b/i);
  return {
    id: String(item.id),
    name,
    url: item.url || `https://particle-for-men.monday.com/boards/${BOARD}/pulses/${item.id}`,
    status: text(COL.status) || null,
    type: text(COL.type) || null,
    product,
    product_key: productKey(product),
    sizes: text(COL.sizes) || null,
    folder_url: folder,
    frame_url: frame,
    listable: !!folder && linkKind(folder) === 'dropbox_folder',
    created_at: item.created_at || null,
    updated_at: item.updated_at || null,
    duration_hint: dur ? Number(dur[1]) : null,
    language: lang ? { arabic: 'AR', spanish: 'ES', italian: 'IT', hebrew: 'HE', french: 'FR', german: 'DE' }[lang[1].toLowerCase()] : null,
    plural: /\bcommercials\b/i.test(name),
  };
}

/** Two tickets on one folder (a copy of a ticket): keep the newest. */
function dedupe(tickets) {
  const by = new Map();
  for (const t of tickets) {
    const k = t.folder_url ? String(t.folder_url).replace(/[?#].*$/, '').toLowerCase() : `id:${t.id}`;
    const prev = by.get(k);
    if (!prev || String(t.updated_at || '') > String(prev.updated_at || '')) by.set(k, t);
  }
  return [...by.values()];
}

/**
 * Commercials (the Library's TV masters, one per sheet row / CP file) → families: the same spot in its lengths and
 * versions ("Most Men 30s", "Most Men 30s v2"). Each commercial: { group, title, product, production_id, duration }.
 */
function familiesOf(commercials) {
  const fams = new Map();
  for (const c of commercials) {
    const pk = productKey(c.product);
    const productTok = new Set(tokens(c.product || ''));
    const fam = familyOf(c.title);
    const key = `${pk || '-'}|${fam}`;
    if (!fams.has(key)) {
      const core = [...new Set(tokens(fam).filter(t => !productTok.has(t)))];
      const comp = compact(fam.split(' ').filter(w => !productTok.has(stem(w))).join(''));
      fams.set(key, { key, family: fam, product_key: pk, core, compact: comp, commercials: [] });
    }
    fams.get(key).commercials.push(c);
  }
  return [...fams.values()];
}

function scoreFamily(f, ticketTok, ticketCompact) {
  let hits = f.core.filter(ct => ticketTok.some(tt => same(tt, ct)));
  // "Line Up" in the ticket, "Lineup" in the sheet
  if (hits.length < f.core.length && f.compact.length >= 5 && ticketCompact.includes(f.compact)) hits = f.core.slice();
  const strong = hits.filter(t => !WEAK.has(t));
  const coverage = f.core.length ? hits.length / f.core.length : 0;
  // …and how much of the ticket's own subject the commercial explains ("You Look Different" ≠ "Something Different")
  const told = ticketTok.length ? ticketTok.filter(tt => f.core.some(ct => same(tt, ct))).length / ticketTok.length : 0;
  return { f, hits: hits.length, strong: strong.length, coverage, told, words: f.family.split(' ').length };
}

/** The commercials of the chosen families: the ticket's length if it names one, else the 60s if there is one, else all. */
function pickLength(fams, hint) {
  const all = fams.flatMap(f => f.commercials);
  const near = (c, d) => c.duration && Math.abs(Number(c.duration) - d) <= 5;
  if (hint) { const m = all.filter(c => near(c, hint)); if (m.length) return m; }
  const sixty = all.filter(c => near(c, 60));
  return sixty.length ? sixty : all;
}

/**
 * Which commercial(s) a ticket's digital versions belong to.
 * → { groups: [sheet group / item keys], production_id, why, suggestions: [{ groups, title }] }
 */
function matchTicket(t, commercials, productions = []) {
  const fams = familiesOf(commercials).filter(f => (t.product_key ? f.product_key === t.product_key : f.product_key == null));
  const productTok = new Set([...tokens(t.product || ''), ...(t.product_key === 'antigrayserum' ? ['ag'] : [])]);
  const name = String(t.name).split(/\s+[—–]\s+/)[0];
  const tok = [...new Set(tokens(name))].filter(x => !productTok.has(x) && x !== 'ags');
  const comp = compact(name);
  const done = (chosen, why) => {
    const cs = pickLength(chosen, t.duration_hint);
    const prods = [...new Set(cs.map(c => c.production_id || null))];
    return { groups: cs.map(c => c.group), production_id: prods.length === 1 ? prods[0] : null, why, suggestions: [] };
  };

  // Nothing but the product ("Hand Cream Digital versions"): the product's only commercial
  if (!tok.length) {
    if (fams.length === 1) return done(fams, `the only ${t.product || ''} commercial`.replace(/\s+/g, ' '));
    return { groups: [], production_id: null, why: null, suggestions: [] };
  }

  const ranked = fams.map(f => scoreFamily(f, tok, comp))
    // every word of the commercial in the ticket — or half of it, when every word of the ticket is in the commercial;
    // and a real word in common (or three: "Why Would You")
    .filter(s => s.hits && (s.strong || s.coverage === 1 || s.hits >= 3) && (s.coverage === 1 || (s.coverage >= 0.5 && s.told === 1)))
    .sort((a, b) => (b.coverage - a.coverage) || (b.hits - a.hits) || (b.strong - a.strong));
  if (ranked.length) {
    const top = ranked[0];
    const tied = ranked.filter(s => s.coverage === top.coverage && s.hits === top.hits && s.strong === top.strong);
    const label = (s) => s.f.commercials[0].title.replace(/\s+\d{1,3}s\b.*$/i, '').trim() || s.f.commercials[0].title;
    if (tied.length === 1) return done([top.f], `“${label(top)}” in the ticket name`);
    // A tie: several commercials ("2 Rush Commercials", "Phil Simms TV commercials"), or one production's spots
    const prods = new Set(tied.flatMap(s => s.f.commercials.map(c => c.production_id || '')));
    if (t.plural || (prods.size === 1 && !prods.has(''))) return done(tied.map(s => s.f), tied.map(label).join(' + '));
    // The plain one of a spot's versions ("Your Wife Is Lying" over "Your Wife Is Lying LP 2")
    const fewest = Math.min(...tied.map(s => s.words));
    const plain = tied.filter(s => s.words === fewest);
    if (plain.length === 1 && tied.every(s => s.f.core.every(c => plain[0].f.core.includes(c)) || s === plain[0])) return done([plain[0].f], `“${label(plain[0])}” in the ticket name`);
    return { groups: [], production_id: null, why: null, suggestions: tied.slice(0, 4).map(s => ({ groups: pickLength([s.f], t.duration_hint).map(c => c.group), title: label(s) })) };
  }

  // No commercial by that name: a production by that name ("The Birthday Party", "Excitement")
  const pr = productions.map(p => {
    const pTok = new Set([...(p.product_type || []).flatMap(x => tokens(x))]);
    const core = [...new Set(tokens(p.name))].filter(x => !pTok.has(x) && !productTok.has(x));
    const hits = core.filter(ct => tok.some(tt => same(tt, ct)));
    const productOk = !t.product_key || (p.product_type || []).some(x => productKey(x) === t.product_key) || compact(p.name).includes(t.product_key);
    return { p, core, hits: hits.length, strong: hits.filter(h => !WEAK.has(h)).length, productOk };
  }).filter(x => x.productOk && x.core.length && x.hits === x.core.length && (x.strong || x.hits >= 2))
    .sort((a, b) => b.hits - a.hits);
  if (pr.length && !(pr[1] && pr[1].hits === pr[0].hits)) {
    const p = pr[0].p;
    const cs = commercials.filter(c => c.production_id === p.id);
    return { groups: cs.map(c => c.group), production_id: p.id, why: `production “${p.name}”`, suggestions: [] };
  }
  return { groups: [], production_id: null, why: null, suggestions: [] };
}

/** "FaceCream_PhilSimmsAntiAging_9x16_V1_Omri.mp4" → "Phil Simms Anti Aging": which spot a file in a shared folder is. */
function variantOf(fileName) {
  let s = String(fileName || '').replace(/\.[a-z0-9]{2,4}$/i, '');
  const m = s.match(/(^|[^0-9])(16|9|4|1)\s?[x×]\s?(9|16|5|1)(?![0-9])/i);
  if (m) s = s.slice(0, m.index + m[1].length);
  s = s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_]+/g, ' ');
  s = s.replace(/(?<![a-zà-ÿ])(face\s?cream|gravit[eé]|anti[\s-]?gray(\s?serum)?|ags|sunscreen|hand\s?cream|neck\s?cream|varros|claude|chatgpt|digital|versions?|tv\s+to|tv|meta|youtube|reframe|final|fc)(?![a-zà-ÿ])/gi, ' ');
  s = s.replace(/\s+/g, ' ').replace(/^[\s\-–—|.]+|[\s\-–—|.]+$/g, '').trim();
  return s || null;
}

/** The folder's videos (old / archive sub-folders and screen grabs left out). */
async function listFolder(url) {
  const files = await dbx.listSharedFolder(url, { maxDepth: 2, maxFiles: 80 });
  return files.filter(f => f.kind === 'video' && !/\/(old|archive|archived|wip|previous|backup|unused)\//i.test(`${f.path}/`.replace(/[^/]+\/$/, '')));
}

// ── Storage ──
let ready = null;
function ensure() {
  if (!ready) {
    ready = (async () => {
      await db.query(`CREATE TABLE IF NOT EXISTS library_digital (
        monday_item_id    TEXT PRIMARY KEY,
        brand_id          TEXT NOT NULL,
        name              TEXT NOT NULL,
        product           TEXT,
        status            TEXT,
        sizes             TEXT,
        monday_url        TEXT,
        folder_url        TEXT,
        frame_url         TEXT,
        ticket_created_at TIMESTAMPTZ,
        ticket_updated_at TIMESTAMPTZ,
        match             JSONB NOT NULL DEFAULT '{}',
        locked            BOOLEAN NOT NULL DEFAULT FALSE,
        locked_by         TEXT,
        listed_at         TIMESTAMPTZ,
        files             INTEGER,
        error             TEXT,
        seen_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`);
      await db.query(`DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'library_items_source_check' AND pg_get_constraintdef(oid) NOT LIKE '%monday%') THEN
          ALTER TABLE library_items DROP CONSTRAINT library_items_source_check;
          ALTER TABLE library_items ADD CONSTRAINT library_items_source_check CHECK (source IN ('cp', 'sheet', 'monday'));
        END IF;
      END $$`);
    })().catch((e) => { ready = null; throw e; });
  }
  return ready;
}

async function loadCommercials(brandId) {
  const { rows } = await db.query(
    `SELECT id, title, product, production_id, specs FROM library_items WHERE brand_id = $1 AND category = 'tv_master' ORDER BY created_at`, [brandId]);
  const by = new Map();
  for (const r of rows) {
    const group = r.specs?.group || r.id;
    if (!by.has(group)) by.set(group, { group, title: r.title, product: r.product, production_id: r.production_id || null, duration: r.specs?.duration || lib.classify(`${r.title}.mov`).specs.duration || null });
  }
  return [...by.values()];
}
async function loadProductions(brandId) {
  const { rows } = await db.query(
    `SELECT id, project_name AS name, product_type FROM productions WHERE brand_id = $1 AND COALESCE(stage, '') NOT ILIKE '%cancel%'`, [brandId]);
  return rows.map(p => ({ ...p, product_type: Array.isArray(p.product_type) ? p.product_type : [] }));
}

/** Point a ticket's files at its commercial(s) / production. */
async function applyMatch(ticketId, match) {
  await db.query(
    `UPDATE library_items SET production_id = $2, specs = jsonb_set(specs, '{for_groups}', $3::jsonb), updated_at = NOW()
      WHERE source = 'monday' AND specs->>'ticket' = $1
        AND (production_id IS DISTINCT FROM $2 OR specs->'for_groups' IS DISTINCT FROM $3::jsonb)`,
    [ticketId, match.production_id || null, JSON.stringify(match.groups || [])]
  );
}

async function storeFiles(t, files, match, productLabel) {
  const keep = [];
  for (const f of files) {
    const c = lib.classify(f.name);
    const specs = {
      ...(c.specs.aspect ? { aspect: c.specs.aspect } : {}),
      ...(c.specs.duration ? { duration: c.specs.duration } : {}),
      ...((c.specs.language || t.language) ? { language: c.specs.language || t.language } : {}),
      ...(c.specs.version ? { version: c.specs.version } : {}),
      variant: variantOf(f.name),
      ticket: t.id,
      for_groups: match.groups || [],
    };
    const key = `monday:${t.id}:${f.key}`;
    keep.push(key);
    await db.query(
      `INSERT INTO library_items (brand_id, production_id, category, title, product, url, entry_key, file_name, ext, file_kind, size_bytes, file_modified, specs, source, source_key, added_by)
       VALUES ($1,$2,'digital',$3,$4,$5,$6,$7,$8,'video',$9,$10,$11,'monday',$12,'Monday sync')
       ON CONFLICT (source_key) DO UPDATE SET production_id = EXCLUDED.production_id, title = EXCLUDED.title, product = EXCLUDED.product, url = EXCLUDED.url,
         entry_key = EXCLUDED.entry_key, file_name = EXCLUDED.file_name, ext = EXCLUDED.ext, size_bytes = EXCLUDED.size_bytes,
         file_modified = EXCLUDED.file_modified, specs = EXCLUDED.specs, updated_at = NOW()`,
      [BRAND, match.production_id || null, specs.variant || t.name.slice(0, 200), productLabel, t.folder_url, f.key, f.name, f.ext || dbx.extOf(f.name),
        f.size || null, f.modified || null, JSON.stringify(specs), key]
    );
  }
  // Files gone from the folder
  await db.query(`DELETE FROM library_items WHERE source = 'monday' AND specs->>'ticket' = $1 AND NOT (source_key = ANY($2::text[]))`, [t.id, keep]);
  return keep.length;
}

let running = null;
/** The hourly job (and "Sync now"). → { ok, tickets, linked, listed, files, removed, … } */
function syncDigital({ force = false, by = 'sync' } = {}) {
  if (running) return running;
  running = (async () => {
    const t0 = Date.now();
    await ensure();
    const { items, truncated } = await mondayApi.fetchAllItems(BOARD, {
      cols: Object.values(COL), maxPages: 6,
      queryParams: { rules: [{ column_id: 'name', compare_value: 'digital', operator: 'contains_text' }] },
    });
    const tickets = dedupe(items.map(parseTicket).filter(Boolean));
    const [commercials, productions, prev] = await Promise.all([
      loadCommercials(BRAND), loadProductions(BRAND),
      db.query('SELECT * FROM library_digital WHERE brand_id = $1', [BRAND]).then(r => r.rows),
    ]);
    const had = Object.fromEntries(prev.map(r => [r.monday_item_id, r]));
    const productLabel = (t, m) => commercials.find(c => m.groups?.includes(c.group))?.product
      || commercials.find(c => productKey(c.product) === t.product_key)?.product || t.product || null;

    let linked = 0; let listed = 0; let files = 0; let failed = 0;
    for (const t of tickets) {
      const old = had[t.id];
      const match = old?.locked ? old.match : matchTicket(t, commercials, productions);
      if ((match.groups || []).length || match.production_id) linked++;
      const due = t.listable && (force || !old?.listed_at || old.folder_url !== t.folder_url
        || (t.updated_at && new Date(t.updated_at) > new Date(old.listed_at)) || Date.now() - new Date(old.listed_at).getTime() > RELIST_MS);
      let count = old?.files ?? null;
      let error = old?.error ?? null;
      let listedAt = old?.listed_at || null;
      if (due && listed < MAX_LISTS_PER_RUN) {
        listed++;
        try {
          count = await storeFiles(t, await listFolder(t.folder_url), match, productLabel(t, match));
          error = null; listedAt = new Date();
        } catch (e) { error = String(e.message || e).slice(0, 300); failed++; }
      } else if (!t.listable) {
        count = 0; error = t.folder_url ? 'The files are in this Dropbox folder (an old Dropbox path CP can’t list) — open it in Dropbox' : 'No Dropbox link on the ticket yet';
      }
      if (!old || JSON.stringify(old.match) !== JSON.stringify(match)) await applyMatch(t.id, match);
      files += count || 0;
      await db.query(
        `INSERT INTO library_digital (monday_item_id, brand_id, name, product, status, sizes, monday_url, folder_url, frame_url, ticket_created_at, ticket_updated_at,
                                      match, listed_at, files, error, seen_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,NOW())
         ON CONFLICT (monday_item_id) DO UPDATE SET name = $3, product = $4, status = $5, sizes = $6, monday_url = $7, folder_url = $8, frame_url = $9,
           ticket_created_at = $10, ticket_updated_at = $11, match = CASE WHEN library_digital.locked THEN library_digital.match ELSE $12 END,
           listed_at = $13, files = $14, error = $15, seen_at = NOW()`,
        [t.id, BRAND, t.name, t.product, t.status, t.sizes, t.url, t.folder_url, t.frame_url, t.created_at, t.updated_at,
          JSON.stringify(match), listedAt, count, error]
      );
    }
    // Tickets gone (renamed, deleted, now a copy of another) — only after a full read, so a Monday hiccup never empties the Library
    let removed = 0;
    if (tickets.length && !truncated) {
      const keep = tickets.map(t => t.id);
      const gone = prev.filter(r => !keep.includes(r.monday_item_id)).map(r => r.monday_item_id);
      if (gone.length) {
        removed = (await db.query(`DELETE FROM library_items WHERE source = 'monday' AND specs->>'ticket' = ANY($1::text[])`, [gone])).rowCount;
        await db.query('DELETE FROM library_digital WHERE monday_item_id = ANY($1::text[])', [gone]);
      }
    }
    return { ok: true, by, ms: Date.now() - t0, tickets: tickets.length, linked, listed, failed, files, removed, pending: tickets.filter(t => t.listable).length - listed };
  })().catch(e => ({ ok: false, by, error: e.message }))
    .finally(() => { running = null; });
  return running;
}

/** For GET /api/library: every ticket with its links and match. */
async function ticketsFor(brandId) {
  if (brandId !== BRAND) return { tickets: [], last_synced_at: null };
  await ensure().catch(() => {});
  const { rows } = await db.query(
    `SELECT monday_item_id AS id, name, product, status, sizes, monday_url, folder_url, frame_url, ticket_created_at, ticket_updated_at,
            match, locked, locked_by, listed_at, files, error, seen_at
       FROM library_digital WHERE brand_id = $1 ORDER BY ticket_updated_at DESC NULLS LAST`, [brandId]).catch(() => ({ rows: [] }));
  const last = rows.reduce((m, r) => (!m || r.seen_at > m ? r.seen_at : m), null);
  // Out of date (no job ran yet, e.g. right after a deploy): sync in the background, the next load shows it
  if (!last || Date.now() - new Date(last).getTime() > 2 * 3600 * 1000) syncDigital().catch(() => {});
  return { tickets: rows, last_synced_at: last };
}

/** An editor links a ticket by hand (groups = commercials; production_id optional) — or hands it back to the sync with auto. */
async function setMatch(ticketId, { groups, production_id: productionId, auto }, by) {
  await ensure();
  const { rows: [row] } = await db.query('SELECT * FROM library_digital WHERE monday_item_id = $1', [String(ticketId)]);
  if (!row) throw Object.assign(new Error('Ticket not found'), { status: 404 });
  let match;
  if (auto) {
    const [commercials, productions] = await Promise.all([loadCommercials(row.brand_id), loadProductions(row.brand_id)]);
    const t = parseTicket({ id: row.monday_item_id, name: row.name, url: row.monday_url, column_values: [
      { id: COL.product, text: row.product || '' }, { id: COL.dropbox, text: row.folder_url || '' }] });
    match = t ? matchTicket(t, commercials, productions) : { groups: [], production_id: null, why: null, suggestions: [] };
  } else {
    const gs = Array.isArray(groups) ? groups.map(String).slice(0, 20) : [];
    let pid = productionId || null;
    if (!pid && gs.length) {
      const { rows: owners } = await db.query(
        `SELECT DISTINCT production_id FROM library_items WHERE brand_id = $1 AND category = 'tv_master' AND (specs->>'group' = ANY($2::text[]) OR id::text = ANY($2::text[]))`,
        [row.brand_id, gs]);
      if (owners.length === 1) pid = owners[0].production_id || null;
    }
    match = { groups: gs, production_id: pid, why: `linked by ${by || 'an editor'}`, suggestions: [] };
  }
  await db.query('UPDATE library_digital SET match = $2, locked = $3, locked_by = $4 WHERE monday_item_id = $1',
    [row.monday_item_id, JSON.stringify(match), !auto, auto ? null : by || null]);
  await applyMatch(row.monday_item_id, match);
  return { ...row, match, locked: !auto };
}

module.exports = { BOARD, isDigitalTicket, parseTicket, dedupe, familyOf, tokens, matchTicket, variantOf, syncDigital, ticketsFor, setMatch, ensure };
