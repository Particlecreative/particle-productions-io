import { createContext, useContext, useState, useEffect } from 'react';
import { SAMPLE_USERS } from '../lib/mockData';
import { api, apiGet } from '../lib/apiClient';

const AuthContext = createContext(null);
const TOKEN_KEY  = 'cp_auth_token';
const IS_DEV     = import.meta.env.DEV;

export function AuthProvider({ children }) {
  const [user,    setUser]    = useState(null);
  const [loading, setLoading] = useState(true);

  // ── Restore session on mount ───────────────────────────────
  useEffect(() => {
    if (IS_DEV) {
      // Dev: restore from sessionStorage (no token expiry)
      try {
        const stored = sessionStorage.getItem('cp_user');
        if (stored) setUser(JSON.parse(stored));
      } catch {}
      setLoading(false);
      return;
    }
    // Prod: validate JWT with backend
    // Skip auth check on public pages (signing, forms)
    const publicPaths = ['/sign/', '/supplier-form/', '/cc-payment/', '/script/', '/weekly/', '/creative-report/', '/finance-view', '/request/', '/join/'];
    const isPublicPage = publicPaths.some(p => window.location.pathname.startsWith(p));
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token || isPublicPage) { setLoading(false); return; }
    // Quick client-side expiry check — avoid round-trip for obviously stale tokens
    try {
      const payload = JSON.parse(atob(token.split('.')[1]));
      if (payload.exp && payload.exp * 1000 < Date.now()) {
        localStorage.removeItem(TOKEN_KEY);
        setLoading(false);
        return;
      }
    } catch {} // malformed token — let server validate below
    apiGet('/auth/me')
      .then(u => { if (u) setUser(u); })
      .catch(() => { localStorage.removeItem(TOKEN_KEY); })
      .finally(() => setLoading(false));
  }, []);

  // ── Login ──────────────────────────────────────────────────
  async function login(email, password) {
    if (IS_DEV) {
      const found = SAMPLE_USERS.find(u => u.email.toLowerCase() === email.toLowerCase());
      const match = found
        ?? (email === 'admin@demo.com'
            ? { id: 'u-admin', email, name: 'Admin User', role: 'Admin', brand: 'particle', brand_ids: ['particle', 'blurr'], active: true, super_admin: true }
            // local preview only: the creative team's CP with sample data (any password)
            : email.toLowerCase() === 'creative@demo.com'
              ? { id: 'dev-creative', email, name: 'Itai Cohen', role: 'Creative', brand_id: 'particle', brand: 'particle', brand_ids: ['particle'], active: true }
              // local preview only: the Growth team's panel (Growth Studio) with sample data (any password)
              : email.toLowerCase() === 'growth@demo.com'
                ? { id: 'dev-growth', email, name: 'Noa Peretz', role: 'Growth', brand_id: 'particle', brand: 'particle', brand_ids: ['particle'], active: true }
                : null);
      if (match) {
        setUser(match);
        sessionStorage.setItem('cp_user', JSON.stringify(match));
        return { success: true, user: match };
      }
      return { success: false, error: 'Invalid credentials. Try omer@particleformen.com or admin@demo.com' };
    }
    try {
      // Direct call: apiClient treats every 401 as "session expired" and returns nothing — here a 401 is a wrong
      // password (or an invite not finished yet), and its message is what the person needs to see (29 Nov 2026)
      const res = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.token) {
        const msg = data?.error || (res.status === 429 ? 'Too many tries — wait a few minutes and try again' : res.status >= 502 ? 'The server is updating — try again in a moment' : 'Wrong e-mail or password');
        return { success: false, error: msg, code: data?.code || null };
      }
      localStorage.setItem(TOKEN_KEY, data.token);
      setUser(data.user);
      return { success: true, user: data.user };
    } catch (err) {
      return { success: false, error: 'Couldn’t reach CP — check your connection and try again' };
    }
  }

  // ── A session handed over by the server (an accepted invite, 29 Nov 2026) ──
  function adoptSession(token, nextUser) {
    if (IS_DEV) sessionStorage.setItem('cp_user', JSON.stringify(nextUser));
    else localStorage.setItem(TOKEN_KEY, token);
    setUser(nextUser);
  }

  // ── Logout ─────────────────────────────────────────────────
  function logout() {
    setUser(null);
    if (IS_DEV) {
      sessionStorage.removeItem('cp_user');
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
  }

  // ── Change password ────────────────────────────────────────
  async function resetPassword(email, newPassword) {
    if (IS_DEV) return { success: true }; // no-op in dev
    try {
      await api('/auth/change-password', { method: 'POST', body: { new_password: newPassword } });
      return { success: true };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  // ── Role helpers ───────────────────────────────────────────
  const effectiveRole = user?.role ?? 'Viewer';
  const isAdmin       = effectiveRole === 'Admin';
  const isEditor      = effectiveRole === 'Editor' || isAdmin;
  const isViewer      = !!user;
  const isAccounting  = effectiveRole === 'Accounting';
  const isStudio      = effectiveRole === 'Studio';
  const isGrowth      = effectiveRole === 'Growth';   // Growth team: the Growth Studio only (17 Nov 2026)
  const isCreative    = effectiveRole === 'Creative'; // Creative team — editors & designers: their own CP (25 Nov 2026)
  const isBrand       = effectiveRole === 'Brand';    // brand partners — other brands ordering from the studio (2 Dec 2026)

  return (
    <AuthContext.Provider value={{
      user,
      loading,
      login,
      adoptSession,
      logout,
      resetPassword,
      isAdmin,
      isEditor,
      isViewer,
      isAccounting,
      isStudio,
      isGrowth,
      isCreative,
      isBrand,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
