/**
 * Two-step login calls (30 Dec 2026). verify / setup are part of signing in, so they carry the ticket from /auth/login and
 * don't go through apiClient (no session yet, and a 401 here is a wrong code, not an expired login).
 * Local preview has no API: 123456 is the right code there (sign in as setup@demo.com or code@demo.com).
 */
import { apiGet, apiPost } from './apiClient';

const LIVE = !import.meta.env.DEV || import.meta.env.VITE_ME_LIVE === '1';

async function call(path, body) {
  let res;
  try { res = await fetch(`/api/auth/2fa/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
  catch { throw new Error('Couldn’t reach CP. Check your connection and try again'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data?.error || (res.status >= 502 ? 'CP is updating. Try again in a moment' : 'Something went wrong. Try again')), { status: res.status, code: data?.code });
  return data;
}

// ── local stand-ins ──
const DEV_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
let devPerson = null;   // an invited person in the local preview
const devUser = (email) => devPerson || ({ id: 'u-admin', email, name: 'Admin User', role: 'Admin', brand: 'particle', brand_ids: ['particle', 'blurr'], active: true, super_admin: true });
export const devStep = (email, kind, person = null) => { devPerson = person; return { twofa: kind, ticket: email, email, ...(kind === 'setup' ? { secret: DEV_SECRET, otpauth: `otpauth://totp/Particle%20CP:${encodeURIComponent(email)}?secret=${DEV_SECRET}&issuer=Particle%20CP&algorithm=SHA1&digits=6&period=30` } : {}) }; };
const devCheck = (code, right) => { if (code !== right) throw Object.assign(new Error('That code doesn’t match. Type the newest one from the app'), { code: 'wrong_code' }); };

export const twofaApi = {
  /** { ticket, code, recovery?, new_phone? } → { token, user } — or the setup step again, for a new phone. */
  verify: async (b) => {
    if (LIVE) return call('verify', b);
    devCheck(b.code, b.recovery ? 'DEMO-DEMO-DE' : '123456');
    return b.new_phone ? devStep(b.ticket, 'setup', devPerson) : { token: 'dev', user: devUser(b.ticket) };
  },
  /** { ticket, code } → { token, user, recovery_codes } */
  setup: async (b) => {
    if (LIVE) return call('setup', b);
    devCheck(b.code, '123456');
    return { token: 'dev', user: devUser(b.ticket), recovery_codes: Array.from({ length: 10 }, (_, i) => `DEM${'ABCDEFGHJK'[i]}-DEMO-DE`) };
  },
  /** Admins: { mode, users: [{ user_id, since, recovery_left }] } */
  users: async () => (LIVE ? apiGet('/auth/2fa/users') : { mode: 'everyone', users: [{ user_id: 'u-admin', since: new Date().toISOString(), recovery_left: 10 }] }),
  reset: async (userId) => (LIVE ? apiPost(`/auth/2fa/reset/${encodeURIComponent(userId)}`, {}) : { success: true }),
};
