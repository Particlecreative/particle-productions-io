/**
 * Captain Caption — telling people about a wrong price (Tomer, 13 Dec 2026: "if price is incorrect ping"; ping = the
 * designer / editor of the ticket + Aviad, who owns the sales — the extra people are captain_config.price_list.ping).
 * The note itself is on the file (Figma layer / Frame.io frame); this is the Monday update that tags them, posted as
 * the Captain's own Monday user, once per set of wrong prices on a ticket (a re-check with the same prices stays quiet).
 */
const db = require('../../db');
const { mondayQuery } = require('../monday');
const { PREFIX } = require('./monday');
const { logEvent } = require('./log');

const MENTIONS_API_VERSION = '2025-10';   // create_update's mentions_list exists from 2025-07 on (CP runs on 2024-10)

/** The note on the file for a wrong price. Pure. */
function priceComment(i) {
  const q = (s) => `"${String(s ?? '').trim()}"`;
  const why = `${i.note || 'doesn’t match the price sheet'}${i.rule ? ` · price sheet: ${i.rule}` : ''}`;
  return i.fix ? `${PREFIX} price ${q(i.found)} → ${q(i.fix)} — ${why}` : `${PREFIX} please check the price ${q(i.found)} — ${why}`;
}

/** Same wrong prices → same key (order doesn't matter). Pure. */
const pingKey = (issues) => [...new Set((issues || []).map(i => `${String(i.found).replace(/\s/g, '')}→${String(i.fix ?? '?').replace(/\s/g, '')}`))].sort().join(' | ');

/**
 * The Monday update: "prices to fix on this ticket … • 9x16: "$59" → "$29" — …". Pure.
 * The people aren't named in the text: Monday adds the tag of everyone in mentions_list at the end of the update
 * (named in the text as well, each showed twice — 13 Dec 2026). where: 'Figma' | 'Frame.io'
 */
function pingText({ issues, where }) {
  const q = (s) => `"${String(s ?? '').trim()}"`;
  const shown = (issues || []).slice(0, 12);
  const lines = shown.map(i => `• ${i.where ? `${i.where}: ` : ''}${i.fix ? `${q(i.found)} → ${q(i.fix)}` : `please check ${q(i.found)}`}${i.note ? ` — ${i.note}` : ''}`);
  if (issues.length > shown.length) lines.push(`• …and ${issues.length - shown.length} more`);
  const rules = [...new Set((issues || []).map(i => i.rule).filter(Boolean))].slice(0, 3);
  return [
    `${PREFIX} ${issues.length === 1 ? 'a price to fix' : 'prices to fix'} on this ticket (checked against the price sheet):`,
    ...lines,
    ...(rules.length ? [`Price sheet: ${rules.join(' | ')}`] : []),
    `The note${issues.length === 1 ? ' is' : 's are'} on the ${where ? `${where} file` : 'file'}.`,
  ].join('\n');
}

/** Monday ids → names (for "@Name" in the text). */
async function namesOf(ids) {
  const want = [...new Set((ids || []).map(String).filter(id => /^\d{1,15}$/.test(id)))];
  if (!want.length) return [];
  const d = await mondayQuery('query ($ids: [ID!]) { users(ids: $ids) { id name } }', { ids: want }).catch(() => null);
  return (d?.users || []).map(u => ({ id: String(u.id), name: u.name })).filter(u => u.name);
}

/**
 * Post the ping (once per set of wrong prices on this ticket).
 * { item (monday.readItem), discipline, checkId, cfg, actor, where, issues: [{ found, fix, note, rule, where }] }
 */
async function pingPrices({ item, discipline, checkId = null, cfg, actor = null, where = null, issues = [] }) {
  if (!item?.id || !issues.length) return { posted: false, reason: 'nothing to say' };
  const key = pingKey(issues);
  const { rows } = await db.query(`SELECT 1 FROM captain_events WHERE item_id = $1 AND kind = 'post' AND data->>'price_key' = $2 LIMIT 1`, [String(item.id), key]);
  if (rows.length) return { posted: false, reason: 'already pinged about these prices' };
  const token = process.env.CAPTAIN_MONDAY_TOKEN;
  if (!token) throw new Error("The Captain's Monday token isn't set (CAPTAIN_MONDAY_TOKEN)");
  const extra = (cfg?.price_list?.ping || []).filter(p => /^\d{1,15}$/.test(String(p.id)));
  const people = await namesOf([...(item.person_ids || []), ...extra.map(p => p.id)]);
  for (const p of extra) if (!people.some(x => x.id === String(p.id)) && p.name) people.push({ id: String(p.id), name: p.name });
  const text = pingText({ issues, where });
  const { updateHtml } = require('../studio/write');
  const { html } = updateHtml(text, null, []);
  const vars = { item: String(item.id), body: html };
  let id = null;
  if (people.length) {
    vars.mentions = people.map(p => ({ id: p.id, type: 'User' }));   // Monday puts their tags at the end
    id = (await mondayQuery('mutation ($item: ID!, $body: String!, $mentions: [UpdateMention]) { create_update(item_id: $item, body: $body, mentions_list: $mentions) { id } }', vars, { retries: 0, token, apiVersion: MENTIONS_API_VERSION }))?.create_update?.id || null;
  } else {
    id = (await mondayQuery('mutation ($item: ID!, $body: String!) { create_update(item_id: $item, body: $body) { id } }', vars, { retries: 0, token }))?.create_update?.id || null;
  }
  await logEvent({ kind: 'post', discipline, board_id: item.board_id, item_id: item.id, check_id: checkId, message: `Monday: tagged ${people.map(p => p.name).join(', ') || 'no one'} about ${issues.length} wrong price${issues.length === 1 ? '' : 's'}`, data: { price_key: key, update_id: id, body: text }, actor });
  return { posted: true, update_id: id, tagged: people };
}

module.exports = { priceComment, pingKey, pingText, pingPrices };
