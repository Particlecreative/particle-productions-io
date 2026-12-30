/**
 * Team invites (29 Nov 2026): admins make personal join links; the person opens theirs, chooses a password and is in.
 * The join calls are public (the link is the permission), so they don't go through apiClient (no token, no 401 redirect).
 * Local dev without the API keeps invites in sessionStorage so the whole flow can be tried on a laptop.
 */
import { api, apiGet, apiPost } from './apiClient';
import { devStep } from './twofaService';

const LIVE = !import.meta.env.DEV || import.meta.env.VITE_ME_LIVE === '1';

// ── local stand-ins ──
const DEV_KEY = 'cp_dev_invites';
const devList = () => { try { return JSON.parse(sessionStorage.getItem(DEV_KEY) || '[]'); } catch { return []; } };
const devSave = (l) => { try { sessionStorage.setItem(DEV_KEY, JSON.stringify(l)); } catch { /* ignore */ } };
const guess = (email) => (email.split('@')[0] || '').split(/[._-]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
const devToken = (email) => `dev-${btoa(email).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')}`;
const devUrl = (email) => `${window.location.origin}/join/${devToken(email)}`;
export const DEV_ONB = 'cp_dev_onb';

async function publicCall(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api${path}`, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data?.error || (res.status === 429 ? 'Too many tries — wait a few minutes' : `Something went wrong (${res.status})`)), { status: res.status, code: data?.code });
  return data;
}

export const inviteApi = {
  /** Admin: every invite and where the person is. */
  list: async () => {
    if (LIVE) return (await apiGet('/users/invites')).invites;
    return devList();
  },
  /** Admin: invite e-mails → their personal links. */
  /** extra: { brand_ids, studio_brands, hr_off } — a growth manager's brands, and no BambooHR (2 Dec 2026) */
  create: async (emails, role = 'Creative', extra = {}) => {
    if (LIVE) return (await apiPost('/users/invites', { emails, role, ...extra })).invites;
    const all = devList();
    const out = [];
    for (const raw of emails) {
      const email = String(raw).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { out.push({ email, status: 'invalid' }); continue; }
      let inv = all.find(i => i.email === email && i.status !== 'joined');
      if (!inv) {
        inv = { id: Date.now() + all.length, email, role, status: 'sent', url: devUrl(email), invited_by: 'Demo Admin', created_at: new Date().toISOString(),
          expires_at: new Date(Date.now() + 14 * 86400000).toISOString(), name: guess(email), monday: false, bamboo: false, bamboo_skipped: false, last_seen: null, actions: 0 };
        all.unshift(inv);
      }
      out.push(inv);
    }
    devSave(all);
    return out;
  },
  renew: async (id) => (LIVE ? apiPost(`/users/invites/${id}/renew`, {}) : devList().find(i => i.id === id)),
  revoke: async (id) => {
    if (LIVE) return api(`/users/invites/${id}`, { method: 'DELETE' });
    devSave(devList().filter(i => i.id !== id));
    return { ok: true };
  },
  /** The join page: who the link is for. */
  peek: async (token) => {
    if (LIVE) return publicCall(`/auth/invite/${encodeURIComponent(token)}`);
    const inv = devList().find(i => devToken(i.email) === token);
    if (!inv) return token === 'demo' ? { status: 'opened', email: 'yael@particleformen.com', name: 'Yael', role: 'Creative', invited_by: 'Tomer' } : { status: 'invalid' };
    return { status: inv.status === 'joined' ? 'joined' : 'opened', email: inv.email, name: inv.name, role: inv.role, invited_by: inv.invited_by };
  },
  /** Name + password → the Google Authenticator setup ({ twofa: 'setup', … }), or { token, user } when that's off. */
  accept: async (token, { name, password }) => {
    if (LIVE) return publicCall(`/auth/invite/${encodeURIComponent(token)}/accept`, { method: 'POST', body: { name, password } });
    if (String(password).length < 8) throw new Error('Choose a password of at least 8 characters');
    const all = devList();
    const inv = all.find(i => devToken(i.email) === token) || (token === 'demo' ? { email: 'yael@particleformen.com', role: 'Creative' } : null);
    if (!inv) throw new Error('This invite link isn’t valid — ask for a new one');
    const user = { id: `dev-inv-${Date.now()}`, email: inv.email, name: name.trim(), role: inv.role || 'Creative', brand_id: 'particle', brand: 'particle', brand_ids: ['particle'], active: true };
    if (inv.id) { inv.status = 'joined'; inv.joined_at = new Date().toISOString(); inv.user_id = user.id; inv.name = user.name; devSave(all); }
    try { sessionStorage.setItem(DEV_ONB, JSON.stringify({ monday: false, bamboo: false, bamboo_skipped: false })); } catch { /* ignore */ }
    return devStep(user.email, 'setup', user);
  },
};
