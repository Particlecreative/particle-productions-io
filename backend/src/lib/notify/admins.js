/** A message to CP's admins about CP itself (a connection stopped, the AI limit): the bell for all of them and Slack to CP's owner; no Slack → an e-mail. */
const db = require('../../db');

async function tellAdmins({ text, link, subject, good = false }) {
  const { rows } = await db.query("SELECT id, email, super_admin FROM users WHERE role = 'Admin' AND deleted_at IS NULL AND COALESCE(active, true)");
  await require('./store').notify({ userIds: rows.map(r => r.id), type: 'connection', message: text, link, meta: { good } }).catch(e => console.warn('[admins] bell:', e.message));
  if (await require('./slackDm').dmOwner(text, link)) return;
  const to = rows.filter(r => r.super_admin && r.email).map(r => r.email);
  const mailer = require('../finance/mailer');
  if (to.length) await mailer.queue({ kind: 'connection', to, noShadow: true, subject,
    html: `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.6">${mailer.esc(text).replace(/\n/g, '<br>')}</div>` }).catch(e => console.warn('[admins] mail:', e.message));
}

module.exports = { tellAdmins };
