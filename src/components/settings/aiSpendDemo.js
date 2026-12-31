// Made-up numbers and people for the local preview of AI spend.
const NOW = '2026-12';
const wave = (n, base) => Array.from({ length: n }, (_, i) => ((i + 2) % 7 > 4 ? 0.1 : 1) * base * (0.6 + ((i * 7) % 9) / 9));
const days = (month, base) => wave(new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate(), base).map((v, i) => ({ day: `${month}-${String(i + 1).padStart(2, '0')}`, v }));
const f = (id, label, usd, calls) => ({ id, label, usd, calls });
let limit = { usd: null, set_by: null, set_at: null };

export function demoSpend(month, usd) {
  const demo = new URLSearchParams(window.location.search).get('demo');
  if (usd !== undefined) limit = { usd, set_by: 'Admin User', set_at: new Date().toISOString() };
  else if (limit.usd == null && (demo === 'limit' || demo === 'full')) limit = { usd: demo === 'full' ? 120 : 200, set_by: 'Admin User', set_at: '2026-12-31T10:00:00Z' };
  const m = month || NOW;
  const k = m === NOW ? 1 : 0.7;
  const areas = [
    { id: 'medium', label: 'Medium', usd: 90 * k, calls: 640, features: [f('medium.brief', 'Writing briefs', 78 * k, 210), f('medium.score', 'Scoring briefs', 11 * k, 420), f('medium.market', 'Market Watch', 1 * k, 10)] },
    { id: 'captain', label: 'Captain Caption', usd: 38 * k, calls: 900, features: [f('captain.design', 'Checking designs', 27 * k, 700), f('captain.video', 'Checking videos', 11 * k, 200)] },
    { id: 'scripts', label: 'Scripts', usd: 6.4 * k, calls: 70, features: [f('scripts.image', 'Storyboard pictures', 5 * k, 38), f('scripts.voice', 'Voice-over', 1.4 * k, 32)] },
    { id: 'studio', label: 'Studio', usd: 0.62 * k, calls: 1, features: [f('studio.assistant', 'The Studio assistant', 0.62 * k, 1)] },
  ];
  const sum = areas.reduce((s, a) => s + a.usd, 0);
  const shape = days(m, 1); const all = shape.reduce((s, d) => s + d.v, 0);
  return {
    month: m, now: NOW, usd: sum, pace: null, months: [{ month: NOW, usd: 135.02 }, { month: '2026-11', usd: 94.51 }], days: shape.map(d => ({ day: d.day, usd: (d.v / all) * sum })), areas,
    services: [{ service: 'claude', usd: 117 * k, calls: 1200 }, { service: 'gemini', usd: 11 * k, calls: 200 }, { service: 'higgsfield', usd: 5 * k, calls: 38 }, { service: 'elevenlabs', usd: 1.4 * k, calls: 32 }],
    limit, since: '2026-12-31T09:00:00Z', credit_usd: 0.065,
  };
}

export const demoTeam = (month) => ({
  month, at: '2026-12-31T13:00:00Z', credits: 212400, generations: 24110, left: month === NOW ? 4200 : null, plan: month === NOW ? 200000 : null, days: days(month, 9000).map(d => ({ day: d.day, credits: d.v })),
  models: [['Video model A', 98000], ['Video model B', 41000], ['Picture model A', 22000], ['Picture model B', 9400], ['Video model C', 8800]].map(([name, credits]) => ({ name, credits })),
  people: [['Sample Editor', 71000], ['Sample Designer', 42000], ['Another Editor', 33000], ['Another Designer', 21000], ['Fifth Person', 12000]].map(([name, credits], i) => ({ name, credits, email: `p${i}@demo.com`, generations: 900 })),
});
