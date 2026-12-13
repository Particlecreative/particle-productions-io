/**
 * SWIPE 🃏 API client (/api/swipe). Imported only by the lazy Swipe page.
 * Local dev uses a fixture (fake tickets and pages) unless VITE_SWIPE_LIVE=1; production builds are always live.
 */
const BASE = '/api/swipe';
const LIVE = !import.meta.env.DEV || import.meta.env.VITE_SWIPE_LIVE === '1';

export class SwipeError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

async function call(path, { method = 'GET', body } = {}) {
  if (!LIVE) {
    const { fixtureCall } = await import('../components/swipe/dev/fixture');
    await new Promise(r => setTimeout(r, 140));
    return fixtureCall(path, { method, body });
  }
  const t = localStorage.getItem('cp_auth_token');
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { error: text }; }
  if (res.status === 401) {
    localStorage.removeItem('cp_auth_token');
    window.location.href = '/login?redirect=' + encodeURIComponent(window.location.pathname + window.location.search);
    throw new SwipeError('Session expired', 401);
  }
  if (!res.ok) throw new SwipeError(data?.error || (res.status >= 502 ? 'The server is updating — try again in a moment' : `Request failed (${res.status})`), res.status);
  return data;
}
const q = (o) => { const p = new URLSearchParams(Object.entries(o).filter(([, v]) => v != null && v !== '')); const s = p.toString(); return s ? `?${s}` : ''; };

export const swipeApi = {
  live: LIVE,
  overview: () => call('/overview'),
  tickets: () => call('/tickets'),
  ticket: (id) => call(`/tickets/${id}`),
  setDestination: (id, body) => call(`/tickets/${id}/destination`, { method: 'PUT', body }),
  resetDestination: (id) => call(`/tickets/${id}/destination`, { method: 'DELETE' }),
  deal: (id, body = {}) => call(`/tickets/${id}/deal`, { method: 'POST', body }),
  // the new Swipe (13 Dec 2026): drafts — read the brief, a photo per version, laid out and checked on screen
  drafts: (id, body = {}) => call(`/tickets/${id}/drafts`, { method: 'POST', body }),
  decideDraft: (runId, draftId, body) => call(`/runs/${runId}/drafts/${draftId}`, { method: 'POST', body }),
  draftPhoto: (runId, draftId, body = {}) => call(`/runs/${runId}/drafts/${draftId}/photo`, { method: 'POST', body }),
  draftPrices: (runId, words) => call(`/runs/${runId}/prices`, { method: 'POST', body: { words } }),
  makeCutout: (key, body = {}) => call(`/products/${encodeURIComponent(key)}/cutout`, { method: 'POST', body }),
  addReference: (id, body) => call(`/tickets/${id}/references`, { method: 'POST', body }),
  removeReference: (id, refId) => call(`/tickets/${id}/references/${refId}`, { method: 'DELETE' }),
  run: (id) => call(`/runs/${id}`),
  decide: (id, body) => call(`/runs/${id}/decide`, { method: 'POST', body }),
  build: (id, body) => call(`/runs/${id}/build`, { method: 'POST', body }),
  regenerate: (id, cid, prompt, choice) => call(`/runs/${id}/concepts/${cid}/image`, { method: 'POST', body: { prompt, choice } }),
  // picture engines (Higgsfield, live) and drawing the cards as finished ads
  engines: () => call('/engines'),
  quote: (model, params = {}) => call(`/engines/quote${q({ model, params: JSON.stringify(params) })}`),
  refreshEngines: () => call('/engines/refresh', { method: 'POST' }),
  render: (id, body) => call(`/runs/${id}/render`, { method: 'POST', body }),
  products: () => call('/products'),
  pickElement: (key, element_id) => call(`/products/${encodeURIComponent(key)}`, { method: 'PUT', body: { element_id } }),
  refreshProducts: () => call('/products/refresh', { method: 'POST' }),
  runThumbs: (id) => call(`/runs/${id}/thumbs`),
  bridgeKey: () => call('/bridge-key', { method: 'POST' }),
  library: () => call('/library'),
  thumbs: (file, ids) => call(`/thumbs${q({ file, ids: ids.join(',') })}`),
  // backpanel
  settings: () => call('/settings'),
  saveSettings: (body) => call('/settings', { method: 'PUT', body }),
  setMode: (to, confirm) => call('/mode', { method: 'POST', body: { to, confirm } }),
  kill: () => call('/kill', { method: 'POST' }),
  structure: () => call('/structure'),
  page: (file, page) => call(`/structure/page${q({ file, page })}`),
  crawl: () => call('/crawl', { method: 'POST' }),
  jobs: () => call('/jobs'),
  runs: () => call('/runs'),
  files: () => call('/files'),
  saveFile: (body) => call('/files', { method: 'POST', body }),
  deleteFile: (key) => call(`/files/${encodeURIComponent(key)}`, { method: 'DELETE' }),
  aliases: () => call('/aliases'),
  saveAlias: (body) => call('/aliases', { method: 'PUT', body }),
  deleteAlias: (alias) => call(`/aliases${q({ alias })}`, { method: 'DELETE' }),
  creators: () => call('/creators'),
  saveCreator: (body) => call('/creators', { method: 'PUT', body }),
  deleteCreator: (name) => call(`/creators${q({ name })}`, { method: 'DELETE' }),
  rules: () => call('/rules'),
  saveRule: (body) => call('/rules', { method: 'POST', body }),
  orderRules: (ids) => call('/rules/order', { method: 'PUT', body: { ids } }),
  deleteRule: (id) => call(`/rules/${id}`, { method: 'DELETE' }),
};
