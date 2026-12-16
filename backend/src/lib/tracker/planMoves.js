/**
 * Date moves log (Tomer, 16 Dec 2026: "make the timeline editable for when Ayal changes priorities — I want to be more
 * accurate about this in 2027"). Every change to a production's planned start / end, delivery, on-air date or our
 * deadline is recorded with who, when, from → to and how many days — from the Timeline's Plan mode (with the reason
 * given there) and from any other screen — so the year shows how often and how far delivery dates really moved.
 */
const db = () => require('../../db');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Production columns that count as a move, and how the log names them. */
const PROD_FIELDS = { planned_start: 'start', planned_end: 'end', delivery_date: 'delivery', air_date: 'air' };
const LABEL = { start: 'Start', end: 'End', delivery: 'Delivery', air: 'On air', deadline: 'Our deadline' };

const ymd = (v) => {
  if (v == null || v === '') return null;
  if (v instanceof Date) {   // pg gives DATE columns as local midnight — read them back the same way (as finance/budget ymdOf)
    if (Number.isNaN(v.getTime())) return null;
    const p = (n) => String(n).padStart(2, '0');
    return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`;
  }
  const s = String(v).slice(0, 10);
  return DATE_RE.test(s) ? s : null;
};
const daysBetween = (a, b) => (a && b ? Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000) : null);

/** The Plan mode's `_plan` answer: { batch, note } — anything else is ignored. */
function planOf(body) {
  const p = body?._plan;
  if (!p || typeof p !== 'object') return null;
  const batch = String(p.batch || '').replace(/[^\w-]/g, '').slice(0, 40) || null;
  const note = String(p.note || '').trim().slice(0, 1000) || null;
  return batch || note ? { batch, note } : null;
}

/**
 * The moves between a production row before and the values written. `updates` = [[column, value], …] or an object.
 * Only date columns that really changed count (same day = no move).
 */
function movesOf(old, updates) {
  const list = Array.isArray(updates) ? updates : Object.entries(updates || {});
  const out = [];
  for (const [col, val] of list) {
    const field = PROD_FIELDS[col];
    if (!field) continue;
    const from = ymd(old?.[col]);
    const to = ymd(val);
    if (from === to) continue;
    out.push({ field, from, to, days: daysBetween(from, to) });
  }
  return out;
}

let ready = null;
function ensure() {
  if (!ready) {
    ready = db().query(`CREATE TABLE IF NOT EXISTS plan_moves (
        id              BIGSERIAL PRIMARY KEY,
        brand_id        TEXT,
        production_id   TEXT NOT NULL,
        production_name TEXT,
        field           TEXT NOT NULL,
        old_date        DATE,
        new_date        DATE,
        days            INTEGER,
        source          TEXT NOT NULL DEFAULT 'edit',
        batch           TEXT,
        note            TEXT,
        user_id         TEXT,
        user_name       TEXT,
        created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS plan_moves_brand_idx ON plan_moves (brand_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS plan_moves_prod_idx ON plan_moves (production_id, created_at DESC);`)
      .catch((e) => { ready = null; throw e; });
  }
  return ready;
}

/**
 * Write moves for one production. Never throws — the date itself is already saved, the log is extra.
 * source: 'plan' (Timeline Plan mode) · 'edit' (any other screen) · 'shift' (Finance → Shift dates).
 */
async function record({ prod, moves, req, plan = null, source = null }) {
  if (!moves?.length || !prod?.id) return 0;
  try {
    await ensure();
    const src = source || (plan ? 'plan' : 'edit');
    const vals = [];
    const rows = moves.map((m, i) => {
      const b = i * 12;
      vals.push(prod.brand_id || null, prod.id, prod.project_name || prod.name || null, m.field, m.from, m.to, m.days,
        src, plan?.batch || null, plan?.note || null, req?.user?.id != null ? String(req.user.id) : null, req?.user?.name || req?.user?.email || null);
      return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}::date, $${b + 6}::date, $${b + 7}, $${b + 8}, $${b + 9}, $${b + 10}, $${b + 11}, $${b + 12})`;
    });
    await db().query(
      `INSERT INTO plan_moves (brand_id, production_id, production_name, field, old_date, new_date, days, source, batch, note, user_id, user_name)
       VALUES ${rows.join(', ')}`, vals);
    return moves.length;
  } catch (e) {
    console.warn('[plan moves] not logged:', e.message);
    return 0;
  }
}

/** The brand's moves, newest first. */
async function list({ brandId, since = null, limit = 500 }) {
  await ensure();
  const { rows } = await db().query(
    `SELECT id, production_id, production_name, field, old_date::text AS "from", new_date::text AS "to", days, source, batch, note,
            user_name, created_at
       FROM plan_moves
      WHERE brand_id = $1 AND ($2::date IS NULL OR created_at >= $2::date)
      ORDER BY created_at DESC, id DESC
      LIMIT $3`,
    [brandId, since && DATE_RE.test(since) ? since : null, Math.min(Math.max(Number(limit) || 500, 1), 2000)]);
  return rows;
}

module.exports = { PROD_FIELDS, LABEL, ymd, daysBetween, planOf, movesOf, ensure, record, list };
