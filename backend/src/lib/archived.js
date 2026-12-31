/**
 * Archived features (Tomer, 30 Dec 2026: "no need for all for now can be archived"): call sheets, people on set, suppliers
 * and their form, the card payment form, product deliveries; and on 31 Dec the parts nobody uses (see src/lib/archived.js).
 * Hidden for 30 days, nothing deleted. Their ways in are closed too: a link or a tab someone still has open would otherwise
 * keep adding entries nobody sees. Reading what's there keeps working. To bring one back: remove it here and in
 * src/lib/archived.js.
 */
const CLOSED = new Set(['supplier-form', 'card-form', 'delivery-form']);
const PARTS = new Set(['improvement-tickets', 'video-match', 'script-blocks', 'script-approvals', 'swipe-cards', 'swipe-on-air', 'medium-learning']);
/** Roles nobody has: not given to anyone new. Whoever has one keeps it. */
const ROLES = new Set(['Editor', 'Viewer', 'Studio', 'Accounting']);

/** Closed when every form that uses this address is archived. */
const closed = (...keys) => (req, res, next) => (keys.every(k => CLOSED.has(k)) ? res.status(410).json({ error: 'This form is closed. Please write to the person who sent you the link.', code: 'archived' }) : next());
/** The way to add to an archived part of a page. */
const closedPart = (part, message = 'This was put away on 31 December because nobody used it. Everything in it is kept: ask Tomer if you need it back.') => (req, res, next) => (PARTS.has(part) ? res.status(410).json({ error: message, code: 'archived' }) : next());
/** Why this role can't be given, or null. `current` = the role they have now. */
const roleRefused = (role, current = null) => (role && ROLES.has(role) && role !== current ? `The ${role} role was put away on 31 December. Pick Creative, Growth, Brand or Admin.` : null);

module.exports = { closed, CLOSED, closedPart, PARTS, ROLES, roleRefused };
