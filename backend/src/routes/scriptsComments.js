/**
 * /api/script-comments — the upgraded Scripts commenting (Tomer, 2 Dec 2026: "do all"): edit / delete your own
 * comment, assign a comment to a person (+ due date), accept / reject a suggested wording change, and the
 * "Needs my reply" inbox. Creating comments stays on /api/scripts/:id/comments and /api/scripts/share/:token/comments
 * (both now go through lib/scriptComments.createComment, so mentions, assignees, suggestions and frame pins work there).
 *
 * Share-link guests (no sign-in) can edit / delete their own comments with the browser key they posted with, and —
 * on an "edit" link only — accept / reject suggestions. Everything else needs a CP sign-in.
 */
const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const db = require('../db');
const crypto = require('crypto');
const { verifyJWT } = require('../middleware/auth');
const C = require('../lib/scriptComments');

const fail = (res, err, where) => {
  const status = err.status && err.status < 500 ? err.status : 500;
  if (status === 500) console.error(`[script-comments] ${where}:`, err);
  res.status(status).json({ error: status === 500 ? 'Server error' : err.message, ...(err.extra || {}) });
};
const httpErr = (status, message, extra) => Object.assign(new Error(message), { status, extra });

/** Load a comment with its script (scenes only when needed). */
async function loadComment(cId, { scenes = false } = {}) {
  if (!C.isUuid(cId)) throw httpErr(404, 'Comment not found');
  await C.ensure();
  const { rows } = await db.query(
    `SELECT sc.*, s.title AS _s_title, s.production_id AS _s_production_id, s.created_by AS _s_created_by,
            s.brand_id AS _s_brand_id, s.share_token AS _s_share_token, s.share_mode AS _s_share_mode
            ${scenes ? ', s.scenes AS _s_scenes' : ''}
       FROM script_comments sc JOIN scripts s ON s.id = sc.script_id WHERE sc.id = $1`,
    [cId],
  );
  if (!rows[0]) throw httpErr(404, 'Comment not found');
  const comment = {};
  const script = { id: rows[0].script_id };
  for (const [k, v] of Object.entries(rows[0])) {
    if (k.startsWith('_s_')) script[k.slice(3)] = v; else comment[k] = v;
  }
  return { comment, script };
}

/** Same brand rule as the Scripts list: super admin, or the script's brand is one of the person's brands. */
function mayOpen(user, script) {
  if (!user) return false;
  if (user.super_admin || !script.brand_id) return true;
  return script.brand_id === user.brand_id || (user.brand_ids || []).includes(script.brand_id);
}
const isAdmin = (user) => !!user?.super_admin || user?.role === 'Admin';
const me = (user) => ({ id: user?.id, name: user?.name || user?.email || null });
const parentOf = async (comment) => {
  if (!comment.parent_comment_id) return null;
  const { rows } = await db.query('SELECT * FROM script_comments WHERE id = $1', [comment.parent_comment_id]);
  return rows[0] || null;
};

// ── Shared actions (signed-in or share link) ──────────────────────────────────────

/** Edit text (re-reads @mentions; only new tags notify). */
async function editText({ comment, script, text, mentions, actor, people }) {
  const t = String(text ?? '').trim().slice(0, 5000);
  if (!t && !comment.suggestion) throw httpErr(400, 'text is required');
  const prev = Array.isArray(comment.mentions) ? comment.mentions.map(String) : [];
  const nextMentions = people ? C.mergeMentions(mentions, t, people) : prev;
  const { rows } = await db.query(
    'UPDATE script_comments SET text = $1, mentions = $2, edited_at = NOW() WHERE id = $3 RETURNING *',
    [t, JSON.stringify(nextMentions), comment.id],
  );
  if (people) {
    await C.notifyEvent({ comment: rows[0], parent: await parentOf(rows[0]), script, actor, prevMentions: prev, prevAssignee: rows[0].assignee_id, created: false, stamp: rows[0].edited_at });
  }
  return rows[0];
}

/** Delete: a thread with replies keeps its place ("deleted"), anything else is removed. */
async function removeComment(comment) {
  const { rows } = await db.query('SELECT COUNT(*)::int AS n FROM script_comments WHERE parent_comment_id = $1', [comment.id]);
  if (rows[0].n > 0) {
    const { rows: up } = await db.query(
      `UPDATE script_comments SET deleted_at = NOW(), text = '', suggestion = NULL, suggestion_status = NULL, anchor = NULL,
         mentions = '[]'::jsonb WHERE id = $1 RETURNING *`, [comment.id]);
    return { deleted: true, soft: true, comment: up[0] };
  }
  await db.query('DELETE FROM script_comments WHERE id = $1', [comment.id]);
  return { deleted: true, soft: false, id: comment.id };
}

/** Accept a suggestion: apply it to the scenes (snapshot first), resolve the thread, record who. apply=false → "applied by hand". */
async function decide({ commentId, scriptId, accept, apply = true, actor }) {
  const Saves = require('../lib/scriptSaves');
  await Saves.ensure();
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const { rows: sr } = await client.query('SELECT id, title, scenes, production_id, created_by, save_log FROM scripts WHERE id = $1 FOR UPDATE', [scriptId]);
    const { rows: cr } = await client.query('SELECT * FROM script_comments WHERE id = $1 AND script_id = $2 FOR UPDATE', [commentId, scriptId]);
    const c = cr[0];
    if (!sr[0] || !c) throw httpErr(404, 'Comment not found');
    if (!c.suggestion) throw httpErr(400, 'This comment has no suggested edit');
    if (c.suggestion_status && c.suggestion_status !== 'pending') throw httpErr(409, `Already ${c.suggestion_status}`, { code: 'already_decided', comment: c });
    let scenes = null;
    let scenes_rev;
    let applied = false;
    if (accept && apply) {
      const r = C.applySuggestion(sr[0].scenes || [], c.suggestion);
      if (!r.ok) {
        throw httpErr(409, r.reason === 'scene_missing' ? 'That scene is no longer in the script' : 'The text changed since this was suggested',
          { code: r.reason, current: r.current ?? null });
      }
      const { rows: v } = await client.query('SELECT COALESCE(MAX(version_number), 0) + 1 AS next FROM script_versions WHERE script_id = $1', [scriptId]);
      await client.query(
        'INSERT INTO script_versions (id, script_id, version_number, scenes, title, changed_by_name, change_summary) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [crypto.randomUUID(), scriptId, v[0].next, JSON.stringify(sr[0].scenes || []), sr[0].title, actor.name || 'Unknown',
          `Before accepting a suggested edit from ${c.author_name || 'someone'}`],
      );
      const log = Saves.next(sr[0].save_log, { name: actor.name });
      await client.query('UPDATE scripts SET scenes = $1, save_log = $3::jsonb, updated_at = NOW() WHERE id = $2', [JSON.stringify(r.scenes), scriptId, JSON.stringify(log)]);
      scenes_rev = Saves.revOf(log);
      scenes = r.scenes;
      applied = true;
    }
    const { rows: up } = await client.query(
      `UPDATE script_comments SET suggestion_status = $1, suggestion_decided_by = $2, suggestion_decided_by_id = $3,
         suggestion_decided_at = NOW(), status = 'resolved', resolved_at = NOW(), resolved_by_name = $2
       WHERE id = $4 RETURNING *`,
      [accept ? 'accepted' : 'rejected', actor.name || 'Unknown', C.isUuid(actor.id) ? actor.id : null, commentId],
    );
    await client.query('COMMIT');
    const comment = up[0];
    if (comment.author_user_id) {
      await C.notifyEvent({
        comment, script: sr[0], actor, created: false, stamp: comment.suggestion_decided_at,
        reasonOverride: String(comment.author_user_id) === String(actor.id) ? [] : [{ userId: String(comment.author_user_id), reason: 'decided' }],
        extra: { accepted: !!accept },
      });
    }
    return { comment, scenes, scenes_rev, applied };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

// ── PUBLIC: share-link guests ─────────────────────────────────────────────────────
const shareLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 200, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests' } });

// Any share link — the new per-person links (script_share_links) and the old one on the scripts row — through the same
// check the share page uses (2 Dec 2026: this only knew the old link, so guests on new links couldn't edit / delete).
async function shareScript(token, req = null) {
  const Share = require('../lib/scriptShare');
  const r = await Share.resolveShare(String(token || ''), { key: req ? Share.keyFrom(req) : null });
  if (!r.ok) throw httpErr(r.status, r.error || 'Not found');
  if (!Share.can(r.role, 'comment')) throw httpErr(403, 'Comments not enabled on this link');
  const { rows } = await db.query('SELECT id, title, production_id, created_by FROM scripts WHERE id = $1', [r.script_id]);
  if (!rows[0]) throw httpErr(404, 'Not found');
  return { ...rows[0], share_role: r.role };
}
async function shareOwn(req) {
  const script = await shareScript(req.params.token, req);
  const { comment } = await loadComment(req.params.cId);
  if (String(comment.script_id) !== String(script.id)) throw httpErr(404, 'Comment not found');
  const h = C.keyHash(req.body?.client_key);
  if (!h || !comment.author_key_hash || h !== comment.author_key_hash) throw httpErr(403, 'You can only change your own comments');
  return { script, comment };
}

// PATCH /api/script-comments/share/:token/:cId — a guest edits their own comment ({ client_key, text })
router.patch('/share/:token/:cId', shareLimiter, async (req, res) => {
  try {
    const { script, comment } = await shareOwn(req);
    if (comment.deleted_at) throw httpErr(400, 'This comment was deleted');
    // a guest's edit can tag the studio people already on the script (the same list as a new comment)
    res.json(await editText({ comment, script, text: req.body.text, mentions: req.body.mentions, actor: { id: null, name: comment.author_name }, people: await C.sharePeople(script).catch(() => null) }));
  } catch (err) { fail(res, err, 'PATCH share'); }
});

// DELETE /api/script-comments/share/:token/:cId — a guest deletes their own comment ({ client_key } in the body)
router.delete('/share/:token/:cId', shareLimiter, async (req, res) => {
  try {
    const { comment } = await shareOwn(req);
    res.json(await removeComment(comment));
  } catch (err) { fail(res, err, 'DELETE share'); }
});

// POST /api/script-comments/share/:token/:cId/accept|reject — only on an "edit" link ({ name, apply })
router.post('/share/:token/:cId/:decision(accept|reject)', shareLimiter, async (req, res) => {
  try {
    const script = await shareScript(req.params.token, req);
    if (script.share_role !== 'edit') throw httpErr(403, 'Only an edit link can accept or reject suggestions');
    const name = String(req.body?.name || '').trim().slice(0, 80) || 'Guest';
    res.json(await decide({ commentId: req.params.cId, scriptId: script.id, accept: req.params.decision === 'accept', apply: req.body?.apply !== false, actor: { id: null, name } }));
  } catch (err) { fail(res, err, 'decide share'); }
});

// ── Signed in ─────────────────────────────────────────────────────────────────────
router.use(verifyJWT);

// GET /api/script-comments/people — CP people for @mentions and Assign
router.get('/people', async (_req, res) => {
  try { res.json(await C.people()); } catch (err) { fail(res, err, 'people'); }
});

// GET /api/script-comments/inbox?brand_id= — threads across the brand's scripts, triaged for the signed-in person:
// { me, counts: { needs_reply, assigned, open, resolved }, threads: [{ …comment, replies, triage, script_title, … }] }
router.get('/inbox', async (req, res) => {
  try {
    await C.ensure();
    const requested = req.query.brand_id;
    const allowed = req.user?.super_admin || (req.user?.brand_ids || []).includes(requested);
    const brandId = requested && allowed ? requested : req.user?.brand_id;
    const vals = [];
    const brandClause = brandId ? `AND s.brand_id = $${vals.push(brandId)}` : '';
    const { rows: top } = await db.query(
      `(SELECT sc.*, s.title AS script_title, s.production_id, p.project_name
          FROM script_comments sc JOIN scripts s ON s.id = sc.script_id LEFT JOIN productions p ON p.id = s.production_id
         WHERE sc.parent_comment_id IS NULL AND sc.status = 'open' ${brandClause}
         ORDER BY sc.created_at DESC LIMIT 500)
       UNION ALL
       (SELECT sc.*, s.title AS script_title, s.production_id, p.project_name
          FROM script_comments sc JOIN scripts s ON s.id = sc.script_id LEFT JOIN productions p ON p.id = s.production_id
         WHERE sc.parent_comment_id IS NULL AND sc.status <> 'open' AND COALESCE(sc.resolved_at, sc.created_at) > NOW() - INTERVAL '30 days' ${brandClause}
         ORDER BY COALESCE(sc.resolved_at, sc.created_at) DESC LIMIT 100)`,
      vals,
    );
    const ids = top.map(t => t.id);
    const { rows: replies } = ids.length
      ? await db.query('SELECT * FROM script_comments WHERE parent_comment_id = ANY($1::uuid[]) ORDER BY created_at ASC', [ids])
      : { rows: [] };
    const who = me(req.user);
    const threads = C.threadify([...top, ...replies])
      .filter(t => !(t.deleted_at && !t.replies.length))
      .map(t => ({ ...t, author_key_hash: undefined, triage: C.triage(t, t.replies, who) }))
      .sort((a, b) => new Date(b.triage.last_at || b.created_at) - new Date(a.triage.last_at || a.created_at));
    res.json({ me: who, counts: C.tabCounts(threads), threads });
  } catch (err) { fail(res, err, 'inbox'); }
});

// PATCH /api/script-comments/:cId — { text?, mentions? } (own comment) · { assignee_id?, due_date? } · { status? }
router.patch('/:cId', async (req, res) => {
  try {
    const { comment, script } = await loadComment(req.params.cId);
    if (!mayOpen(req.user, script)) throw httpErr(404, 'Comment not found');
    const actor = me(req.user);
    const b = req.body || {};
    let row = comment;
    if (b.text !== undefined) {
      if (!C.isBy(comment, actor)) throw httpErr(403, 'You can only edit your own comments');
      if (comment.deleted_at) throw httpErr(400, 'This comment was deleted');
      row = await editText({ comment, script, text: b.text, mentions: b.mentions, actor, people: await C.people().catch(() => []) });
    }
    if (b.assignee_id !== undefined || b.due_date !== undefined) {
      if (row.parent_comment_id) throw httpErr(400, 'Assign the thread, not a reply');
      let assignee = null;
      if (b.assignee_id) {
        assignee = (await C.people()).find(p => String(p.id) === String(b.assignee_id));
        if (!assignee) throw httpErr(400, 'Unknown person');
      }
      const keepPerson = b.assignee_id === undefined;
      const prevAssignee = row.assignee_id;
      const nextId = keepPerson ? row.assignee_id : (assignee?.id || null);
      const nextName = keepPerson ? row.assignee_name : (assignee?.name || null);
      const nextDue = nextId ? (b.due_date === undefined ? row.due_date : C.cleanDate(b.due_date)) : null;
      const changedPerson = String(nextId || '') !== String(prevAssignee || '');
      const { rows } = await db.query(
        `UPDATE script_comments SET
           assignee_id = $1, assignee_name = $2,
           assigned_by_name = CASE WHEN $5::boolean THEN $3 ELSE assigned_by_name END,
           assigned_at = CASE WHEN $5::boolean THEN NOW() ELSE assigned_at END,
           due_date = $4
         WHERE id = $6 RETURNING *`,
        [nextId, nextName, nextId ? actor.name : null, nextDue, changedPerson, row.id],
      );
      row = rows[0];
      if (changedPerson && row.assignee_id) {
        await C.notifyEvent({ comment: row, script, actor, prevMentions: row.mentions || [], prevAssignee, created: false, stamp: row.assigned_at });
      }
    }
    if (b.status !== undefined) {
      const status = ['open', 'resolved', 'ignored'].includes(b.status) ? b.status : 'open';
      const { rows } = await db.query(
        `UPDATE script_comments SET status = $1, resolved_at = CASE WHEN $1 != 'open' THEN NOW() ELSE NULL END,
           resolved_by_name = CASE WHEN $1 != 'open' THEN $2 ELSE NULL END WHERE id = $3 RETURNING *`,
        [status, actor.name || 'Unknown', row.id],
      );
      row = rows[0];
    }
    res.json(row);
  } catch (err) { fail(res, err, 'PATCH'); }
});

// DELETE /api/script-comments/:cId — your own comment (admins: any)
router.delete('/:cId', async (req, res) => {
  try {
    const { comment, script } = await loadComment(req.params.cId);
    if (!mayOpen(req.user, script)) throw httpErr(404, 'Comment not found');
    if (!C.isBy(comment, me(req.user)) && !isAdmin(req.user)) throw httpErr(403, 'You can only delete your own comments');
    res.json(await removeComment(comment));
  } catch (err) { fail(res, err, 'DELETE'); }
});

// POST /api/script-comments/:cId/accept { apply = true } · /reject → { comment, scenes (when applied), applied }
router.post('/:cId/:decision(accept|reject)', async (req, res) => {
  try {
    const { script } = await loadComment(req.params.cId);
    if (!mayOpen(req.user, script)) throw httpErr(404, 'Comment not found');
    res.json(await decide({ commentId: req.params.cId, scriptId: script.id, accept: req.params.decision === 'accept', apply: req.body?.apply !== false, actor: me(req.user) }));
  } catch (err) { fail(res, err, 'decide'); }
});

module.exports = router;
module.exports.mayOpen = mayOpen;
