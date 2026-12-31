/**
 * /api/ticket-share/:token — the ticket creator behind the studio's request link (no CP login needed).
 * Since 31 Dec 2026 (Tomer) it's for people who connect their Monday: Monday's own sign-in says who they are, and that
 * person is the ticket's "Requested by". Someone signed in to CP in this browser, with their Monday connected there,
 * counts too. The one exception is an outside partner: a name and a work e-mail, and the ticket says NOT VERIFIED in the
 * first line of its brief, is requested by nobody, and is never matched to a person on Monday. Picking a colleague from a
 * list is gone, and so is the list (it showed everyone's name to whoever had the link).
 * Assigning an editor / designer stays with the studio. Writing a draft uses Claude, so drafts, uploads and tickets are
 * capped — per PERSON on the link (the whole office shares one internet address, and until 28 Dec 2026 every visitor even
 * reached the api as the same proxy address), with a ceiling for the whole link, and a lower one for all outside partners
 * together: a typed name and e-mail cost nothing to change. Only tickets that were really made count.
 */
const router = require('express').Router();
const multer = require('multer');
const links = require('../lib/studio/ticketLinks');
const tickets = require('../lib/studio/tickets');
const sources = require('../lib/studio/sources');
const { getCreativeConfig } = require('../lib/creative/config');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024, files: 1 } });
const HIDDEN = new Set(['assignee', 'requested_by']);   // the studio assigns; the requester is who's filling it in

function errorJson(res, err) {
  const status = err?.status && err.status >= 400 && err.status < 600 ? err.status : 500;
  if (status >= 500) console.error('[ticket-share]', err?.message);
  res.status(status).json({ error: err?.message || 'Something went wrong', ...(err?.code && status < 500 ? { code: err.code } : {}) });
}
const bad = (msg, status = 400, code = undefined) => Object.assign(new Error(msg), { status, ...(code ? { code } : {}) });

// caps (in memory; reset on restart)
const HOUR = 3600000; const DAY = 24 * HOUR;
const CAPS = {
  draft: { person: 60, link: 600, partner: 20, partners: 80, window: HOUR },
  plan: { person: 40, link: 400, partner: 15, partners: 60, window: HOUR },
  files: { visitor: 100, link: 600, window: HOUR },
  ticket: { person: 60, link: 300, partner: 10, partners: 40, window: DAY },
};
const buckets = new Map();
function recent(key, windowMs) {
  const now = Date.now();
  const b = (buckets.get(key) || []).filter(t => now - t < windowMs);
  buckets.set(key, b);
  if (buckets.size > 5000) for (const [k, v] of buckets) if (!v.some(t => now - t < DAY)) buckets.delete(k);
  return b;
}
const atCap = (key, max, windowMs) => recent(key, windowMs).length >= max;
const record = (...keys) => { const now = Date.now(); keys.forEach(k => recent(k, DAY).push(now)); };
/** Room for one more under every key? Then it's counted (drafts, plans, uploads — the call itself is the cost). */
function take(pairs, windowMs) {
  if (pairs.some(([k, max]) => atCap(k, max, windowMs))) return false;
  record(...pairs.map(([k]) => k));
  return true;
}
const linkKey = (req) => req.params.token;
/** The limits that count for this person: [[key, max], …], their own first. */
const limitsFor = (kind, c, req, r) => (r.outside
  ? [[`${kind}:${linkKey(req)}:e${r.email}`, c.partner], [`${kind}:${linkKey(req)}:partners`, c.partners]]
  : [[`${kind}:${linkKey(req)}:m${r.id}`, c.person], [`${kind}:${linkKey(req)}`, c.link]]);
const visitor = (req) => `${req.params.token}:${req.ip}`;

/** Everyone on the studio's Monday account (people, not guests) — for the name and photo of who connected. Cached 6 h. */
async function mondayUsers() {
  const monday = require('../lib/monday');
  return monday.cached('ticket-share:users', 6 * 3600000, async () => {
    const d = await monday.mondayQuery('query { users(kind: non_guests, limit: 1000) { id name enabled photo_thumb_small } }');
    return (d?.users || []).filter(u => u.enabled !== false && u.name).map(u => ({ id: String(u.id), name: u.name, photo: u.photo_thumb_small || null }))
      .sort((a, b) => a.name.localeCompare(b.name));
  });
}

/** Connected with Monday from this page (28 Dec 2026): the browser's signed "Monday person X" → { id, name } or null */
const MU = () => require('../lib/mondayUser');
const linkPerson = (req) => MU().readLinkId(req.headers['x-monday-link']);

/** The CP account signed in in this browser, with the Monday connected there → { cp, id, name } or null. */
async function cpPerson(req) {
  const header = String(req.headers.authorization || '');
  if (!header.startsWith('Bearer ') || !process.env.JWT_SECRET) return null;
  let who;
  try { who = require('jsonwebtoken').verify(header.slice(7), process.env.JWT_SECRET); } catch { return null; }
  if (!who?.id) return null;
  const live = require('../lib/liveUser');
  if (live.off(await Promise.resolve().then(() => live.get(who.id)).catch(() => null))) return null;   // switched off since
  const mine = await MU().tokenFor(who.id).catch(() => null);
  return mine?.token && mine.monday_user_id ? { cp: String(who.id), id: String(mine.monday_user_id), name: mine.name || who.name || '' } : null;
}

/** Whoever Monday (or CP, with their Monday) says is asking → { id, name, photo, cp? } or null. */
async function verifiedPerson(req) {
  const p = linkPerson(req) || await cpPerson(req);
  if (!p) return null;
  const u = (await mondayUsers().catch(() => [])).find(x => x.id === p.id);
  return { id: p.id, name: u?.name || p.name || 'Monday user', photo: u?.photo || null, ...(p.cp ? { cp: p.cp } : {}) };
}

const COMPANY = () => String(process.env.COMPANY_DOMAIN || 'particleformen.com').toLowerCase();
/**
 * Who's asking: a verified person, whatever the page says — else an outside partner { name, email }, who has to say so
 * (outside: true). A name or a Monday id picked on the page is never enough.
 */
async function requesterOf(body, req) {
  const p = await verifiedPerson(req);
  if (p) return { ...p, email: null, verified: true };
  const r = body?.requester || {};
  if (r.outside !== true) throw bad('Connect your Monday first, so the studio knows it’s you. If you still see a list of names here, reload this page.', 403, 'connect_monday');
  const name = String(r.name || '').replace(/\s+/g, ' ').trim();
  const email = String(r.email || '').trim().toLowerCase();
  if (name.length < 2 || name.length > 80) throw bad('Add your full name');
  if (!/^[^@\s]{1,64}@[^@\s]{1,120}\.[a-z]{2,}$/i.test(email)) throw bad('Add your work e-mail, so the studio can check with you');
  if (email.endsWith(`@${COMPANY()}`) && await MU().oauthReady().catch(() => false)) throw bad('That’s a Particle e-mail — connect your Monday instead', 403, 'connect_monday');
  return { id: null, name, email, outside: true };
}

router.use('/:token', async (req, res, next) => {
  try {
    const link = await links.resolve(req.params.token);
    if (!link) return res.status(404).json({ error: 'This request link isn’t active any more — ask the studio for the current one' });
    req.link = link; req.brandId = link.brand_id;
    next();
  } catch (err) { errorJson(res, err); }
});

async function shareForm(req) {
  const config = await getCreativeConfig(req.brandId);
  const people = await require('./studio').ticketPeople(req.brandId, null);
  const full = await tickets.ticketForm(config, people);
  const form = { boards: Object.fromEntries(Object.entries(full.boards).map(([k, b]) => [k, { ...b, fields: b.fields.filter(f => !HIDDEN.has(f.key)) }])) };
  return { config, people, full, form };
}

router.get('/:token', async (req, res) => {
  try {
    const { form } = await shareForm(req);
    res.json({ ...form, empty: tickets.emptyFields(), brand: req.brandId, monday_connect: await MU().oauthReady().catch(() => false) });
  } catch (err) { errorJson(res, err); }
});

/** Connect with Monday (Monday's own "Authorize" screen) → { url } */
router.get('/:token/monday/connect', async (req, res) => {
  try { res.json({ url: await MU().linkConnectUrl(req.params.token) }); } catch (err) { errorJson(res, err); }
});
/** Who this browser is → { id, name, photo, ready } (ready = CP still holds their Monday sign-in; cp = signed in to CP) */
router.get('/:token/me', async (req, res) => {
  try {
    const p = await verifiedPerson(req);
    if (!p) return res.status(401).json({ error: 'Not connected', code: 'not_connected' });
    const { cp, ...me } = p;
    if (cp) return res.json({ ...me, ready: true, cp: true });
    const t = await MU().tokenForMonday(p.id).catch(() => null);
    res.json({ ...me, ready: !!t?.token });
  } catch (err) { errorJson(res, err); }
});
/** "Disconnect" — CP forgets the Monday sign-in made from the request link (a CP account's own connection stays) */
router.delete('/:token/monday', async (req, res) => {
  try {
    const p = linkPerson(req);
    if (p) await MU().forgetLink(p.id);
    res.json({ ok: true });
  } catch (err) { errorJson(res, err); }
});

router.post('/:token/draft', async (req, res) => {
  try {
    const requester = await requesterOf(req.body, req);
    const c = CAPS.draft;
    if (!take(limitsFor('d', c, req, requester), c.window)) throw bad('That’s a lot of drafts in an hour — take a breather and try again soon', 429);
    const { form, config } = await shareForm(req);
    const files = (req.body?.files || []).map(f => links.readFile(f, req.params.token)).filter(Boolean);
    const out = await tickets.draftTicket({ form, config, messages: req.body?.messages, draft: req.body?.draft, board: req.body?.board, userName: requester.name, files, batch: req.body?.batch || null });
    res.json(out);
  } catch (err) { errorJson(res, err); }
});

// Several tickets from one request (30 Nov 2026) — the plan only; each ticket is then drafted on its own
router.post('/:token/plan', async (req, res) => {
  try {
    const requester = await requesterOf(req.body, req);
    const c = CAPS.plan;
    if (!take(limitsFor('p', c, req, requester), c.window)) throw bad('That’s a lot of drafts in an hour — take a breather and try again soon', 429);
    await shareForm(req);   // the link is live
    const files = (req.body?.files || []).map(f => links.readFile(f, req.params.token)).filter(Boolean);
    res.json(await tickets.planTickets({ messages: req.body?.messages, batch: req.body?.batch, userName: requester.name, files, fileNames: (req.body?.file_names || []).map(String).slice(0, 30) }));
  } catch (err) { errorJson(res, err); }
});

router.post('/:token/files', (req, res) => {
  const c = CAPS.files;   // the upload comes before the form, so this one is per visitor (address), not per person
  if (!take([[`f:${visitor(req)}`, c.visitor], [`f:${linkKey(req)}`, c.link]], c.window)) return res.status(429).json({ error: 'Too many files for now — try again in a while' });
  upload.single('file')(req, res, async (err) => {
    try {
      if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Files can be up to 25 MB here' : err.message });
      if (!req.file) return res.status(400).json({ error: 'No file' });
      let who = null;
      try { who = JSON.parse(String(req.body?.requester || 'null')); } catch { /* nobody */ }
      const from = await requesterOf({ requester: who }, req);
      const name = Buffer.from(req.file.originalname || 'file', 'latin1').toString('utf8');
      const saved = await sources.saveUpload({ name, mime: req.file.mimetype, buffer: req.file.buffer, user: { name: `${from.name} (request link)` } });
      res.json({ ...saved, id: links.signFile(saved.id, req.params.token) });
    } catch (e) { errorJson(res, e); }
  });
});

router.post('/:token/submit', async (req, res) => {
  try {
    if (req.body?.confirm !== true) throw bad('Confirm the ticket first');
    const requester = await requesterOf(req.body, req);
    const c = CAPS.ticket;
    const [mine, all] = limitsFor('s', c, req, requester);
    if (atCap(mine[0], mine[1], c.window)) throw bad(`You’ve sent ${mine[1]} tickets through this link today — that’s the daily limit. Ask the studio to add the rest`, 429);
    if (atCap(all[0], all[1], c.window)) throw bad('This link has made a lot of tickets today — ask the studio to add the rest', 429);
    const { config, people, full } = await shareForm(req);
    // "Requested by" = the person Monday says it is. An outside partner is nobody on Monday, however their name reads.
    const match = requester.outside ? null : (people.requesters || []).find(p => String(p.id) === requester.id) || { id: requester.id, name: requester.name };
    if (match && !(people.requesters || []).some(p => String(p.id) === match.id)) people.requesters = [...(people.requesters || []).filter(p => p.name !== match.name), match];
    const fields = { ...(req.body?.fields || {}), requested_by: match ? [match.name] : [], assignee: [] };
    const files = (req.body?.files || []).map(f => links.readFile(f, req.params.token)).filter(Boolean);
    const signature = requester.outside ? `${requester.name} (${requester.email}), an outside partner, NOT VERIFIED — via the request link` : `${requester.name} — via the request link`;
    const notice = requester.outside ? `⚠️ NOT VERIFIED: sent through the request link by someone outside Particle who typed this name and e-mail: ${requester.name}, ${requester.email}. Check with them before you start.` : null;
    // From their own Monday: connected on this page, or their CP account's connection (Tomer, 28 Dec 2026: "the update is
    // still written by my user" — Anton's and Maria's tickets)
    const own = requester.verified && !requester.cp ? await MU().tokenForMonday(requester.id).catch(() => null) : null;
    const out = await tickets.submitTicket({ config, form: full, board: req.body.board, fields, people, user: { id: requester.cp, name: signature, monday_token: own?.token || null }, conversation: req.body?.conversation, files, notice });
    record(mine[0], all[0]);   // only a ticket that was really made counts towards the limit
    await links.used(req.params.token);
    const { dropbox, ...shown } = out;   // the studio's Dropbox folder stays inside the studio (it's on the Monday ticket)
    res.json({ ok: true, ...shown, requester: requester.name, tagged: !!match, ...(requester.outside ? { unverified: true, email: requester.email } : {}) });
  } catch (err) { errorJson(res, err); }
});

module.exports = router;
