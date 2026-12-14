/**
 * Who is on the creative team (Tomer, 14 Dec 2026: "why are Omer and Aviad designers — it's a huge mistake").
 * A person used to count as a designer or editor just for being put on a ticket — Omer Barak (Admin) showed as a designer
 * with free days for the planner because of four Ulta tickets. The team is now the CP accounts with the Creative role, by
 * their connected Monday id, plus anyone the team setting (creative config `team`) gives a role. Everyone else put on a
 * ticket keeps their name on it but is 'other': no workload row, no capacity, never offered work.
 */
const db = require('../../db');

const TTL = 5 * 60 * 1000;
let cache = { at: 0, ids: null };

/** Monday ids of the CP accounts with the Creative role. An empty set when it can't be read (then roles are guessed as before).
 * user_monday.user_id is text and users.id is a uuid, hence u.id::text (without it the lookup failed on the live data). */
async function creativeIds() {
  if (cache.ids && Date.now() - cache.at < TTL) return cache.ids;
  try {
    const { rows } = await db.query(`SELECT DISTINCT um.monday_user_id::text AS id FROM users u JOIN user_monday um ON um.user_id = u.id::text
      WHERE u.role = 'Creative' AND u.active IS NOT FALSE AND u.deleted_at IS NULL AND um.monday_user_id IS NOT NULL`);
    cache = { at: Date.now(), ids: new Set(rows.map(r => String(r.id))) };
  } catch (e) {
    console.warn('[studio/team] creative team lookup failed, roles are guessed:', e.message);
    cache = { at: Date.now(), ids: new Set() };
  }
  return cache.ids;
}

/**
 * A person's role: the team setting first; else, when the creative team is known, 'other' for anyone not on it; else
 * (and for the team) the board they work on most. (pure)
 */
function roleFor(uid, counts = {}, setting = {}, team = new Set()) {
  if (setting?.role) return setting.role;
  if (team.size && !team.has(String(uid))) return 'other';
  return (counts.video || 0) > (counts.design || 0) ? 'video' : 'design';
}

const isCreative = (role) => role === 'design' || role === 'video';

module.exports = { creativeIds, roleFor, isCreative };
