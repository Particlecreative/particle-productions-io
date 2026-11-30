// 30 Nov 2026 — My HR in COMPANY MODE: the team has no BambooHR API keys, Tomer's company key reads for everyone — and
// each person must see only their own data. Runs the real lib/hr/personal.js against an in-memory database and a
// stand-in BambooHR that records every request.
//   cd backend && node --test test/hrCompanyMode.test.js
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-hr';

const db = require('../src/db');
const company = require('../src/lib/studio/bamboohr');
const team = require('../src/lib/hr/team');
const bamboo = require('../src/lib/hr/bamboo');
const P = require('../src/lib/hr/personal');

const YAEL = { id: '35b7d674-0000-4000-8000-000000000156', email: 'yael@particleformen.com' };
const OMRI = { id: '35b7d674-0000-4000-8000-000000000999', email: 'omri@particleformen.com' };
const DIRECTORY = [
  { id: '156', name: 'Yael Ben-Dor', email: 'yael@particleformen.com' },
  { id: '155', name: 'Tomer Lezmy', email: 'tomer@particleformen.com' },
  { id: '157', name: 'Yael Ben-Dor', email: 'other.yael@particleformen.com' },   // same name, different person
  { id: '164', name: 'Doron Schreiber', email: null },                             // only a personal e-mail in BambooHR
];
const DORON = { id: '35b7d674-0000-4000-8000-000000000164', email: 'doron.s@particleformen.com' };
const TODAY = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });

function setup() {
  const st = { users: [YAEL, OMRI], links: [], emailLinks: [], requests: [] };
  const q = async (sql, p = []) => {
    const s = String(sql).replace(/\s+/g, ' ');
    const ok = (rows = [], rowCount = rows.length) => ({ rows, rowCount });
    if (/CREATE TABLE|CREATE INDEX/.test(s)) return ok();
    if (/FROM user_bamboohr WHERE user_id = \$1/.test(s)) return ok();                       // nobody has a key of their own
    if (/FROM hr_links WHERE user_id = \$1/.test(s)) return ok(st.links.filter(l => l.user_id === p[0]));
    if (/SELECT email FROM users WHERE id::text = \$1/.test(s)) return ok(st.users.filter(u => u.id === p[0]).map(u => ({ email: u.email })));
    if (/FROM hr_email_links WHERE email = \$1/.test(s)) return ok(st.emailLinks.filter(l => l.email === p[0]));
    if (/DELETE FROM hr_email_links WHERE employee_id/.test(s)) { st.emailLinks = st.emailLinks.filter(l => !(l.employee_id === p[0] && l.email !== p[1])); return ok(); }
    if (/DELETE FROM hr_email_links WHERE email/.test(s)) { st.emailLinks = st.emailLinks.filter(l => l.email !== p[0]); return ok(); }
    if (/INSERT INTO hr_email_links/.test(s)) { st.emailLinks = st.emailLinks.filter(l => l.email !== p[0]).concat([{ email: p[0], employee_id: p[1], name: p[2], linked_by: p[3] }]); return ok(); }
    if (/SELECT id FROM users WHERE LOWER\(email\) = \$1/.test(s)) return ok(st.users.filter(u => u.email.toLowerCase() === p[0]).map(u => ({ id: u.id })));
    if (/INSERT INTO hr_links/.test(s)) {
      if (st.links.some(l => l.user_id === p[0] || l.employee_id === p[1])) return ok([], 0);
      const l = { user_id: p[0], employee_id: p[1], name: p[2], source: 'email', linked_at: new Date() };
      st.links.push(l);
      return ok([l]);
    }
    return ok();
  };
  const keep = { query: db.query, creds: company.creds, directory: team.directory, fetch: global.fetch };
  db.query = q;
  company.creds = async () => ({ subdomain: 'particle', api_key: 'company-key-of-tomer' });
  team.directory = async () => DIRECTORY;
  global.fetch = async (url) => {
    const u = new URL(String(url));
    st.requests.push(u.pathname + u.search);
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (/\/employees\/\d+$/.test(u.pathname)) return json({ id: u.pathname.split('/').pop(), firstName: 'Who', lastName: 'Ever', workEmail: 'x@y.z' });
    if (u.pathname.endsWith('/time_tracking/timesheet_entries')) {
      return json([
        { id: 1, employeeId: 156, date: TODAY, start: `${TODAY}T07:00:00+00:00`, end: null, hours: null },
        { id: 2, employeeId: 155, date: TODAY, start: `${TODAY}T06:00:00+00:00`, end: `${TODAY}T15:00:00+00:00`, hours: 9 },   // someone else's
        { id: 3, date: TODAY, start: `${TODAY}T05:00:00+00:00`, end: `${TODAY}T06:00:00+00:00`, hours: 1 },                  // no employee id
      ]);
    }
    if (u.pathname.endsWith('/time_off/requests')) return json([{ id: 7, employeeId: 156, status: { status: 'requested' }, start: TODAY, end: TODAY, type: { id: 1, name: 'Day Off' }, amount: { unit: 'days', amount: 1 } }, { id: 8, employeeId: 155, status: { status: 'approved' }, start: TODAY, end: TODAY, type: { id: 1, name: 'Day Off' }, amount: { unit: 'days', amount: 1 } }]);
    if (u.pathname.includes('/time_off/calculator')) return json([]);
    if (u.pathname.endsWith('/meta/time_off/types')) return json({ timeOffTypes: [] });
    if (u.pathname.endsWith('/time_off/whos_out/')) return json([]);
    if (u.pathname.endsWith('/employees/directory')) return json({ employees: [] });
    return json({}, 404);
  };
  bamboo.resetForTests();
  const restore = () => { db.query = keep.query; company.creds = keep.creds; team.directory = keep.directory; global.fetch = keep.fetch; bamboo.resetForTests(); };
  return { st, restore };
}

test('Each person is linked by their exact work e-mail — never by name — and gets BambooHR links for clocking and time off', async () => {
  const { st, restore } = setup();
  try {
    const s = await P.status(YAEL.id);
    assert.equal(s.connected, true);
    assert.equal(s.mode, 'company');
    assert.equal(s.employee_id, '156');                       // not 157, who has the same name
    assert.equal(s.links.clock, 'https://particle.bamboohr.com/home');
    assert.equal(s.links.request, 'https://particle.bamboohr.com/app/time_off/requests/create');
    assert.equal(s.links.time_off, 'https://particle.bamboohr.com/employees/pto/?id=156');
    assert.deepEqual(st.links.map(l => [l.user_id, l.employee_id]), [[YAEL.id, '156']]);
    const o = await P.status(OMRI.id);                          // not in BambooHR
    assert.equal(o.connected, false);
    assert.equal(o.unmatched, true);
  } finally { restore(); }
});

test('Reads name this person’s employee explicitly — never BambooHR’s "me" — and keep only their own rows', async () => {
  const { st, restore } = setup();
  try {
    const me = await P.me(YAEL.id, { force: true });
    assert.equal(me.mode, 'company');
    for (const r of st.requests) {
      assert.ok(!/\/employees\/0(\b|\?|$)/.test(r), `asked for the key's owner: ${r}`);
      assert.ok(!/myRequests/.test(r), `asked for the key's owner's requests: ${r}`);
    }
    assert.ok(st.requests.some(r => r.includes('/employees/156')));
    assert.ok(st.requests.some(r => /timesheet_entries.*employeeIds=156/.test(r)));
    assert.ok(st.requests.some(r => /time_off\/requests.*employeeId=156/.test(r)));
    assert.deepEqual(me.clock.entries_today.map(e => e.start), [`${TODAY}T07:00:00+00:00`]);   // not Tomer's 9h, not the row without an id
    assert.deepEqual(me.time_off.requests.map(r => r.id), ['7']);
    const cl = await P.clockState(YAEL.id, { force: true });
    assert.equal(cl.open, true);
    assert.equal(cl.mode, 'company');
    assert.ok(cl.links.clock);
  } finally { restore(); }
});

test('Clocking and time off happen in BambooHR: CP refuses the write and hands back the link', async () => {
  const { restore } = setup();
  try {
    for (const fn of [() => P.clockIn(YAEL.id), () => P.clockOut(YAEL.id), () => P.requestTimeOff(YAEL.id, { type_id: '1', start: TODAY, end: TODAY }), () => P.cancelTimeOff(YAEL.id, '7')]) {
      await assert.rejects(fn(), (e) => e.code === 'use_bamboo' && e.status === 409 && /bamboohr\.com/.test(e.links.clock));
    }
    // someone not in BambooHR gets nothing to read and nothing to write
    assert.deepEqual(await P.clockState(OMRI.id), { connected: false, unmatched: true });
  } finally { restore(); }
});

test('Team HR: when BambooHR refuses the whole team in one request, each person is asked separately', async () => {
  const keep = global.fetch;
  bamboo.resetForTests();
  const asked = [];
  global.fetch = async (url) => {
    const u = new URL(String(url));
    const ids = u.searchParams.get('employeeIds') || '';
    asked.push(ids);
    if (ids.includes(',')) return new Response(JSON.stringify({ message: 'no' }), { status: 403, headers: { 'content-type': 'application/json' } });
    if (ids === '2') return new Response(JSON.stringify({ message: 'not tracked' }), { status: 412, headers: { 'content-type': 'application/json' } });
    return new Response(JSON.stringify([{ id: Number(ids) * 10, employeeId: Number(ids), date: TODAY, start: `${TODAY}T07:00:00+00:00`, end: `${TODAY}T08:00:00+00:00`, hours: 1 }]), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    const rows = await team.entries({ subdomain: 'particle-test', api_key: 'k' }, TODAY, TODAY, ['1', '2', '3']);
    assert.deepEqual(rows.map(r => r.employee_id).sort(), ['1', '3']);
    assert.ok(asked.includes('1,2,3') && asked.includes('1') && asked.includes('3'));
  } finally { global.fetch = keep; bamboo.resetForTests(); }
});

test('Access: the link endpoint is admins only; the person’s own reads stay open to the creative team', () => {
  const { creativeMay } = require('../src/middleware/auth');
  assert.equal(creativeMay('GET', '/api/hr/me'), true);
  assert.equal(creativeMay('GET', '/api/hr/me/clock'), true);
  assert.equal(creativeMay('PUT', '/api/hr/team/link'), false);
  assert.equal(creativeMay('GET', '/api/hr/team/person/155'), false);
});

test('The directory merges both BambooHR addresses and the employee report — missing e-mails filled, left-out people added (30 Nov 2026)', async () => {
  const keep = global.fetch;
  bamboo.resetForTests();
  global.fetch = async (url) => {
    const u = new URL(String(url));
    const gateway = u.hostname === 'api.bamboohr.com';
    if (u.pathname.endsWith('/reports/custom')) {
      return new Response(JSON.stringify({ employees: [{ id: '4', firstName: 'Doron', lastName: 'S', workEmail: 'doron.s@x.com' }, { id: '5', firstName: 'Dan', lastName: 'L', displayName: 'Dan L', workEmail: 'dan@x.com' }, { id: '1', displayName: 'Isaac Y', workEmail: 'isaac@x.com' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    const emps = gateway
      ? [{ id: 1, displayName: 'Isaac Y', workEmail: 'isaac@x.com' }, { id: 2, displayName: 'Natalie A', workEmail: 'natalie.a@x.com' }, { id: 3, displayName: 'Omri T', workEmail: 'omri@x.com' }, { id: 4, displayName: 'Doron S', workEmail: null }]
      : [{ id: 1, displayName: 'Isaac Y', workEmail: 'isaac@x.com' }];
    return new Response(JSON.stringify({ employees: emps }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    const d = await team.directory({ subdomain: 'particle-dir-test', api_key: 'k' });
    // Doron's missing work e-mail is filled from the employee report; Dan (not in the directory) is added
    assert.deepEqual(d.map(e => e.email).sort(), ['dan@x.com', 'doron.s@x.com', 'isaac@x.com', 'natalie.a@x.com', 'omri@x.com']);
    assert.equal(d.find(e => e.email === 'doron.s@x.com').id, '4');
  } finally { global.fetch = keep; bamboo.resetForTests(); }
});

test('An admin connects a BambooHR employee to a CP e-mail before the person joins — the link applies when they do (Doron, 30 Nov 2026)', async () => {
  const { st, restore } = setup();
  try {
    const r = await P.setEmailLink(' Doron.S@ParticleForMen.com ', '164', 'Tomer');
    assert.deepEqual(r, { email: 'doron.s@particleformen.com', linked: true, employee_id: '164', name: 'Doron Schreiber', applied_to_user: false });
    st.users.push(DORON);                                          // he opens his invite and joins
    const s = await P.status(DORON.id);
    assert.equal(s.connected, true);
    assert.equal(s.mode, 'company');
    assert.equal(s.employee_id, '164');
    assert.deepEqual(st.links.map(l => [l.user_id, l.employee_id]), [[DORON.id, '164']]);
    await assert.rejects(P.setEmailLink('not-an-email', '164'), (e) => e.status === 400);
    await assert.rejects(P.setEmailLink('x@particleformen.com', '999'), (e) => e.status === 404 && e.code === 'no_employee');
    await assert.rejects(P.setEmailLink('x@particleformen.com', 'abc'), (e) => e.status === 400);
  } finally { restore(); }
});
