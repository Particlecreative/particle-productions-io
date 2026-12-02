// Script sharing API (2 Dec 2026). Signed-in calls (the Share dialog) carry the CP token; share-page calls carry the
// unlock key of a password link (kept for the tab in sessionStorage).
const API = import.meta.env.VITE_API_URL || '';
const jwt = () => { try { return localStorage.getItem('cp_auth_token'); } catch { return null; } };

async function json(res) {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(body.error || `Request failed (${res.status})`); e.status = res.status; e.code = body.code; throw e; }
  return body;
}

// ── signed in ──
const authed = (path, { method = 'GET', body } = {}) => fetch(`${API}${path}`, {
  method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt()}` }, body: body ? JSON.stringify(body) : undefined,
}).then(json);

export const listLinks = (scriptId) => authed(`/api/script-share/manage/${scriptId}/links`);
export const createLink = (scriptId, body) => authed(`/api/script-share/manage/${scriptId}/links`, { method: 'POST', body });
export const updateLink = (linkId, body) => authed(`/api/script-share/manage/links/${linkId}`, { method: 'PATCH', body });
export const revokeLink = (linkId) => authed(`/api/script-share/manage/links/${linkId}`, { method: 'DELETE' });
export const revokeLegacy = (scriptId) => authed(`/api/script-share/manage/${scriptId}/links/legacy`, { method: 'DELETE' });
export const listApprovals = (scriptId) => authed(`/api/script-share/manage/${scriptId}/approvals`);
export const getScript = (scriptId) => authed(`/api/scripts/${scriptId}`);
export const getShoot = (scriptId) => authed(`/api/scripts/${scriptId}/shoot`).catch(() => null);
export const getVersions = (scriptId) => authed(`/api/scripts/${scriptId}/versions`).catch(() => []);

// ── share page ──
const keyName = (token) => `cp_share_key_${token}`;
export function shareKey(token) { try { return sessionStorage.getItem(keyName(token)) || ''; } catch { return ''; } }
export function saveShareKey(token, key) { try { if (key) sessionStorage.setItem(keyName(token), key); else sessionStorage.removeItem(keyName(token)); } catch { /* private window */ } }

/** fetch() for a share-link endpoint: adds the unlock key. Returns the raw Response. */
export function shareFetch(token, path, opts = {}) {
  const key = shareKey(token);
  return fetch(`${API}${path}`, { ...opts, headers: { ...(opts.headers || {}), ...(key ? { 'X-Share-Key': key } : {}) } });
}
const sharePost = (token, path, body) => shareFetch(token, path, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
}).then(json);

export const unlockShare = (token, password) => sharePost(token, `/api/script-share/t/${token}/unlock`, { password });
export const logOpen = (token, name, visit) => sharePost(token, `/api/script-share/t/${token}/open`, { name, visit }).catch(() => null);
export const sendDecision = (token, body) => sharePost(token, `/api/script-share/t/${token}/decision`, body);
export const sendSuggestion = (token, body) => sharePost(token, `/api/script-share/t/${token}/suggest`, body);

/** A random id for this tab's visit — "seen by" counts a visit once, and puts the name on it when they type it. */
export function visitId(token) {
  const k = `cp_share_visit_${token}`;
  try {
    let v = sessionStorage.getItem(k);
    if (!v) { v = (crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9-]/g, ''); sessionStorage.setItem(k, v); }
    return v;
  } catch { return null; }
}

/** The images zip link with the unlock key (a plain download can't send headers). */
export const zipUrl = (token) => {
  const key = shareKey(token);
  return `${API}/api/scripts/share/${token}/download.zip${key ? `?key=${encodeURIComponent(key)}` : ''}`;
};
