/**
 * The public request link's API client (/api/ticket-share/:token) — no CP login. Same shape as studioApi's ticket
 * methods, so the ticket creator works unchanged; every call carries who the request is from.
 * Local dev uses the studio fixture unless VITE_STUDIO_LIVE=1.
 */
const LIVE = !import.meta.env.DEV || import.meta.env.VITE_STUDIO_LIVE === '1';
const fx = () => import('../components/studio/dev/fixture');

// When this browser is also signed in to CP, every call carries that sign-in: with their Monday connected in CP the server
// knows who's asking, and the ticket goes out from their own Monday (31 Dec 2026).
export const cpSignedIn = () => { try { return !!localStorage.getItem('cp_auth_token'); } catch { return false; } };
const cpSignIn = () => { try { const t = localStorage.getItem('cp_auth_token'); return t ? { Authorization: `Bearer ${t}` } : {}; } catch { return {}; } };

// Connected with Monday from the request page (28 Dec 2026): a signed "this browser is Monday person X" — never the
// token. Sent with every call; the server then knows who's asking without a name being picked.
export const MONDAY_LINK = 'cp_request_monday';
export const MONDAY_LINK_ERROR = 'cp_request_monday_error';
export const mondayLink = () => { try { return localStorage.getItem(MONDAY_LINK) || null; } catch { return null; } };
const linkHeader = () => { const v = mondayLink(); return v ? { 'X-Monday-Link': v } : {}; };

async function call(url, { method = 'GET', body } = {}) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json', ...linkHeader(), ...cpSignIn() }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = null, json = true;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; json = false; }
  if (!res.ok) {
    const err = new Error((json && data?.error) || (res.status === 504 ? 'That took too long — try again' : res.status >= 502 ? 'The studio’s system is updating — try again in a moment' : `Request failed (${res.status})`));
    err.status = res.status; err.code = data?.code;
    throw err;
  }
  return data;
}

/** getRequester() → who the page thinks is asking, at the time of each call (the server decides: routes/ticketShare.js) */
export function shareTicketApi(token, getRequester) {
  const base = `/api/ticket-share/${encodeURIComponent(token)}`;
  let formPromise = null;
  return {
    ticketForm: () => {
      if (!formPromise) formPromise = LIVE ? call(base) : fx().then(m => ({ ...m.fixtureTicketForm, recent: [], monday_connect: true }));
      formPromise.catch(() => { formPromise = null; });
      return formPromise;
    },
    mondayConnectUrl: () => call(`${base}/monday/connect`),
    mondayMe: () => (LIVE ? call(`${base}/me`) : Promise.reject(Object.assign(new Error('Not connected'), { status: 401 }))),
    mondayDisconnect: () => call(`${base}/monday`, { method: 'DELETE' }),
    draftTicket: async (body) => (LIVE ? call(`${base}/draft`, { method: 'POST', body: { ...body, requester: getRequester() } }) : (await new Promise(r => setTimeout(r, 700)), (await fx()).fixtureDraft(body))),
    planTickets: async (body) => (LIVE ? call(`${base}/plan`, { method: 'POST', body: { ...body, requester: getRequester() } }) : (await new Promise(r => setTimeout(r, 450)), (await fx()).fixturePlan(body))),
    submitTicket: async (body) => (LIVE ? call(`${base}/submit`, { method: 'POST', body: { ...body, requester: getRequester(), confirm: true } }) : { ok: true, id: '1', url: 'https://monday.com', name: 'Test ticket', requester: getRequester()?.name, ...(getRequester()?.outside ? { unverified: true, email: getRequester().email } : { tagged: true }) }),
    uploadTicketFile: async (file) => {
      if (!LIVE) {
        await new Promise(r => setTimeout(r, 400));
        const kind = file.type.startsWith('image/') ? 'image' : /pdf/.test(file.type) ? 'pdf' : 'other';
        return { id: `dev-${Date.now()}`, name: file.name, mime: file.type, size: file.size, kind, readable: kind !== 'other' };
      }
      const fd = new FormData();
      fd.append('requester', JSON.stringify(getRequester() || null));
      fd.append('file', file, file.name || 'pasted-image.png');
      const res = await fetch(`${base}/files`, { method: 'POST', headers: { ...linkHeader(), ...cpSignIn() }, body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || (res.status === 413 ? 'That file is too large' : `Upload failed (${res.status})`));
      return data;
    },
  };
}
