/**
 * Studio Control API client (/api/studio). Only imported by the lazy studio page.
 */
const BASE = '/api/studio';

export class StudioError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

async function call(path, { method = 'GET', body } = {}) {
  const t = localStorage.getItem('cp_auth_token');
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  let json = true;
  try { data = text ? JSON.parse(text) : null; } catch { data = { error: text }; json = false; }
  if (res.status === 401) {
    localStorage.removeItem('cp_auth_token');
    window.location.href = '/login?redirect=' + encodeURIComponent(window.location.pathname + window.location.search);
    throw new StudioError('Session expired', 401);
  }
  // A non-JSON error is nginx's own HTML page — never show that in the UI
  if (!res.ok) {
    const fallback = res.status === 504 ? 'That took too long and timed out — try again'
      : res.status >= 502 ? 'The server is updating — try again in a moment' : `Request failed (${res.status})`;
    throw new StudioError((json && data?.error) || fallback, res.status);
  }
  return data;
}

const LIVE = !import.meta.env.DEV || import.meta.env.VITE_STUDIO_LIVE === '1';
const fx = () => import('../components/studio/dev/fixture');
const hfx = () => import('../components/studio/dev/hotFixture');
const bkfx = () => import('../components/brandkit/devFixture');

export const studioApi = {
  // Who fits each ticket on "To schedule" (the brain: 6 months of finished tickets)
  // The planner: suggested dates, done only on a click (31 Dec 2026)
  autoplan: async () => (LIVE ? call('/autoplan') : (await fx()).fixtureAutoplan()),
  saveAutoplan: async (patch) => (LIVE ? call('/autoplan', { method: 'PUT', body: patch }) : (await fx()).fixturePlanSettings(patch)),
  applyPlan: async (ids) => (LIVE ? call('/autoplan/apply', { method: 'POST', body: { ids } }) : (await fx()).fixturePlanDecide(ids, 'applied')),
  dismissPlan: async (ids) => (LIVE ? call('/autoplan/dismiss', { method: 'POST', body: { ids } }) : (await fx()).fixturePlanDecide(ids, 'dismissed')),
  undoAutoplan: async (id) => (LIVE ? call(`/autoplan/${id}/undo`, { method: 'POST' }) : (await fx()).fixturePlanUndo(id)),
  fit: async (items) => (LIVE ? call('/fit', { method: 'POST', body: { items } }) : (await fx()).fixtureFit(items)),
  dashboard: async ({ from, to, force = false, lite = false }) => (LIVE ? call(`/dashboard?from=${from}&to=${to}${force ? '&force=1' : ''}${lite ? '&lite=1' : ''}`) : (await fx()).studioFixture({ from, to })),
  /** Every Video + Design ticket that has a Campaign (Campaign Tracker) */
  campaigns: async ({ force = false } = {}) => (LIVE ? call(`/campaigns${force ? '?force=1' : ''}`) : (await fx()).fixtureCampaigns()),
  /**
   * Brand partners (2 Dec 2026): every ticket of their brands (any requester) + their team. brands: an admin's preview
   * pick. Local preview: the sample tickets of those brands, the first requesters playing the team.
   */
  brandRequests: async ({ force = false, brands = null } = {}) => (LIVE
    ? call(`/brand-requests?${new URLSearchParams({ ...(force ? { force: '1' } : {}), ...(brands?.length ? { brands: brands.join(',') } : {}) })}`)
    : (async () => {
      const d = (await fx()).fixtureCampaigns();
      let mine = brands;
      if (!mine?.length) { try { mine = JSON.parse(sessionStorage.getItem('cp_user') || '{}').studio_brands || []; } catch { mine = []; } }
      const items = d.items.filter(it => mine.includes(it.brand?.label));
      const askers = [...new Set(items.flatMap(it => it.requested_by))].slice(0, 2);
      const team = askers.map((id, i) => ({ cp_id: `dev-${i}`, name: d.requesters?.[id]?.name || d.people?.[id]?.name || `Teammate ${i + 1}`, monday_id: id }));
      const people = { ...(d.people || {}) };
      for (const [id, r] of Object.entries(d.requesters || {})) people[id] = people[id] || { id, name: r.name, photo: null };
      return { brands: mine, team, me: team[0] || null, items: items.map(it => ({ ...it, team: it.requested_by.some(x => askers.includes(x)) })), people, boards: d.boards, warnings: [], generated_at: d.generated_at, today: d.today };
    })()),
  /** Brand partners: their finished work (delivered tickets of their brands) — the Ads Library's "My ads" */
  brandLibrary: async ({ brands = null } = {}) => (LIVE
    ? call(`/brand-library${brands?.length ? `?brands=${encodeURIComponent(brands.join(','))}` : ''}`)
    : (async () => { const d = await studioApi.brandRequests({ brands }); return { ...d, items: d.items.filter(it => !it.open) }; })()),
  /** Creative Studio → My requests: the tickets the signed-in person asked for */
  myRequests: async ({ force = false } = {}) => (LIVE ? call(`/my-requests${force ? '?force=1' : ''}`) : (async () => {
    const d = (await fx()).fixtureCampaigns();
    const me = d.items[0]?.requested_by?.[0] || null;
    return { me: me ? { id: me, source: 'email', name: d.requesters?.[me]?.name || 'You' } : null, items: d.items.filter(it => it.requested_by.includes(me)), people: d.people, boards: d.boards, warnings: [], generated_at: d.generated_at, today: d.today };
  })()),
  /** The Creative team's own tasks (25 Nov 2026) — every ticket they're the editor / designer on */
  myTasks: async (force = false) => (LIVE ? call(`/my-tasks${force ? '?force=1' : ''}`) : (async () => {
    const d = (await fx()).fixtureCampaigns();
    const me = d.items.find(it => it.people?.length)?.people?.[0] || null;
    const requesters = { ...(d.requesters || {}) };
    return { me: me ? { id: me, source: 'connected', name: d.people?.[me]?.name || 'You' } : null, items: d.items.filter(it => it.people.includes(me)).map((it, i) => ({ ...it, sizes: it.sizes || [['9x16', '1x1', '16x9'], ['9x16', '4x5'], ['1x1']][i % 3], links: it.links || { frame: 'https://f.io/demo', dropbox: 'https://www.dropbox.com/scl/fo/x/Project%20Files?dl=0' } })), people: { ...requesters, ...d.people }, boards: d.boards, warnings: [], generated_at: d.generated_at, today: d.today };
  })()),
  // The bench (25 Nov 2026): delivery checklists, the latest Frame.io version + comments, what's in Working since when
  myChecklists: async () => (LIVE ? call('/my-checklists') : { checklists: JSON.parse(sessionStorage.getItem('cp_dev_checklists') || '{}') }),
  // found: sizes / versions already in the ticket's Dropbox folder (auto-tick, 29 Nov 2026)
  checklist: async (itemId) => (LIVE ? call(`/items/${itemId}/checklist`) : { done: JSON.parse(sessionStorage.getItem('cp_dev_checklists') || '{}')[itemId] || [], found: Number(String(itemId).slice(-1)) % 2 ? [{ size: '9x16', v: null }, { size: '9x16', v: 1 }] : [] }),
  /** Task pictures (29 Nov 2026): ids → { thumbs: { id: { thumb, full, play, kind, source, wip } | null } } */
  thumbs: async (ids) => (LIVE ? call(`/thumbs?ids=${ids.map(encodeURIComponent).join(',')}`) : (await fx()).fixtureThumbs(ids)),
  /** My reel (29 Nov 2026): what the signed-in editor / designer delivered lately, with pictures */
  myReel: async () => (LIVE ? call('/my-reel') : (await fx()).fixtureReel()),
  /** Every cut in the task's Frame.io link, newest first (29 Nov 2026) */
  versions: async (itemId) => (LIVE ? call(`/items/${itemId}/versions`) : (await fx()).fixtureVersions(itemId)),
  /** Brand kit (29 Nov 2026): per product packshots / logos / fonts / colours + Captain's copy rules */
  brandKit: async () => (LIVE ? call('/brand-kit') : (await fx()).fixtureBrandKit()),
  saveBrandKit: async (kit) => (LIVE ? call('/brand-kit', { method: 'PUT', body: { kit } }) : (await fx()).fixtureSaveBrandKit(kit)),
  // Brand kit assets (29 Nov 2026): every file under the kit's Dropbox folders, a .zip of several, refresh, the brand book pages
  brandAssets: async () => (LIVE ? call('/brand-kit/assets') : (await bkfx()).fixtureBrandAssets()),
  brandZip: async (ids, name) => (LIVE ? call('/brand-kit/zip', { method: 'POST', body: { ids, name } }) : { url: null, count: ids.length, message: 'Demo: the .zip download works on the live site.' }),
  brandReindex: async () => (LIVE ? call('/brand-kit/reindex', { method: 'POST' }) : { started: true }),
  uploadBrandPages: async (files) => {
    if (!LIVE) return { pages: files.length };
    const fd = new FormData();
    for (const f of files) fd.append('pages', f, f.name);
    const t = localStorage.getItem('cp_auth_token');
    const res = await fetch(`${BASE}/brand-kit/pages`, { method: 'PUT', headers: t ? { Authorization: `Bearer ${t}` } : {}, body: fd });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new StudioError(data?.error || `Upload failed (${res.status})`, res.status);
    return data;
  },
  saveChecklist: async (itemId, done) => {
    if (LIVE) return call(`/items/${itemId}/checklist`, { method: 'PUT', body: { done } });
    const all = JSON.parse(sessionStorage.getItem('cp_dev_checklists') || '{}'); all[itemId] = done; sessionStorage.setItem('cp_dev_checklists', JSON.stringify(all));
    return { done };
  },
  myFrame: async () => (LIVE ? call('/my-frame') : (async () => {
    const d = (await fx()).fixtureCampaigns();
    const frame = {};
    d.items.slice(0, 12).forEach((it, i) => { frame[it.id] = { files: 2 + (i % 4), name: `Cut_v${1 + (i % 3)}.mp4`, version: 1 + (i % 3), modified: new Date(Date.now() - (i + 1) * 3.6e6).toISOString(), comments: [0, 3, 7, 1][i % 4] }; });
    return { frame };
  })()),
  nowWorking: async () => (LIVE ? call('/now-working') : (async () => {
    const d = (await fx()).fixtureCampaigns();
    const it = d.items.find(x => x.status?.category === 'in_progress');
    return { working: it ? [{ id: it.id, board: it.board, name: it.name, title: it.title || null, product: it.product?.label, since_ms: Date.now() - 83 * 60000 }] : [], now: Date.now() };
  })()),
  /** Every campaign label → its group (for the Workload stats) */
  campaignGroupMap: async () => (LIVE ? call('/campaign-groups') : (await fx()).fixtureCampaigns().campaign_groups),
  /** Campaign groups: { campaign, group|null } · { add: { name } } · { rename: { key, name } } */
  campaignGroups: async (body) => (LIVE ? call('/campaign-groups', { method: 'PUT', body }) : { ok: true, groups: null }),
  /** Hot Projects: pinned big projects with their Monday analytics */
  hotProjects: async ({ force = false } = {}) => (LIVE ? call(`/hot-projects${force ? '?force=1' : ''}`) : (await hfx()).fixtureHot()),
  hotSuggestions: async ({ q = '', requester = '' } = {}) => (LIVE
    ? call(`/hot-projects/suggestions?q=${encodeURIComponent(q)}&requester=${encodeURIComponent(requester)}`)
    : (await hfx()).fixtureHotSuggestions({ q, requester })),
  addHot: async (itemId) => (LIVE ? call('/hot-projects', { method: 'POST', body: { item_id: itemId } }) : (await hfx()).fixtureHotAdd(itemId)),
  updateHot: async (id, patch) => (LIVE ? call(`/hot-projects/${id}`, { method: 'PATCH', body: patch }) : (await hfx()).fixtureHotUpdate(id, patch)),
  orderHot: async (ids) => (LIVE ? call('/hot-projects/order', { method: 'PUT', body: { ids } }) : (await hfx()).fixtureHotOrder(ids)),
  removeHot: async (id) => (LIVE ? call(`/hot-projects/${id}`, { method: 'DELETE' }) : (await hfx()).fixtureHotRemove(id)),
  inspiration: async () => (LIVE ? call('/inspiration') : (await fx()).fixtureInspiration),
  patchItem: async (itemId, body) => (LIVE ? call(`/items/${itemId}`, { method: 'PATCH', body }) : { ok: true }),
  // The Studio assistant (26 Nov 2026): free text → which tasks change and how (the browser then saves them like a drag)
  assistant: async (body) => (LIVE ? call('/assistant', { method: 'POST', body }) : (await fx()).fixtureAssistant(body)),
  archiveItem: async (itemId) => (LIVE ? call(`/items/${itemId}/archive`, { method: 'POST', body: { confirm: true } }) : { ok: true }),
  // A task's conversation (25 Nov 2026): page by page; the first page also lists the task's files
  updates: async (itemId, page = 1) => (LIVE ? call(`/items/${itemId}/updates${page > 1 ? `?page=${page}` : ''}`) : (await fx()).fixtureUpdates(itemId, page)),
  /** Post an update or a reply (parentId), with up to 5 files → multipart when there are files */
  postUpdate: async (itemId, { text = '', mentions = [], parentId = null, files = [] } = {}) => {
    if (!LIVE) { await new Promise(r => setTimeout(r, 400)); return { id: String(Date.now()), mentioned: mentions.map(m => m.id), uploaded: files.map(f => f.name) }; }
    if (!files.length) return call(`/items/${itemId}/updates`, { method: 'POST', body: { text, mentions, parent_id: parentId } });
    const t = localStorage.getItem('cp_auth_token');
    const fd = new FormData();
    fd.append('text', text);
    fd.append('mentions', JSON.stringify(mentions));
    if (parentId) fd.append('parent_id', parentId);
    for (const f of files) fd.append('files', f, f.name || 'file');
    const res = await fetch(`${BASE}/items/${itemId}/updates`, { method: 'POST', headers: t ? { Authorization: `Bearer ${t}` } : {}, body: fd });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new StudioError(data.error || (res.status === 413 ? 'Those files are too large' : `Posting failed (${res.status})`), res.status);
    return data;
  },
  /** A delivery link on a task: kind frame | figma | dropbox | project_link; url '' clears it (25 Nov 2026) */
  setLink: async (itemId, kind, url) => (LIVE ? call(`/items/${itemId}/link`, { method: 'PATCH', body: { kind, url } }) : (await new Promise(r => setTimeout(r, 400)), { ok: true, kind, url: url || null, as_user: true })),
  likeUpdate: async (itemId, updateId, on) => (LIVE ? call(`/items/${itemId}/updates/${updateId}/like`, { method: 'POST', body: { on } }) : { ok: true, liked: on }),
  editUpdate: async (itemId, updateId, text, mentions = []) => (LIVE ? call(`/items/${itemId}/updates/${updateId}`, { method: 'PUT', body: { text, mentions } }) : { ok: true, html: `<p>${text.replace(/</g, '&lt;')}</p>` }),
  activity: async (itemId) => (LIVE ? call(`/items/${itemId}/activity`) : (await fx()).fixtureActivity(itemId)),
  /** A file for the ticket creator (multipart) → { id, name, mime, size, kind, readable } */
  uploadTicketFile: async (file) => {
    if (!LIVE) {
      await new Promise(r => setTimeout(r, 500));
      const kind = file.type.startsWith('image/') ? 'image' : /pdf/.test(file.type) ? 'pdf' : file.type.startsWith('video/') ? 'video' : /word|text/.test(file.type) ? 'text' : 'other';
      return { id: crypto.randomUUID(), name: file.name, mime: file.type, size: file.size, kind, readable: kind !== 'video' && kind !== 'other' };
    }
    const t = localStorage.getItem('cp_auth_token');
    const fd = new FormData();
    fd.append('file', file, file.name || 'pasted-image.png');
    const res = await fetch(`${BASE}/ticket/files`, { method: 'POST', headers: t ? { Authorization: `Bearer ${t}` } : {}, body: fd });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new StudioError(data.error || (res.status === 413 ? 'That file is too large' : `Upload failed (${res.status})`), res.status);
    return data;
  },
  ticketForm: async () => (LIVE ? call('/ticket-form') : (await fx()).fixtureTicketForm),
  /** The request link (a ticket without a CP login: Monday connected, or an outside partner marked as not verified) */
  ticketLink: async () => (LIVE ? call('/ticket-link') : { link: { path: '/request/dev-link-1234567890abcd', uses: 3, created_by: 'Tomer' }, can_manage: true }),
  rotateTicketLink: async () => (LIVE ? call('/ticket-link', { method: 'POST' }) : { link: { path: `/request/dev-${Date.now()}`, uses: 0, created_by: 'Tomer' } }),
  disableTicketLink: async () => (LIVE ? call('/ticket-link', { method: 'DELETE' }) : { ok: true }),
  draftTicket: async (body) => (LIVE ? call('/ticket/draft', { method: 'POST', body }) : (await new Promise(r => setTimeout(r, body?.batch ? 900 + Math.random() * 1600 : 700)), (await fx()).fixtureDraft(body))),
  /** Several tickets from one request: { mode: single | multi | ask, reply, choices, tickets: [{ ref, title, board, focus, update, files }] } */
  planTickets: async (body) => (LIVE ? call('/ticket/plan', { method: 'POST', body }) : (await new Promise(r => setTimeout(r, 450)), (await fx()).fixturePlan(body))),
  submitTicket: async (body) => (LIVE ? call('/ticket/submit', { method: 'POST', body: { ...body, confirm: true } }) : (await new Promise(r => setTimeout(r, 600)), { ok: true, id: String(Date.now()), url: 'https://monday.com', name: body?.fields?.task_name || 'Test ticket' })),
  /** Per-user dashboard layout (stored like the sidebar order) */
  getLayout: async () => {
    if (!LIVE) { try { return JSON.parse(localStorage.getItem('cp_studio_layout') || 'null'); } catch { return null; } }
    const t = localStorage.getItem('cp_auth_token');
    const r = await fetch('/api/settings/view-order/studio-dashboard', { headers: t ? { Authorization: `Bearer ${t}` } : {} });
    return r.ok ? r.json() : null;
  },
  saveLayout: async (layout) => {
    if (!LIVE) { localStorage.setItem('cp_studio_layout', JSON.stringify(layout)); return; }
    const t = localStorage.getItem('cp_auth_token');
    await fetch('/api/settings/view-order/studio-dashboard', { method: 'PUT', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify({ order: layout }) });
  },
  connections: async () => (LIVE ? call('/connections') : (await fx()).fixtureConnections),
  connectBamboo: (subdomain, apiKey) => call('/connections/bamboohr', { method: 'PUT', body: { subdomain, api_key: apiKey } }),
  disconnectBamboo: () => call('/connections/bamboohr', { method: 'DELETE' }),
  connectTmdb: (apiKey) => call('/connections/tmdb', { method: 'PUT', body: { api_key: apiKey } }),
  disconnectTmdb: () => call('/connections/tmdb', { method: 'DELETE' }),
  // Dropbox for ticket folders: returns Dropbox's sign-in URL (the browser goes there, then comes back to Connections)
  connectDropbox: (appKey, base) => call('/connections/dropbox', { method: 'POST', body: { app_key: appKey, base } }),
  disconnectDropbox: () => call('/connections/dropbox', { method: 'DELETE' }),
  /** The company's Monday app (OAuth) — one-click "Connect Monday" for everyone */
  connectMondayApp: (clientId, clientSecret) => call('/connections/monday-app', { method: 'PUT', body: { client_id: clientId, client_secret: clientSecret } }),
  disconnectMondayApp: () => call('/connections/monday-app', { method: 'DELETE' }),
};
