const jwt = require('jsonwebtoken');
const liveUser = require('../lib/liveUser');

const RANK = { Viewer: 0, Accounting: 1, Studio: 1, Growth: 1, Creative: 1, Brand: 1, Editor: 2, Admin: 3 };

/**
 * Growth team (Tomer, 17 Nov 2026): one Growth Studio — productions as timelines (no money), the TV + Ads Library,
 * Medium (their own briefs), New ticket, Campaigns and a read-only Workload. Enforced HERE, for every API call,
 * not only by hiding pages: anything not on this list answers 403 — budgets, line items, payments, invoices,
 * contracts, suppliers, finance, Captain HQ, settings, user admin… even if someone types the URL.
 * [method regex, path regex] against the path without the query string. Pure — tested (test/growthAccess.test.js).
 */
const GROWTH_ALLOW = [
  [/^GET$/, /^\/api\/auth\/me$/],
  [/^POST$/, /^\/api\/auth\/(set|change)-password$/],            // their own password (30 Dec 2026: they were asked for a new one and refused)
  [/^GET$/, /^\/api\/timetrack\/task\/(video|design)\/\d+$/],   // a task's time (timetrack.js)
  [/^(GET|POST|PATCH|DELETE)$/, /^\/api\/notifications(\/[^/]+(\/read)?|\/read-all)?$/],
  [/^GET$/, /^\/api\/brands$/],
  [/^GET$/, /^\/api\/settings\/[a-z0-9_]+$/i],                  // a brand's logo / colours / fonts only (settings.js strips the rest; no "monday-config" etc.)
  // Productions — timelines, no money (productions.js strips every money field for Growth)
  [/^GET$/, /^\/api\/productions\/?$/],
  [/^GET$/, /^\/api\/productions\/[^/]+$/],
  // Library — TV Library (read) + the Ads Library hand-off
  [/^GET$/, /^\/api\/library(\/.*)?$/],
  // Studio — the live dashboard data, campaigns, the ticket creator; nothing that moves or schedules
  [/^GET$/, /^\/api\/studio\/dashboard$/],                       // the studio's live data (Overview, Workload, By product) — 24 Nov: was /api/studio, which doesn't exist, so Growth saw zeros
  [/^GET$/, /^\/api\/studio\/(campaigns|campaign-groups|my-requests)$/],
  [/^GET$/, /^\/api\/studio\/(ticket-form|ticket-link)$/],
  [/^GET$/, /^\/api\/studio\/items\/\d+\/(updates|activity)$/],     // read a task's brief & updates and its history
  // the conversation on the tickets they asked for (2 Dec 2026, growth managers): write, reply, like, edit their own —
  // as themselves on Monday; routes/studio.js checks the ticket is theirs (requester)
  [/^POST$/, /^\/api\/studio\/items\/\d+\/updates$/],
  [/^POST$/, /^\/api\/studio\/items\/\d+\/updates\/\d+\/like$/],
  [/^PUT$/, /^\/api\/studio\/items\/\d+\/updates\/\d+$/],
  [/^POST$/, /^\/api\/studio\/ticket\/(draft|plan|files|submit)$/],
  // Medium — their own briefs: write, edit, approve, reject, submit. No settings, sources, keys, corpus, autopilot
  // the full Medium to read (Today, Market Watch, Behind the scenes — nothing secret in these: keys are sealed elsewhere)
  [/^GET$/, /^\/api\/medium\/(overview|briefs|briefs\/[0-9a-f-]{36}|holiday\/campaigns|holiday\/[0-9a-f-]{36}|holiday\/preflight\/[0-9a-f-]{36}|static-hooks|affinity|beliefs|higgsfield|scorecard|market|corpus|corpus\/exemplars|config|surveys|buyer-signal|upspring|brand-sites)$/],
  [/^POST$/, /^\/api\/medium\/(generate|freeform|static-hooks\/generate|static-hooks\/read|higgsfield\/briefs|holiday\/plan|holiday\/generate|holiday\/[0-9a-f-]{36}\/(preflight|approve|derivatives))$/],
  [/^PUT$/, /^\/api\/medium\/briefs\/[0-9a-f-]{36}$/],
  [/^POST$/, /^\/api\/medium\/briefs\/[0-9a-f-]{36}\/(approve|reject|submit|regenerate|improve|static-version)$/],
  // Their own Monday connection, and the Growth Studio's own endpoints
  [/^(GET|POST|DELETE)$/, /^\/api\/me\/monday(\/(token|connect))?$/],
  [/^POST$/, /^\/api\/me\/activity$/],
  [/^GET$/, /^\/api\/growth\/[a-z-]+$/],
  [/^GET$/, /^\/api\/onair\/tv$/],                      // On Air — TV only (Meta ads aren't for the growth team), read-only
];
const growthMay = (method, path) => GROWTH_ALLOW.some(([m, p]) => m.test(method) && p.test(path));

// Personal layout + notification settings — both curated roles (25 Nov 2026: Growth's sidebar order was silently refused)
const PERSONAL = [
  [/^(GET|PUT)$/, /^\/api\/settings\/view-order\/(sidebar|sidebar_hidden|creative-[a-z0-9-]+|growth-[a-z0-9-]+)$/],
  [/^(GET|PUT)$/, /^\/api\/notifications\/settings$/],
  // My HR — their own BambooHR: clock in / out, time off (Team HR /api/hr/team* stays admins-only)
  [/^(GET|POST|DELETE)$/, /^\/api\/hr\/me(\/(clock|month|connect|clock-in|clock-out|time-off(\/\d+\/cancel)?))?$/],
  [/^GET$/, /^\/api\/hr\/out$/],   // who's out on the team (vacation / sick) — My Studio
  [/^GET$/, /^\/api\/me\/onboarding$/],                 // the first step after an invite: Monday + BambooHR (29 Nov 2026)
  [/^POST$/, /^\/api\/me\/onboarding\/skip-bamboo$/],
];
GROWTH_ALLOW.push(...PERSONAL);

/**
 * Creative team — video editors and designers (Tomer, 25 Nov 2026: "one central place for each editor / designer —
 * they don't go into Monday, they use CP"). Like Growth: no money anywhere, enforced HERE for every call. On top of
 * Growth's reading they work their own tickets — move a status, write updates and replies, like, edit their own —
 * always as themselves on Monday. The ticket being theirs (editor / designer / requester) is checked in routes/studio.js;
 * On Air and productions strip money for them on the server.
 */
const CREATIVE_ALLOW = [
  [/^GET$/, /^\/api\/auth\/me$/],
  [/^POST$/, /^\/api\/auth\/(set|change)-password$/],            // their own password (30 Dec 2026: they were asked for a new one and refused)
  [/^(GET|POST|PATCH|DELETE)$/, /^\/api\/notifications(\/[^/]+(\/read)?|\/read-all)?$/],
  [/^GET$/, /^\/api\/brands$/],
  [/^GET$/, /^\/api\/settings\/[a-z0-9_]+$/i],
  ...PERSONAL,
  // Productions — all of them, no money (productions.js strips it)
  [/^GET$/, /^\/api\/productions\/?$/],
  [/^GET$/, /^\/api\/productions\/[^/]+$/],
  // Library — TV + the Ads Library hand-off
  [/^GET$/, /^\/api\/library(\/.*)?$/],
  // Studio — their tasks, the board, the workload, the ticket creator; their own tickets' status and conversation
  [/^GET$/, /^\/api\/studio\/(dashboard|my-tasks|my-requests|campaigns|campaign-groups|ticket-form|ticket-link|inspiration)$/],
  [/^GET$/, /^\/api\/studio\/items\/\d+\/(updates|activity)$/],
  [/^PATCH$/, /^\/api\/studio\/items\/\d+$/],                                   // status only, their own ticket (studio.js)
  [/^PATCH$/, /^\/api\/studio\/items\/\d+\/link$/],                            // their Frame.io / Figma / Dropbox link (studio.js)
  [/^POST$/, /^\/api\/studio\/items\/\d+\/updates$/],                            // their own ticket (studio.js)
  [/^POST$/, /^\/api\/studio\/items\/\d+\/updates\/\d+\/like$/],
  [/^PUT$/, /^\/api\/studio\/items\/\d+\/updates\/\d+$/],                        // their own update (updates.js)
  [/^POST$/, /^\/api\/studio\/ticket\/(draft|plan|files|submit)$/],
  // Medium — the same Briefs Creator Growth has: their own briefs
  [/^GET$/, /^\/api\/medium\/(overview|briefs|briefs\/[0-9a-f-]{36}|holiday\/campaigns|holiday\/[0-9a-f-]{36}|holiday\/preflight\/[0-9a-f-]{36}|static-hooks|affinity|beliefs|higgsfield|scorecard|market|corpus|corpus\/exemplars|config|surveys|buyer-signal|upspring|brand-sites)$/],
  [/^POST$/, /^\/api\/medium\/(generate|freeform|static-hooks\/generate|static-hooks\/read|higgsfield\/briefs|holiday\/plan|holiday\/generate|holiday\/[0-9a-f-]{36}\/(preflight|approve|derivatives))$/],
  [/^PUT$/, /^\/api\/medium\/briefs\/[0-9a-f-]{36}$/],
  [/^POST$/, /^\/api\/medium\/briefs\/[0-9a-f-]{36}\/(approve|reject|submit|regenerate|improve|static-version)$/],
  // Their Monday, page views, the AfterLife hand-off (My AFTERLIFE, Ads Library), the tracker's productions
  [/^(GET|POST|DELETE)$/, /^\/api\/me\/monday(\/(token|connect))?$/],
  [/^POST$/, /^\/api\/me\/activity$/],
  [/^GET$/, /^\/api\/growth\/[a-z-]+$/],
  // On Air — TV and Meta, what runs when (onair.js strips every number that's money for them)
  [/^GET$/, /^\/api\/onair\/(tv|media)$/],
  // Creative Weekly — the team deck, read-only (creativeReports.js)
  [/^GET$/, /^\/api\/creative-reports\/?$/],
  [/^GET$/, /^\/api\/creative-reports\/[0-9a-f-]{36}(\/picks)?$/],
  [/^GET$/, /^\/api\/timetrack\/task\/(video|design)\/\d+$/],   // their own task's time (timetrack.js checks it's theirs)
  [/^GET$/, /^\/api\/timetrack\/me$/],                                   // My month on Home
  [/^GET$/, /^\/api\/studio\/(my-checklists|my-frame|now-working)$/],    // the bench: checklists, Frame.io versions, now working
  [/^(GET|PUT)$/, /^\/api\/studio\/items\/\d+\/checklist$/],          // their own task's delivery checklist (studio.js)
  [/^GET$/, /^\/api\/studio\/(thumbs|my-reel|brand-kit)$/],               // their tasks' pictures, their reel, the brand kit (29 Nov 2026)
  [/^GET$/, /^\/api\/studio\/brand-kit\/assets$/],                          // the brand kit's files (29 Nov 2026)
  [/^POST$/, /^\/api\/studio\/brand-kit\/zip$/],                            // …several at once as a .zip
  [/^GET$/, /^\/api\/studio\/items\/\d+\/versions$/],                       // their own task's Frame.io versions (studio.js)
  // Studio passwords — the Access Passwords boards: read, reveal / copy (logged), edit, add (passwords.js)
  [/^GET$/, /^\/api\/passwords\/?$/],
  [/^POST$/, /^\/api\/passwords\/(particle|blurr)\/\d+\/reveal$/],
  [/^PATCH$/, /^\/api\/passwords\/(particle|blurr)\/\d+$/],
  [/^POST$/, /^\/api\/passwords\/(particle|blurr)$/],
];
const creativeMay = (method, path) => CREATIVE_ALLOW.some(([m, p]) => m.test(method) && p.test(path));

/**
 * Brand partners (Tomer, 2 Dec 2026): people from other brands — Efi & Roei for Clearstep, Levitas, Blurr and Biomella —
 * who order work from the Particle studio. The smallest CP: their brands' tickets (Home + Requests), New ticket, the
 * Ads Library (their finished ads + Particle's AfterLife), Monday, notifications, Manual. Never money, never HR, never
 * Particle's other work. routes/studio.js checks every ticket they open or comment on is one of their brands'.
 */
const BRAND_ALLOW = [
  [/^GET$/, /^\/api\/auth\/me$/],
  [/^POST$/, /^\/api\/auth\/(set|change)-password$/],            // their own password (30 Dec 2026: they were asked for a new one and refused)
  [/^(GET|POST|PATCH|DELETE)$/, /^\/api\/notifications(\/[^/]+(\/read)?|\/read-all)?$/],
  [/^(GET|PUT)$/, /^\/api\/notifications\/settings$/],
  [/^GET$/, /^\/api\/brands$/],
  [/^GET$/, /^\/api\/settings\/[a-z0-9_]+$/i],                      // logo / colours / fonts only (settings.js)
  [/^(GET|PUT)$/, /^\/api\/settings\/view-order\/(sidebar|sidebar_hidden|brand-[a-z0-9-]+)$/],
  [/^GET$/, /^\/api\/me\/onboarding$/],
  [/^(GET|POST|DELETE)$/, /^\/api\/me\/monday(\/(token|connect))?$/],
  [/^POST$/, /^\/api\/me\/activity$/],
  // their brands' tickets, a ticket's conversation and history, its pictures; New ticket
  [/^GET$/, /^\/api\/studio\/(brand-requests|brand-library|thumbs|ticket-form)$/],
  [/^GET$/, /^\/api\/studio\/items\/\d+\/(updates|activity)$/],
  [/^POST$/, /^\/api\/studio\/items\/\d+\/updates$/],
  [/^POST$/, /^\/api\/studio\/items\/\d+\/updates\/\d+\/like$/],
  [/^PUT$/, /^\/api\/studio\/items\/\d+\/updates\/\d+$/],
  [/^POST$/, /^\/api\/studio\/ticket\/(draft|plan|files|submit)$/],
  // Ads Library → the Particle tab (AfterLife's Fresh to test)
  [/^GET$/, /^\/api\/growth\/afterlife-pass$/],
];
const brandMay = (method, path) => BRAND_ALLOW.some(([m, p]) => m.test(method) && p.test(path));

/**
 * Middleware: verifies JWT from Authorization: Bearer <token>, then looks at the account as it is now
 * (lib/liveUser.js, 30 Dec 2026): switched off or deleted → signed out, another role → that role's rights.
 * Attaches the person to req.user.
 */
function verifyJWT(req, res, next) {
  const header = req.headers.authorization || '';
  const token  = header.startsWith('Bearer ') ? header.slice(7) : null;

  if (!token) return res.status(401).json({ error: 'No token provided' });

  let user;
  try {
    user = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
  if (!user?.id) return res.status(401).json({ error: 'Invalid or expired token' });   // signed by us, but not a sign-in
  const enter = (row) => {
    if (liveUser.off(row)) return res.status(401).json({ error: 'This account is switched off', code: 'signed_out' });
    req.user = liveUser.merge(user, row);
    return admit(req, res, next);
  };
  const busy = (e) => { console.error('[auth] could not look up the account:', e.message); res.status(503).json({ error: 'CP is busy, try again in a moment' }); };
  let row;
  try { row = liveUser.get(user.id); } catch (e) { return busy(e); }
  return typeof row?.then === 'function' ? row.then(enter, busy) : enter(row);
}

/**
 * The older roles below Editor (Viewer, Accounting, Studio) and any role CP doesn't know: they read, they don't change —
 * except their own things, and the few places that are theirs and check the role themselves (31 Dec 2026: a Viewer could
 * delete a contract or a line item, because many routes only checked that someone was signed in).
 */
const OWN_WRITES = /^\/api\/(auth|me|notifications|hr\/me|settings\/view-order)(\/|$)/;
const ROLE_WRITES = {
  Accounting: /^\/api\/finance(\/|$)/,
  Studio: /^\/api\/(studio|passwords|comments|tasks|scripts|scripts-home|scripts-create|script-comments|script-share)(\/|$)/,
};
function readerMay(role, method, path) {
  if (/^(GET|HEAD|OPTIONS)$/.test(method) || OWN_WRITES.test(path)) return true;
  return !!(Object.hasOwn(ROLE_WRITES, String(role)) && ROLE_WRITES[role].test(path));
}

/** What each of the small roles may call; everyone else goes on to the route's own checks. */
function admit(req, res, next) {
  try { require('../lib/activity').watch(req, res); } catch { /* the activity log never blocks a request */ }
  if (req.user?.role === 'Growth') {
    const path = String(req.originalUrl || '').split('?')[0].replace(/\/+$/, '') || '/';
    if (!growthMay(req.method, path)) return res.status(403).json({ error: 'Not part of the Growth Studio', code: 'growth_only' });
  }
  if (req.user?.role === 'Creative') {
    const path = String(req.originalUrl || '').split('?')[0].replace(/\/+$/, '') || '/';
    if (!creativeMay(req.method, path)) return res.status(403).json({ error: 'Not part of the Creative team’s CP', code: 'creative_only' });
  }
  if (req.user?.role === 'Brand') {
    const path = String(req.originalUrl || '').split('?')[0].replace(/\/+$/, '') || '/';
    if (!brandMay(req.method, path)) return res.status(403).json({ error: 'Not part of your brand’s CP', code: 'brand_only' });
  }
  if (!isCurated(req) && (RANK[req.user?.role] ?? -1) < RANK.Editor) {
    const path = String(req.originalUrl || '').split('?')[0].replace(/\/+$/, '') || '/';
    if (!readerMay(req.user?.role, req.method, path)) return res.status(403).json({ error: 'You can look, but not change this', code: 'read_only' });
  }
  next();
}

/**
 * Middleware: requires role Editor or Admin.
 * Must be used after verifyJWT.
 */
function requireEditor(req, res, next) {
  if ((RANK[req.user?.role] ?? -1) < RANK.Editor) {
    return res.status(403).json({ error: 'Editor access required' });
  }
  next();
}

/**
 * Middleware: requires role Admin (or higher).
 * Must be used after verifyJWT.
 */
function requireAdmin(req, res, next) {
  if ((RANK[req.user?.role] ?? -1) < RANK.Admin) {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
}

/**
 * Middleware: requires super_admin flag.
 * Must be used after verifyJWT.
 */
function requireSuperAdmin(req, res, next) {
  if (!req.user?.super_admin) {
    return res.status(403).json({ error: 'Super-admin access required' });
  }
  next();
}

const isGrowth = (req) => req.user?.role === 'Growth';
const isCreative = (req) => req.user?.role === 'Creative';
const isBrand = (req) => req.user?.role === 'Brand';
// The curated roles: their own small CP, no money
const isCurated = (req) => isGrowth(req) || isCreative(req) || isBrand(req);

module.exports = { readerMay, verifyJWT, requireEditor, requireAdmin, requireSuperAdmin, growthMay, creativeMay, brandMay, isGrowth, isCreative, isBrand, isCurated, RANK, GROWTH_ALLOW, CREATIVE_ALLOW, BRAND_ALLOW };
