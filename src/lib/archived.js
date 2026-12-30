/**
 * Archived features (Tomer, 30 Dec 2026): hidden for 30 days, all their data kept. Bring one back by removing it here and
 * in backend/src/lib/archived.js (which closes their public forms).
 */
export const ARCHIVED_PAGES = new Set(['/suppliers', '/call-sheets']);
export const ARCHIVED_TABS = new Set(['People on Set', 'Credit Card', 'Product Delivery', 'Call Sheet']);   // in a production
export const ARCHIVED_FORMS = new Set(['supplier-form', 'card-form', 'delivery-form']);
export const notArchived = (item) => !ARCHIVED_PAGES.has(item.to);
