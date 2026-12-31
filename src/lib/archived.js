/**
 * Archived features (Tomer, 30 and 31 Dec 2026): hidden for 30 days, all their data kept. Bring one back by removing it
 * here and in backend/src/lib/archived.js (which closes the ways to add to them). Whatever nobody asked for by 30 Jan 2027
 * is deleted in phase 4 of the plan.
 */
export const ARCHIVED_PAGES = new Set(['/suppliers', '/call-sheets', '/studio-tickets']);
export const ARCHIVED_TABS = new Set(['People on Set', 'Credit Card', 'Product Delivery', 'Call Sheet']);   // in a production
export const ARCHIVED_FORMS = new Set(['supplier-form', 'card-form', 'delivery-form']);
/** Parts of a page (31 Dec 2026). */
export const ARCHIVED_PARTS = new Set([
  'improvement-tickets',   // Settings → Improvements
  'receipts',              // Payments and Invoices: the receipts list (budget lines hold their own receipt links)
  'video-match',           // Scripts → Tools → Match a video
  'script-blocks',         // Scripts → Tools → Blocks
  'script-approvals',      // Approve / Request changes on a share link
  'swipe-cards',           // Swipe's first card builder (old runs still open, to read)
  'swipe-on-air',          // Swipe's Rehearsal / On Air switch
  'medium-learning',       // Medium: beliefs, weekly mix, buyer signal — until the learning step is built
]);
/** Roles nobody has. A person or group that still has one keeps it and still shows it. */
export const ARCHIVED_ROLES = new Set(['Editor', 'Viewer', 'Studio', 'Accounting']);

export const notArchived = (item) => !ARCHIVED_PAGES.has(item.to);
export const shown = (part) => !ARCHIVED_PARTS.has(part);
export const rolesFor = (roles, current = null) => roles.filter((r) => !ARCHIVED_ROLES.has(r) || r === current);
