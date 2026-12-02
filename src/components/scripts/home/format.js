// Small formatters for the Scripts home, the on-set page and the panels.

export function relTime(value, now = Date.now()) {
  const t = Date.parse(value);
  if (!Number.isFinite(t)) return '';
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d === 1) return 'yesterday';
  if (d < 7) return `${d}d ago`;
  const date = new Date(t);
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(date.getFullYear() !== new Date(now).getFullYear() ? { year: 'numeric' } : {}) });
}

export function runtime(sec) {
  const s = Math.round(Number(sec) || 0);
  if (!s) return '';
  const m = Math.floor(s / 60);
  return m ? `${m}:${String(s % 60).padStart(2, '0')}` : `${s}s`;
}

export function minutes(min) {
  const m = Math.round(Number(min) || 0);
  if (!m) return '';
  const h = Math.floor(m / 60);
  return h ? `${h}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m}m`;
}

export function money(v) {
  const n = Number(v);
  if (v == null || !Number.isFinite(n)) return '—';
  const a = Math.abs(n);
  if (a >= 1e6) return `$${(n / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e4) return `$${Math.round(n / 1000)}k`;
  if (a >= 1e3) return `$${(n / 1000).toFixed(1)}k`;
  return `$${Math.round(n)}`;
}

export const ratio = (v) => (v == null || !Number.isFinite(Number(v)) ? '—' : Number(v).toFixed(2));
