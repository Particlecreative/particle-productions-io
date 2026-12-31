// Connection health (31 Dec 2026): one failed try is never an alert, one real problem is exactly one alert, and "works again" follows.
const { test } = require('node:test');
const assert = require('node:assert/strict');
process.env.DATABASE_URL ||= 'postgres://x:x@127.0.0.1:1/none';
const { CHECKS, GROUPS, reason, tidy, figmaLeft } = require('../src/lib/health/checks');
const H = require('../src/lib/health');

const MIN = 60000;
const T0 = Date.UTC(2027, 0, 5, 8);
const run = (answers, prev = null) => {   // [[minute, answer], …] → what was told, and the last row
  const told = []; const incidents = [];
  for (const [m, a] of answers) { const r = H.step(prev, a, T0 + m * MIN); prev = r.row; if (r.tell) told.push(`${m}:${r.tell}`); if (r.incident) incidents.push(r.incident); }
  return { told, row: prev, incidents };
};
const OK = { state: 'ok' }; const NO = { state: 'down', kind: 'refused', error: '401' }; const GONE = { state: 'down', kind: 'unreachable', error: 'timeout' };

test('a refused sign-in alerts on the second look, once; and once when it works again', () => {
  const r = run([[0, OK], [5, NO], [10, NO], [20, NO], [30, NO], [40, OK], [45, OK]]);
  assert.deepEqual(r.told, ['10:down', '40:back']); assert.deepEqual(r.incidents, ['open', 'close']); assert.equal(r.row.state, 'ok');
});
test('no answer has to last a quarter of an hour; a hiccup says nothing and shows as "checking again"', () => {
  assert.deepEqual(run([[0, OK], [5, GONE], [10, GONE], [15, OK]]).told, []);
  const mid = run([[0, OK], [5, GONE]]).row;
  assert.equal(mid.state, 'ok'); assert.ok(mid.failing_since);
  assert.deepEqual(run([[0, OK], [5, GONE], [10, GONE], [15, GONE], [20, GONE]]).told, ['20:down']);
});
test('down since the first failed try, not since the alert; a reminder once a day', () => {
  const r = run([[0, OK], [5, NO], [10, NO], [1449, NO], [1460, NO], [1470, NO]]);
  assert.equal(new Date(r.row.since).getTime(), T0 + 5 * MIN); assert.deepEqual(r.told, ['10:down', '1460:still']);
});
test('a warning is told once, a quiet one never; back but low says "works again" first', () => {
  const LOW = { state: 'warn', says: 'Only 140 credits left' };
  assert.deepEqual(run([[0, OK], [60, LOW], [120, LOW], [180, OK], [240, LOW]]).told, ['60:warn', '240:warn']);
  assert.deepEqual(run([[0, OK], [60, { ...LOW, quiet: true }]]).told, []);
  assert.deepEqual(run([[0, NO], [5, NO], [10, LOW], [15, LOW], [20, LOW]]).told, ['5:down', '10:back', '15:warn']);
});
test('broken from the very first look still alerts', () => assert.deepEqual(run([[0, NO], [5, NO]]).told, ['5:down']));

test('when to look again: at its own pace, sooner while something fails', () => {
  const c = { every: 30 }; const at = (m) => new Date(T0 - m * MIN).toISOString();
  assert.equal(H.due(c, null, T0), true);
  assert.equal(H.due(c, { state: 'ok', checked_at: at(20) }, T0), false); assert.equal(H.due(c, { state: 'ok', checked_at: at(30) }, T0), true);
  assert.equal(H.due(c, { state: 'ok', failing_since: at(5), checked_at: at(5) }, T0), true);
  assert.equal(H.due(c, { state: 'down', failing_since: at(60), checked_at: at(5) }, T0), false);
});

test('the reason comes from the service’s own words', () => {
  for (const [e, want] of [
    [{ status: 401, message: 'Unauthorized' }, 'refused'], [new Error('invalid_grant'), 'refused'], [new Error('AFTERLIFE 401'), 'refused'], [new Error('AFTERLIFE 503'), 'unreachable'],
    [{ status: 400, message: 'Your credit balance is too low to access the Anthropic API' }, 'credit'], [{ status: 429, message: 'You exceeded your current quota, please check your plan and billing details' }, 'credit'],
    [{ status: 429, message: 'Slow down' }, 'unreachable'], [new Error('fetch failed'), 'unreachable'], [new Error('something odd'), 'unreachable'], [{ kind: 'refused', message: 'x' }, 'refused'],
  ]) assert.equal(reason(e), want, e.message);
});
test('nothing secret in the technical message', () => {
  const long = 'q7'.repeat(20);
  const t = tidy(new Error(`GET https://x.io/a?key=abc123&b=1 failed with Bearer abc.def, sk-demo-12 and ${long}`));
  assert.ok(!/abc123|abc\.def|sk-demo|q7q7/.test(t), t); assert.match(t, /failed with/);
});
test('Figma keys: fine, then a warning two weeks before the 90 days are over', () => {
  const day = 86400000;
  assert.equal(figmaLeft(T0 - 50 * day, T0).state, 'ok'); assert.equal(figmaLeft(T0 - 80 * day, T0).state, 'warn');
});

test('the message says what stopped, what it affects and what to do', () => {
  const check = { name: 'Frame.io', what: 'Videos in Studio', needs: 'Connect Frame.io again.' };
  const since = new Date(T0 - 40 * MIN).toISOString();
  assert.equal(H.message([{ check, tell: 'down', row: { kind: 'refused' } }], T0), '⚠️ Frame.io stopped working. It affects: Videos in Studio. Connect Frame.io again.');
  assert.match(H.message([{ check, tell: 'down', row: { kind: 'unreachable' } }], T0), /usually passes by itself/);
  assert.match(H.message([{ check, tell: 'down', row: { kind: 'credit' } }], T0), /credit is used up/);
  assert.equal(H.message([{ check, tell: 'back', row: {}, prev: { since } }], T0), '✅ Frame.io works again. It was down for 40 minutes.');
});

test('every check is complete: a name, what it’s for, a group, and what to do when it’s refused', () => {
  const groups = new Set(GROUPS.map(g => g.id));
  assert.equal(new Set(CHECKS.map(c => c.id)).size, CHECKS.length);
  for (const c of CHECKS) { assert.ok(c.name && c.what && groups.has(c.group) && c.every >= 5 && typeof c.run === 'function', c.id); assert.ok(c.needs || ['fx', 'mail_out'].includes(c.id), c.id); }
});
test('the checks only read: nothing on any service is changed', () => {
  const src = require('fs').readFileSync(require.resolve('../src/lib/health/checks'), 'utf8');
  assert.ok(!/mutation|chat\.postMessage|messages\.send|files\.(create|update|delete)|\b(INSERT|UPDATE|DELETE)\b/.test(src));
});
