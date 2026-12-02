/**
 * A Monday ticket link pasted into the script start box → that ticket's brief, for Claude to write from.
 * Read-only: the item's name, its text-like columns and its first update (where the team writes the brief).
 */

/** "https://….monday.com/boards/123/pulses/456" · "…/items/456" · "?item_id=456" → "456", else null (pure). */
function itemIdFrom(text) {
  const t = String(text || '').trim();
  if (!/monday\.com/i.test(t) && !/^\d{5,20}$/.test(t)) return null;
  const m = t.match(/\/(?:pulses|items)\/(\d{5,20})/) || t.match(/[?&]item(?:_id)?=(\d{5,20})/) || t.match(/^(\d{5,20})$/);
  return m ? m[1] : null;
}

// Column types worth reading as part of a brief (people, dates, files, formulas… aren't)
const BRIEF_TYPES = new Set(['text', 'long_text', 'dropdown', 'status', 'link', 'tags', 'mirror', 'board_relation', 'numbers']);
const NOISE_TITLES = /^(status|priority|item id|creation log|last updated|time tracking|week|month|year)$/i;

/** Monday item → { item_id, name, board, group, url, product, fields, brief } (pure — tested). */
function shapeBrief(item) {
  if (!item) return null;
  const fields = [];
  for (const cv of item.column_values || []) {
    const title = String(cv.column?.title || cv.id || '').trim();
    const text = String(cv.text || '').trim();
    if (!text || !BRIEF_TYPES.has(cv.type) || NOISE_TITLES.test(title)) continue;
    if (text.length > 4000) fields.push({ title, text: `${text.slice(0, 4000)}…` });
    else fields.push({ title, text });
  }
  const updates = [...(item.updates || [])].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  const first = updates.find((u) => String(u.text_body || '').trim());
  const productField = fields.find((f) => /product/i.test(f.title));
  const product = productField ? productField.text.split(',')[0].trim() : '';
  const brief = [
    `Ticket: ${item.name}`,
    ...fields.map((f) => `${f.title}: ${f.text}`),
    first ? `\nBrief (first update${first.creator?.name ? `, by ${first.creator.name}` : ''}):\n${String(first.text_body).trim().slice(0, 8000)}` : '',
  ].filter(Boolean).join('\n');
  return {
    item_id: String(item.id),
    name: item.name || '',
    board: item.board?.name || '',
    group: item.group?.title || '',
    url: item.url || '',
    product,
    fields,
    has_update: !!first,
    brief,
  };
}

const ITEM_QUERY = `query ($ids: [ID!]) { items(ids: $ids) {
  id name url board { id name } group { title }
  column_values { id type text column { title } }
  updates(limit: 30) { id text_body created_at creator { name } }
} }`;

/** Read one ticket's brief. `query` is for tests (defaults to the shared Monday client, CP's token, read-only). */
async function readBrief(itemId, { query } = {}) {
  const q = query || require('../monday').mondayQuery;
  const data = await q(ITEM_QUERY, { ids: [String(itemId)] }, { timeoutMs: 20000 });
  const item = data?.items?.[0];
  if (!item) throw Object.assign(new Error('No Monday ticket with that link — check it, or paste the brief itself'), { status: 404, expose: true });
  return shapeBrief(item);
}

module.exports = { itemIdFrom, shapeBrief, readBrief };
