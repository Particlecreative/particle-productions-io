/** Who may change a super admin, and who may make one (30 Dec 2026): only a super admin, and there is always at least one. */
const has = (o, k) => Object.prototype.hasOwnProperty.call(o || {}, k);

/** → a sentence to refuse with, or null when it's fine. actor / target are fresh rows from the users table. */
function refuse({ actor, target, patch = {}, removing = false, otherSupers = 1 }) {
  const boss = !!actor?.super_admin && actor.active !== false && !actor.deleted_at;
  if (!target) return patch.super_admin && !boss ? 'Only a super admin can make someone a super admin' : null;   // a new user
  if (target.super_admin && !boss && String(actor?.id) !== String(target.id)) return 'Only a super admin can change a super admin’s account';
  if (has(patch, 'super_admin') && !!patch.super_admin !== !!target.super_admin && !boss) return 'Only a super admin can give or take away super admin rights';
  const loses = removing || (has(patch, 'super_admin') && !patch.super_admin) || (has(patch, 'active') && !patch.active) || (has(patch, 'role') && patch.role !== 'Admin');
  if (target.super_admin && loses && otherSupers < 1) return 'This is the only super admin. Make someone else a super admin first';
  return null;
}

async function check({ db, actorId, targetId = null, patch = {}, removing = false }) {
  const { rows } = await db.query('SELECT id::text AS id, role, active, super_admin, deleted_at FROM users WHERE id::text = ANY($1::text[])', [[String(actorId), String(targetId || actorId)]]);
  const actor = rows.find((r) => r.id === String(actorId)) || null;
  const target = targetId ? rows.find((r) => r.id === String(targetId)) || null : null;
  if (targetId && !target) return null;                         // the route answers "not found" itself
  let otherSupers = 1;
  if (target?.super_admin) otherSupers = (await db.query('SELECT COUNT(*)::int AS n FROM users WHERE super_admin AND active AND deleted_at IS NULL AND id::text <> $1', [target.id])).rows[0].n;
  return refuse({ actor, target, patch, removing, otherSupers });
}

module.exports = { refuse, check };
