/**
 * When the team corrects the Captain, he listens (Tomer's team, 1 Dec 2026: "he sometimes gives wrong notes and doesn't
 * take it in when corrected — I told him, moved it back to For Approval, and he still sent it back to Fixes").
 *
 * Before every check, the replies people left on his earlier comments for that ticket (Frame.io and Figma) are read.
 * A reply that isn't just "fixed / done / תוקן" is a correction: that note is marked "not a typo" (exactly like the
 * 👎 in HQ), so it never counts as a must-fix again, is never posted again on a later round, and the Brain learns from
 * it. The same finding coming back on a later round (same words) is dropped the same way.
 */
const db = require('../../db');
const { logEvent } = require('./log');

const PREFIX_RE = /captain caption/i;
// "Fixed" in the team's words — English and Hebrew (a short reply that only says it's done)
const FIXED = /^\s*(fixed|done|ok(ay)?|sure|thanks?|thx|ty|updated|changed|corrected|on it|will do|got it|noted|👍|✅|🙏|תוקן|תוקנה|תוקנו|תיקנתי|סודר|סידרתי|בוצע|עודכן|עדכנתי|שיניתי|הוחלף|החלפתי|טופל|טיפלתי|בטיפול|מעולה|תודה|אוקיי|אוקי|סבבה|קיבלתי)(?=$|[\s.!,:;🙏👍✅])/i;

/** A person's reply to one of his comments → 'fixed' | 'correction' | null (empty). (pure) */
function readReply(text) {
  const t = String(text || '').replace(/@\S+/g, '').trim();
  if (!t) return null;
  if (FIXED.test(t) && t.length <= 60) return 'fixed';
  return 'correction';
}

const wordsOnly = (s) => String(s || '').normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();
/** Earlier notes the team corrected → is this new finding one of them? (pure) */
function matcher(rows = []) {
  const byFound = new Set(); const byFix = new Set();
  for (const r of rows) {
    if (wordsOnly(r.found)) byFound.add(`${r.type}|${wordsOnly(r.found)}`);
    if (wordsOnly(r.fix)) byFix.add(`${r.type}|${wordsOnly(r.fix)}`);
  }
  return (i) => !!i && ((wordsOnly(i.found) && byFound.has(`${i.type}|${wordsOnly(i.found)}`)) || (wordsOnly(i.fix) && byFix.has(`${i.type}|${wordsOnly(i.fix)}`)));
}

/** Replies on his comments, from the files those comments are on. → Map(commentId → [{ text, by, at }]) */
async function repliesOn(discipline, files) {
  const out = new Map();
  const add = (parent, r) => { if (!out.has(parent)) out.set(parent, []); out.get(parent).push(r); };
  if (discipline === 'video') {
    const frameio = require('./frameio');
    for (const fileId of files.slice(0, 8)) {
      const list = await frameio.listComments(fileId).catch(() => []);
      for (const c of list) {
        for (const rep of c.replies || []) {
          if (PREFIX_RE.test(rep.owner?.name || '') || PREFIX_RE.test(rep.text || '')) continue;
          add(String(c.id), { text: rep.text || '', by: rep.owner?.name || null, at: rep.created_at || null });
        }
      }
    }
  } else {
    const figma = require('./figma');
    for (const key of files.slice(0, 4)) {
      const list = await figma.comments(key).catch(() => []);
      for (const c of list) {
        if (!c.parent_id || PREFIX_RE.test(c.message || '') || PREFIX_RE.test(c.user?.handle || '')) continue;
        add(String(c.parent_id), { text: c.message || '', by: c.user?.handle || null, at: c.created_at || null });
      }
    }
  }
  return out;
}

/**
 * Reads the replies on his earlier comments for this ticket and marks the corrected notes. Never throws (a check must
 * not fail because Frame.io or Figma didn't answer). → { corrected: n }
 */
async function sync({ discipline, itemId, actor = null }) {
  if (!itemId) return { corrected: 0 };
  try {
    const { rows } = await db.query(
      `SELECT i.check_id, i.idx, i.comment_id, i.found, i.fix, c.asset->>'file_id' AS file_id, c.asset->>'file_key' AS file_key, c.board_id, c.item_name
         FROM captain_issues i JOIN captain_checks c ON c.id = i.check_id
        WHERE c.discipline = $1 AND c.item_id = $2 AND i.comment_id IS NOT NULL AND i.feedback IS NULL AND c.created_at > NOW() - interval '60 days'`,
      [discipline, String(itemId)]);
    if (!rows.length) return { corrected: 0 };
    const files = [...new Set(rows.map(r => (discipline === 'video' ? r.file_id : r.file_key)).filter(Boolean))];
    const replies = await repliesOn(discipline, files);
    let corrected = 0;
    for (const r of rows) {
      const said = (replies.get(String(r.comment_id)) || []).filter(x => readReply(x.text) === 'correction');
      if (!said.length) continue;
      const last = said[said.length - 1];
      await db.query(`UPDATE captain_issues SET feedback = 'not_a_typo', data = COALESCE(data, '{}'::jsonb) || $3::jsonb WHERE check_id = $1 AND idx = $2 AND feedback IS NULL`,
        [r.check_id, r.idx, JSON.stringify({ correction: { text: String(last.text).slice(0, 500), by: last.by, at: last.at } })]);
      corrected++;
      await logEvent({ kind: 'feedback', discipline, board_id: r.board_id, item_id: String(itemId), check_id: r.check_id,
        message: `${last.by || 'Someone'} corrected the Captain on “${r.item_name || 'a ticket'}” (${r.found || r.fix || 'a note'}): “${String(last.text).slice(0, 140)}” — he won’t say it again`, actor: actor || 'Captain' });
    }
    return { corrected };
  } catch (e) {
    console.warn('[captain] reading replies failed:', e.message);
    return { corrected: 0, error: e.message };
  }
}

/** Sync, then: is this new finding one the team already corrected on this ticket (in a reply or with 👎 in HQ)? */
async function correctedFor({ discipline, itemId, excludeId = null, actor = null }) {
  if (!itemId) return () => false;
  await sync({ discipline, itemId, actor });
  const { rows } = await db.query(
    `SELECT i.type, i.found, i.fix FROM captain_issues i JOIN captain_checks c ON c.id = i.check_id
      WHERE c.discipline = $1 AND c.item_id = $2 AND ($3::uuid IS NULL OR c.id <> $3) AND i.feedback = 'not_a_typo'`,
    [discipline, String(itemId), excludeId]).catch(() => ({ rows: [] }));
  return matcher(rows);
}

module.exports = { readReply, matcher, sync, correctedFor, FIXED };
