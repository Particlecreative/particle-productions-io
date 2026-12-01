// Higgsfield's picture engines for script images and Shoot Mode frames (Tomer, 1 Dec 2026) — the same live catalog and
// picker as Swipe, through the Scripts API. One shared object, so every picker on the page reuses one engine list.
const API = import.meta.env.VITE_API_URL || '';
const jwt = () => localStorage.getItem('cp_auth_token');

export async function scriptsCall(path, { method = 'GET', body } = {}) {
  const r = await fetch(`${API}/api/scripts${path}`, {
    method,
    headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${jwt()}` },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || `Request failed (${r.status})`), { status: r.status, code: d.code });
  return d;
}

export const scriptEngineApi = {
  engines: () => scriptsCall('/image-engines'),
  quote: (model, params = {}) => scriptsCall(`/image-engines/quote?model=${encodeURIComponent(model)}&params=${encodeURIComponent(JSON.stringify(params))}`),
  refreshEngines: () => scriptsCall('/image-engines/refresh', { method: 'POST' }),
};

export const ENGINE_KEY = 'scripts_image_engine';
export function readChoice() { try { return JSON.parse(localStorage.getItem(ENGINE_KEY) || 'null'); } catch { return null; } }
export function writeChoice(c) { try { localStorage.setItem(ENGINE_KEY, JSON.stringify(c)); } catch { /* private mode */ } }
