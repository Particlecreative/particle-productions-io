/**
 * /api/ticket-share/:token — the ticket creator behind a public request link (no CP login).
 * The person says who they are first; that person is the ticket's "Requested by" (never the CP account owner), and
 * the brief ends with their name. Assigning an editor / designer stays with the studio. Writing a draft uses Claude,
 * so drafts, uploads and tickets are capped — per PERSON on the link (the whole office shares one internet address,
 * and until 28 Dec 2026 every visitor even reached the api as the same proxy address, so "20 a day per visitor" was
 * really 20 a day for the whole team), with a link-wide ceiling on top. Only tickets that were really made count.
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
  res.status(status).json({ error: err?.message || 'Something went wrong' });
}
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });

// caps (in memory; reset on restart)
const HOUR = 3600000; const DAY = 24 * HOUR;
const CAPS = {
  draft: { person: 60, link: 600, window: HOUR },
  plan: { person: 40, link: 400, window: HOUR },
  files: { visitor: 100, link: 600, window: HOUR },
  ticket: { person: 60, link: 300, window: DAY },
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
const personKey = (req, r) => `${req.params.token}:${r.id ? `m${r.id}` : (r.email || r.name.toLowerCase())}`;
const linkKey = (req) => req.params.token;
const visitor = (req) => `${req.params.token}:${req.ip}`;

/** Everyone on the studio's Monday account (people, not guests) — the requester is picked from these. Cached 6 h. */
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

/**
 * Who's asking (validated). Connected with Monday → that person, whatever the page says (verified: Monday's own sign-in
 * said so). Else a Monday user picked from the list { id, name }, or someone not on Monday { name, email }.
 */
async function requesterOf(body, req) {
  const p = req ? linkPerson(req) : null;
  if (p) {
    const u = (await mondayUsers().catch(() => [])).find(x => x.id === p.id);
    return { id: p.id, name: u?.name || p.name || 'Monday user', email: null, verified: true };
  }
  const id = String(body?.requester?.id || '').trim();
  if (id) {
    if (!/^\d{1,20}$/.test(id)) throw bad('Pick yourself from the list');
    const u = (await mondayUsers()).find(x => x.id === id);
    if (!u) throw bad('That person isn’t on Monday any more — pick again');
    return { id: u.id, name: u.name, email: null };
  }
  return requesterFromText(body);
}

function requesterFromText(body) {
  const name = String(body?.requester?.name || '').replace(/\s+/g, ' ').trim();
  const email = String(body?.requester?.email || '').trim().toLowerCase();
  if (name.length < 2 || name.length > 80) throw bad('Tell us who the request is from');
  if (email && !/^[^@\s]{1,64}@[^@\s]{1,120}\.[a-z]{2,}$/i.test(email)) throw bad('That email doesn’t look right');
  return { id: null, name, email: email || null };
}

/** The requester's Monday person: by work email first, else an exact name, else the one name that starts with what they typed. */
async function requesterOnMonday(requester, pool) {
  if (requester.id) return pool.find(p => String(p.id) === requester.id) || { id: requester.id, name: requester.name };
  const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (requester.email) {
    try {
      const monday = require('../lib/monday');
      const me = await monday.cached(`me:${requester.email}`, 6 * 3600000, async () =>
        (await monday.mondayQuery('query ($e: [String]) { users(emails: $e) { id name } }', { e: [requester.email] }))?.users?.[0] || null);
      if (me) return pool.find(p => String(p.id) === String(me.id)) || { id: String(me.id), name: me.name };
    } catch { /* fall back to the name */ }
  }
  const exact = pool.find(p => fold(p.name) === fold(requester.name));
  if (exact) return exact;
  const starts = pool.filter(p => fold(p.name).startsWith(`${fold(requester.name)} `));
  return starts.length === 1 ? starts[0] : null;
}

/**
 * The CP person signed in in this browser — the request page sends CP's sign-in along when there is one. Only then may
 * the ticket go to Monday from that person's own account, and only when they are who it's from: anyone with the link can
 * pick any name, so a picked name alone never writes as that person. → { id } (their CP user) or null.
 */
async function signedInAs(req, match) {
  const header = String(req.headers.authorization || '');
  if (!match?.id || !header.startsWith('Bearer ') || !process.env.JWT_SECRET) return null;
  let who;
  try { who = require('jsonwebtoken').verify(header.slice(7), process.env.JWT_SECRET); } catch { return null; }
  if (!who?.id) return null;
  const live = require('../lib/liveUser');
  if (live.off(await Promise.resolve().then(() => live.get(who.id)).catch(() => null))) return null;   // switched off since
  const mine = await require('../lib/mondayUser').tokenFor(who.id).catch(() => null);
  return mine?.token && String(mine.monday_user_id) === String(match.id) ? { id: String(who.id) } : null;
}

router.use('/:token', async (req, res, next) => {
  try {
    const link = await links.resolve(req.params.token);
    if (!link) return res.status(404).json({ error: 'This request link isn’t active any more — ask the studio for the current one' });
    req.link = link; req.brandId = link.brand_id;
    next();
  } catch (err) { errorJson(res, err); }
});

async function shareForm(req, requester) {
  const config = await getCreativeConfig(req.brandId);
  const people = await require('./studio').ticketPeople(req.brandId, requester ? { name: requester.name, email: requester.email } : null);
  const full = await tickets.ticketForm(config, people);
  const form = { boards: Object.fromEntries(Object.entries(full.boards).map(([k, b]) => [k, { ...b, fields: b.fields.filter(f => !HIDDEN.has(f.key)) }])) };
  return { config, people, full, form };
}

router.get('/:token', async (req, res) => {
  try {
    const { form, people } = await shareForm(req, null);
    res.json({ ...form, requesters: await mondayUsers().catch(() => (people.requesters || []).map(p => ({ id: String(p.id), name: p.name, photo: null }))), empty: tickets.emptyFields(), brand: req.brandId,
      monday_connect: await MU().oauthReady().catch(() => false) });
  } catch (err) { errorJson(res, err); }
});

/** Connect with Monday (Monday's own "Authorize" screen) → { url } */
router.get('/:token/monday/connect', async (req, res) => {
  try { res.json({ url: await MU().linkConnectUrl(req.params.token) }); } catch (err) { errorJson(res, err); }
});
/** Who this browser connected as → { id, name, photo, ready } (ready = CP still holds their Monday sign-in) */
router.get('/:token/me', async (req, res) => {
  try {
    const p = linkPerson(req);
    if (!p) return res.status(401).json({ error: 'Not connected', code: 'not_connected' });
    const u = (await mondayUsers().catch(() => [])).find(x => x.id === p.id);
    const t = await MU().tokenForMonday(p.id).catch(() => null);
    res.json({ id: p.id, name: u?.name || p.name, photo: u?.photo || null, ready: !!t?.token });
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
    if (!take([[`d:${personKey(req, requester)}`, c.person], [`d:${linkKey(req)}`, c.link]], c.window)) throw bad('That’s a lot of drafts in an hour — take a breather and try again soon', 429);
    const { form, config } = await shareForm(req, requester);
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
    if (!take([[`p:${personKey(req, requester)}`, c.person], [`p:${linkKey(req)}`, c.link]], c.window)) throw bad('That’s a lot of drafts in an hour — take a breather and try again soon', 429);
    await shareForm(req, requester);   // the link is live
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
      const name = Buffer.from(req.file.originalname || 'file', 'latin1').toString('utf8');
      const saved = await sources.saveUpload({ name, mime: req.file.mimetype, buffer: req.file.buffer, user: { name: 'request link' } });
      res.json({ ...saved, id: links.signFile(saved.id, req.params.token) });
    } catch (e) { errorJson(res, e); }
  });
});

router.post('/:token/submit', async (req, res) => {
  try {
    if (req.body?.confirm !== true) throw bad('Confirm the ticket first');
    const requester = await requesterOf(req.body, req);
    const c = CAPS.ticket; const mine = `s:${personKey(req, requester)}`; const all = `s:${linkKey(req)}`;
    if (atCap(mine, c.person, c.window)) throw bad(`You’ve sent ${c.person} tickets through this link today — that’s the daily limit. Ask the studio to add the rest`, 429);
    if (atCap(all, c.link, c.window)) throw bad('This link has made a lot of tickets today — ask the studio to add the rest', 429);
    const { config, people, full } = await shareForm(req, requester);
    // "Requested by" = the person who filled it in (matched to their Monday account by email, or by name)
    const match = await requesterOnMonday(requester, people.requesters || []);
    if (match && !(people.requesters || []).some(p => p.name === match.name)) people.requesters = [...(people.requesters || []), match];
    const fields = { ...(req.body?.fields || {}), requested_by: match ? [match.name] : [], assignee: [] };
    const files = (req.body?.files || []).map(f => links.readFile(f, req.params.token)).filter(Boolean);
    const signature = `${requester.name}${requester.email ? ` (${requester.email})` : ''} — via the request link`;
    // From their own Monday when it's really them: signed in to CP in this browser, as the person they picked, with their
    // Monday connected (Tomer, 28 Dec 2026: "the update is still written by my user" — Anton's and Maria's tickets)
    const me = await signedInAs(req, match);
    const own = requester.verified ? await MU().tokenForMonday(requester.id).catch(() => null) : null;   // connected from this page
    const out = await tickets.submitTicket({ config, form: full, board: req.body.board, fields, people, user: { id: me?.id, name: signature, monday_token: own?.token || null }, conversation: req.body?.conversation, files });
    record(mine, all);   // only a ticket that was really made counts towards the limit
    await links.used(req.params.token);
    const { dropbox, ...shown } = out;   // the studio's Dropbox folder stays inside the studio (it's on the Monday ticket)
    res.json({ ok: true, ...shown, requester: requester.name, tagged: !!match });
  } catch (err) { errorJson(res, err); }
});

module.exports = router;
