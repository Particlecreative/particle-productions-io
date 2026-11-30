/**
 * SWIPE 🃏 — the structure learner (spec §3.2). Read-only, nightly at 05:00 Asia/Jerusalem and on demand:
 *   1 pages and their dividers (🧴 Single Products, 📦 Bundles …)   2 every page's top-level nodes (sections, month headers)
 *   3 section names parsed with the grammar (misfits → Unparsed)    4 the grid measured from each page's newest sections
 *   5 the alias table (Monday and Figma spellings → one page)       6 the creator table (who signs sections how)
 *   7 a versioned model in swipe_structure, with a diff against the last crawl.
 * Admin edits to aliases / creators are locked and never overwritten. Nothing here writes to Figma or Monday.
 */
const db = require('../../db');
const { ensure } = require('./schema');
const { reader } = require('./figma');
const G = require('./grammar');
const { measure, isBand } = require('./place');
const { pkey } = require('./route');

const median = (xs) => { const a = xs.filter(Number.isFinite).sort((p, q) => p - q); return a.length ? a[Math.floor(a.length / 2)] : null; };
const mode = (xs) => { const c = new Map(); for (const x of xs) if (x != null) c.set(x, (c.get(x) || 0) + 1); return [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null; };

/** Pages → target pages with their divider group. "       ↪ Face Cream" under "🧴 Single Products". (pure) */
function labelPages(pages) {
  const hasArrows = pages.some(p => /^\s*↪/.test(p.name));
  let group = null;
  const out = [];
  pages.forEach((p, i) => {
    const name = String(p.name || '');
    const t = name.trim();
    if (/^[-–—_.\s]*$/.test(t) || /^cover$/i.test(t)) { group = null; return; }
    if (/^↪/.test(t)) { out.push({ page_id: p.id, page_name: name, label: t.replace(/^↪\s*/, '').trim(), group, position: i }); return; }
    if (hasArrows) { group = t; return; }   // a divider page
    out.push({ page_id: p.id, page_name: name, label: t, group: null, position: i });
  });
  return out;
}

/** Measure a page from its top-level nodes and a few of its newest sections' frames. (pure) */
function learnPage(nodes, frameSamples = [], { known = [] } = {}) {
  const sections = nodes.filter(n => n.type === 'SECTION');
  const parsed = sections.map(s => ({ ...s, parsed: G.parseSection(s.name, { known }) }));
  const m = measure(nodes);
  const pads = []; const pitches = []; const sizes = []; const seps = []; const vPads = []; const frameCreator = [];
  for (const smp of frameSamples) {
    const frames = (smp.children || []).filter(f => f.type === 'FRAME' || f.type === 'COMPONENT' || f.type === 'INSTANCE');
    if (!frames.length) continue;
    pads.push(Math.min(...frames.map(f => f.x - smp.x)));
    const xs = [...new Set(frames.map(f => f.x - smp.x))].sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) pitches.push(xs[i] - xs[i - 1]);
    const rows = [...new Map(frames.map(f => [`${f.w}x${f.h}`, f.y])).entries()].sort((a, b) => a[1] - b[1]).map(([k]) => k);
    sizes.push(rows.join(','));
    const sp = G.parseSection(smp.name, { known });
    for (const f of frames) {
      const pf = G.parseFrame(f.name);
      if (!pf.ok) continue;
      if (pf.sep) seps.push(pf.sep);
      if (pf.vPad) vPads.push(pf.vPad);
      if (sp.creator) frameCreator.push(G.fold(pf.base).endsWith(G.fold(sp.creator)));
    }
  }
  const channels = parsed.map(s => s.parsed.channel).filter(Boolean);
  const upper = channels.filter(c => c === c.toUpperCase()).length;
  return {
    grid: {
      padding: median(pads) ?? 100,
      pitch: median(pitches.filter(p => p >= 900 && p <= 2000)) ?? 1300,
      rows: (mode(sizes) || '1200x1200,900x1600').split(','),
      section_h: median(sections.map(s => s.h)) ?? 3100,
      gap: m.gap, header_gap: m.headerGap, bands: m.bands, row_count: m.rows,
    },
    grammar: {
      channel_case: channels.length && upper / channels.length > 0.5 ? 'upper' : 'title',
      frame_creator: frameCreator.length ? frameCreator.filter(Boolean).length >= frameCreator.length / 2 : true,
      sep: mode(seps) || ' ',
      v_pad: mode(vPads) || 1,
      shapes: { evergreen: parsed.filter(s => s.parsed.shape === 'evergreen').length, campaign: parsed.filter(s => s.parsed.shape === 'campaign').length },
    },
    parsed,
  };
}

/** What changed between two crawls (by page). (pure) */
function diffModels(prev, next) {
  const before = new Map(prev.map(p => [`${p.file_key}:${p.page_id}`, p]));
  const after = new Map(next.map(p => [`${p.file_key}:${p.page_id}`, p]));
  const added = next.filter(p => !before.has(`${p.file_key}:${p.page_id}`)).map(p => ({ file_key: p.file_key, label: p.label, group: p.grp }));
  const removed = prev.filter(p => !after.has(`${p.file_key}:${p.page_id}`)).map(p => ({ file_key: p.file_key, label: p.label }));
  const renamed = next.filter(p => before.has(`${p.file_key}:${p.page_id}`) && before.get(`${p.file_key}:${p.page_id}`).label !== p.label)
    .map(p => ({ file_key: p.file_key, from: before.get(`${p.file_key}:${p.page_id}`).label, to: p.label }));
  const grown = next.filter(p => before.has(`${p.file_key}:${p.page_id}`) && p.sections !== before.get(`${p.file_key}:${p.page_id}`).sections)
    .map(p => ({ file_key: p.file_key, label: p.label, from: before.get(`${p.file_key}:${p.page_id}`).sections, to: p.sections }));
  return { added, removed, renamed, sections: grown, first: !prev.length };
}

async function knownCreators() {
  const { rows } = await db.query('SELECT figma_name FROM swipe_creators');
  return rows.map(r => r.figma_name);
}

/** Monday side: the Design board's Product labels and its people (for aliases and the creator table). */
async function mondaySide(boardId) {
  try {
    const monday = require('../monday');
    const meta = await monday.boardMeta(boardId);
    const productCol = Object.values(meta.columns).find(c => c.type === 'dropdown' && /^product$/i.test(c.title));
    const products = productCol ? (meta.dropdowns[productCol.id] || []) : [];
    const users = await monday.mondayQuery('query { users(limit: 300, kind: non_guests) { id name enabled } }').then(d => (d?.users || []).filter(u => u.enabled !== false)).catch(() => []);
    return { products, users };
  } catch (e) { return { products: [], users: [], error: e.message }; }
}

/** Upsert aliases and creators from a crawl (locked rows untouched). */
async function learnTables(model, { products: mondayProducts = [], users = [] }) {
  const productPages = model.filter(p => p.role === 'products');
  let aliases = 0; let creators = 0;
  const putAlias = async (alias, page, source) => {
    const a = G.clean(alias);
    if (!a || a.length > 80) return;
    const r = await db.query(
      `INSERT INTO swipe_aliases (alias, canonical, file_key, page_id, source) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (alias) DO UPDATE SET canonical = EXCLUDED.canonical, file_key = EXCLUDED.file_key, page_id = EXCLUDED.page_id, source = EXCLUDED.source, updated_at = NOW()
       WHERE swipe_aliases.locked = false`, [a, page.label, page.file_key, page.page_id, source]);
    aliases += r.rowCount;
  };
  for (const p of productPages) {
    await putAlias(p.label, p, 'learned');
    const plain = G.fold(p.label).replace(/\b\w/g, c => c.toUpperCase());
    if (pkey(plain) === pkey(p.label) && plain !== p.label) await putAlias(plain, p, 'learned');
    for (const prod of new Set((p.parsedSections || []).map(s => s.parsed.product).filter(Boolean))) {
      if (pkey(prod) === pkey(p.label) || pkey(prod).startsWith(pkey(p.label)) || pkey(p.label).startsWith(pkey(prod))) await putAlias(prod, p, 'learned');
    }
  }
  for (const label of mondayProducts) {
    const k = pkey(label);
    const exact = productPages.find(p => pkey(p.label) === k);
    const close = exact ? null : productPages.filter(p => { const pk = pkey(p.label); return pk.length > 2 && (pk.startsWith(k) || k.startsWith(pk)); });
    const page = exact || (close?.length === 1 ? close[0] : null);
    if (page) await putAlias(label, page, 'monday');
  }
  // creators: every name tag seen at the end of a section name, matched to a Monday person by first name
  const seen = new Map();
  for (const p of model) for (const s of p.parsedSections || []) if (s.parsed.creator) seen.set(s.parsed.creator, (seen.get(s.parsed.creator) || 0) + 1);
  for (const [tag, n] of seen) {
    if (n < 2) continue;   // a one-off word isn't a person yet
    const person = users.filter(u => G.fold(String(u.name).split(' ')[0]) === G.fold(tag));
    const u = person.length === 1 ? person[0] : null;
    const r = await db.query(
      `INSERT INTO swipe_creators (figma_name, monday_person_id, person_name, seen) VALUES ($1, $2, $3, $4)
       ON CONFLICT (figma_name) DO UPDATE SET seen = EXCLUDED.seen,
         monday_person_id = CASE WHEN swipe_creators.locked THEN swipe_creators.monday_person_id ELSE COALESCE(EXCLUDED.monday_person_id, swipe_creators.monday_person_id) END,
         person_name = CASE WHEN swipe_creators.locked THEN swipe_creators.person_name ELSE COALESCE(EXCLUDED.person_name, swipe_creators.person_name) END,
         updated_at = NOW()`, [tag, u ? String(u.id) : null, u?.name || null, n]);
    creators += r.rowCount;
  }
  return { aliases, creators };
}

/**
 * The crawl. Returns { version, files, pages, sections, unparsed, diff }. Runs in the swipe-worker.
 * One file failing (no access) doesn't stop the others; the error is kept on the crawl row.
 */
async function crawl({ by = 'nightly' } = {}) {
  await ensure();
  const { getConfig } = require('./config');
  const cfg = await getConfig();
  const R = reader();
  const { rows: files } = await db.query(`SELECT * FROM swipe_files WHERE (active_to IS NULL OR active_to >= CURRENT_DATE) ORDER BY (lane <> 'Particle'), lane, role, year DESC`);
  const { rows: [crawlRow] } = await db.query('INSERT INTO swipe_crawls (started_by) VALUES ($1) RETURNING version', [by]);
  const version = crawlRow.version;
  const known = await knownCreators();
  const model = []; const fileReport = []; const unparsed = []; const errors = [];
  for (const f of files) {
    try {
      const meta = await R.pages(f.file_key);
      const pages = labelPages(meta.pages);
      const tops = await R.nodes(f.file_key, pages.map(p => p.page_id), { depth: 1 });
      let sectionCount = 0;
      for (const p of pages) {
        const nodes = (tops[p.page_id]?.children || []).filter(n => n.w > 0 && n.h > 0);
        const sections = nodes.filter(n => n.type === 'SECTION');
        const newest = [...sections].sort((a, b) => G.idKey(b.id) - G.idKey(a.id)).slice(0, 3);
        const samples = newest.length ? Object.values(await R.nodes(f.file_key, newest.map(s => s.id), { depth: 1 })) : [];
        const learned = learnPage(nodes, samples, { known });
        sectionCount += sections.length;
        for (const s of learned.parsed) if (!s.parsed.ok) unparsed.push({ file_key: f.file_key, file: meta.name, page: p.label, id: s.id, name: s.name });
        model.push({
          ...p, file_key: f.file_key, role: f.role, grp: p.group, grid: learned.grid, grammar: learned.grammar, sections: sections.length,
          nodes: nodes.map(n => ({ id: n.id, type: n.type, name: n.name, x: n.x, y: n.y, w: n.w, h: n.h, band: isBand(n) || undefined })),
          parsedSections: learned.parsed,
        });
      }
      await db.query('UPDATE swipe_files SET last_modified = $2, name = COALESCE(name, $3) WHERE file_key = $1', [f.file_key, meta.lastModified, meta.name]);
      fileReport.push({ file_key: f.file_key, name: meta.name, role: f.role, lastModified: meta.lastModified, pages: pages.length, sections: sectionCount });
    } catch (e) {
      errors.push(`${f.name || f.file_key}: ${e.message}`);
      fileReport.push({ file_key: f.file_key, name: f.name, role: f.role, error: e.message });
    }
  }
  for (const p of model) {
    await db.query(
      `INSERT INTO swipe_structure (version, file_key, page_id, page_name, label, grp, position, grid, grammar, nodes, sections)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [version, p.file_key, p.page_id, p.page_name, p.label, p.grp, p.position, JSON.stringify(p.grid), JSON.stringify(p.grammar), JSON.stringify(p.nodes), p.sections]);
  }
  const prevV = await db.query(`SELECT version FROM swipe_crawls WHERE status = 'done' AND version < $1 ORDER BY version DESC LIMIT 1`, [version]);
  const prev = prevV.rows[0] ? (await db.query('SELECT file_key, page_id, label, grp, sections FROM swipe_structure WHERE version = $1', [prevV.rows[0].version])).rows : [];
  const diff = diffModels(prev, model);
  const tables = model.length ? await learnTables(model, await mondaySide(cfg.design_board)) : { aliases: 0, creators: 0 };
  const ok = model.length > 0;
  await db.query(`UPDATE swipe_crawls SET status = $2, finished_at = NOW(), files = $3, diff = $4, unparsed = $5, error = $6 WHERE version = $1`,
    [version, ok ? 'done' : 'failed', JSON.stringify(fileReport), JSON.stringify({ ...diff, tables }), JSON.stringify(unparsed.slice(0, 500)), errors.join(' · ') || null]);
  return { version, ok, files: fileReport, pages: model.length, sections: model.reduce((n, p) => n + p.sections, 0), unparsed: unparsed.length, diff, errors };
}

/** The latest good model: files with their pages (no node lists — those come per page). */
async function latest({ withNodes = false } = {}) {
  await ensure();
  const { rows: [c] } = await db.query(`SELECT * FROM swipe_crawls WHERE status = 'done' ORDER BY version DESC LIMIT 1`);
  const { rows: files } = await db.query(`SELECT * FROM swipe_files ORDER BY (lane <> 'Particle'), lane, role, year DESC`);
  if (!c) return { version: null, crawl: null, files: files.map(f => ({ ...f, pages: [] })) };
  const { rows: pages } = await db.query(
    `SELECT file_key, page_id, page_name, label, grp, position, grid, grammar, sections${withNodes ? ', nodes' : ''} FROM swipe_structure WHERE version = $1 ORDER BY file_key, position`, [c.version]);
  return {
    version: c.version, crawl: c,
    files: files.map(f => ({ ...f, pages: pages.filter(p => p.file_key === f.file_key).map(p => ({ ...p, group: p.grp })) })),
  };
}

async function page(fileKey, pageId) {
  const { rows: [c] } = await db.query(`SELECT version FROM swipe_crawls WHERE status = 'done' ORDER BY version DESC LIMIT 1`);
  if (!c) return null;
  const { rows: [p] } = await db.query('SELECT * FROM swipe_structure WHERE version = $1 AND file_key = $2 AND page_id = $3', [c.version, fileKey, pageId]);
  return p ? { ...p, group: p.grp } : null;
}

module.exports = { labelPages, learnPage, diffModels, crawl, latest, page, learnTables };
