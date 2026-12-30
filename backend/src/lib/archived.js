/**
 * Archived features (Tomer, 30 Dec 2026: "no need for all for now can be archived"): call sheets, people on set, suppliers
 * and their form, the card payment form, product deliveries. Hidden for 30 days, nothing deleted. Their PUBLIC ways in are
 * closed too — a link someone still has would otherwise keep sending entries nobody sees. To bring one back: remove it here
 * and in src/lib/archived.js.
 */
const CLOSED = new Set(['supplier-form', 'card-form', 'delivery-form']);
/** Closed when every form that uses this address is archived. */
const closed = (...keys) => (req, res, next) => (keys.every(k => CLOSED.has(k)) ? res.status(410).json({ error: 'This form is closed. Please write to the person who sent you the link.', code: 'archived' }) : next());
module.exports = { closed, CLOSED };
