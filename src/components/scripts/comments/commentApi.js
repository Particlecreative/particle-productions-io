// Script comments — API calls for the sidebar (signed-in by scriptId, or a share link by token) and the inbox.
import { clientKey } from './commentUtils';
import { shareKey } from '../share/shareApi';

const API = import.meta.env.VITE_API_URL || '';
const jwt = () => { try { return localStorage.getItem('cp_auth_token'); } catch { return null; } };

async function call(path, { method = 'GET', body, auth = true, share = null } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const k = share ? shareKey(share) : '';
  if (k) headers['X-Share-Key'] = k;   // password-protected share links
  const t = auth ? jwt() : null;
  if (t) headers.Authorization = `Bearer ${t}`;
  const res = await fetch(`${API}${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  let data = null;
  try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok) {
    const err = new Error(data?.error || `HTTP ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

let peopleCache = null;
/** CP people for @mentions / Assign — the same /api/users list the other people pickers use. */
export function loadPeople() {
  if (!peopleCache) {
    peopleCache = call('/api/users')
      .then(list => (Array.isArray(list) ? list : []).filter(u => u && u.active !== false && !u.deleted_at && u.name)
        .map(u => ({ id: String(u.id), name: u.name, email: u.email || '', avatar_url: u.avatar_url || null })))
      .catch(() => call('/api/script-comments/people').catch(() => []))
      .then(list => { if (!list.length) peopleCache = null; return list; });
  }
  return peopleCache;
}

/** → an object of calls, or null when the sidebar has neither a script id nor a share token. */
export function commentApi({ scriptId, shareToken } = {}) {
  if (scriptId) {
    return {
      mode: 'cp',
      create: (body) => call(`/api/scripts/${scriptId}/comments`, { method: 'POST', body }),
      edit: (id, body) => call(`/api/script-comments/${id}`, { method: 'PATCH', body }),
      remove: (id) => call(`/api/script-comments/${id}`, { method: 'DELETE' }),
      assign: (id, assigneeId, dueDate) => call(`/api/script-comments/${id}`, { method: 'PATCH', body: { assignee_id: assigneeId || null, due_date: dueDate || null } }),
      setStatus: (id, status) => call(`/api/scripts/${scriptId}/comments/${id}`, { method: 'PATCH', body: { status } }),
      decide: (id, accept, { apply = true } = {}) => call(`/api/script-comments/${id}/${accept ? 'accept' : 'reject'}`, { method: 'POST', body: { apply } }),
    };
  }
  if (shareToken) {
    const t = encodeURIComponent(shareToken);
    return {
      mode: 'share',
      create: (body) => call(`/api/scripts/share/${t}/comments`, { method: 'POST', body: { ...body, client_key: clientKey() }, auth: false, share: t }),
      edit: (id, body) => call(`/api/script-comments/share/${t}/${id}`, { method: 'PATCH', body: { ...body, client_key: clientKey() }, auth: false, share: t }),
      remove: (id) => call(`/api/script-comments/share/${t}/${id}`, { method: 'DELETE', body: { client_key: clientKey() }, auth: false, share: t }),
      assign: null,
      setStatus: (id, status, name) => call(`/api/scripts/share/${t}/comments/${id}`, { method: 'PATCH', body: { status, resolved_by_name: name || 'Anonymous' }, auth: false, share: t }),
      decide: (id, accept, { apply = true, name } = {}) => call(`/api/script-comments/share/${t}/${id}/${accept ? 'accept' : 'reject'}`, { method: 'POST', body: { apply, name }, auth: false, share: t }),
    };
  }
  return null;
}

/** The cross-script inbox. */
export const inboxApi = {
  load: (brandId) => call(`/api/script-comments/inbox?brand_id=${encodeURIComponent(brandId || '')}`),
  reply: (scriptId, parentId, text, mentions) => call(`/api/scripts/${scriptId}/comments`, { method: 'POST', body: { parent_comment_id: parentId, text, mentions } }),
  setStatus: (scriptId, id, status) => call(`/api/scripts/${scriptId}/comments/${id}`, { method: 'PATCH', body: { status } }),
  assign: (id, assigneeId, dueDate) => call(`/api/script-comments/${id}`, { method: 'PATCH', body: { assignee_id: assigneeId || null, due_date: dueDate || null } }),
};
