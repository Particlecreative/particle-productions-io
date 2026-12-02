// /api/scripts-home client (backend/src/routes/scriptsHome.js). Errors carry the server's sentence and status.
const API = import.meta.env.VITE_API_URL || '';
const jwt = () => localStorage.getItem('cp_auth_token');

async function call(method, path, body) {
  const res = await fetch(`${API}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt()}` },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!res.ok) {
    const err = new Error((data && data.error) || (res.status >= 502 ? 'CP is updating — try again in a minute' : `Request failed (${res.status})`));
    err.status = res.status;
    throw err;
  }
  return data;
}

export const homeApi = {
  cards: (brandId) => call('GET', `/scripts-home${brandId ? `?brand_id=${encodeURIComponent(brandId)}` : ''}`),
  set: (id) => call('GET', `/scripts-home/${id}/set`),
  ticks: (id, ticks) => call('POST', `/scripts-home/${id}/ticks`, { ticks }),
  handoff: (id) => call('GET', `/scripts-home/${id}/handoff`),
  linkProduction: (id, productionId) => call('POST', `/scripts-home/${id}/handoff/production`, { production_id: productionId, confirm: true }),
  attach: (id, note) => call('POST', `/scripts-home/${id}/handoff/attach`, { note, confirm: true }),
  linkMonday: (id, item) => call('POST', `/scripts-home/${id}/handoff/monday`, { item }),
  unlinkMonday: (id) => call('DELETE', `/scripts-home/${id}/handoff/monday`),
  postMonday: (id, text) => call('POST', `/scripts-home/${id}/handoff/monday/post`, { text, confirm: true }),
  complete: (id) => call('POST', `/scripts-home/${id}/handoff/complete`, { confirm: true }),
  results: (id) => call('GET', `/scripts-home/${id}/results`),
  searchResults: (kind, q, scriptId) => call('GET', `/scripts-home/results/search?kind=${kind}&q=${encodeURIComponent(q || '')}${scriptId ? `&script_id=${scriptId}` : ''}`),
  linkResult: (id, item) => call('POST', `/scripts-home/${id}/results`, item),
  unlinkResult: (id, kind, ref) => call('DELETE', `/scripts-home/${id}/results/${encodeURIComponent(kind)}/${encodeURIComponent(ref)}`),
  /** The existing productions API (admins create productions). */
  createProduction: (prod) => call('POST', '/productions', prod),
};

/** The next free production id for a year (PRD26-NN), from the productions already loaded. */
export function nextProductionId(productions = [], year = new Date().getFullYear()) {
  const prefix = `PRD${String(year).slice(2)}-`;
  let max = 0;
  for (const p of productions) {
    if (!p?.id?.startsWith(prefix)) continue;
    const n = parseInt(p.id.slice(prefix.length), 10);
    if (Number.isFinite(n) && n > max) max = n;
  }
  return `${prefix}${String(max + 1).padStart(2, '0')}`;
}
