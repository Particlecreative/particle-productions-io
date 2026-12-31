// Approve timesheets (31 Dec 2026): what's weird about a day, the month against full time, who may approve, and the
// approval itself. BambooHR and the database are stand-ins; the people are made up.
//   cd backend && node --test test/timesheets.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-hr';

const db = require('../src/db');
const company = require('../src/lib/studio/bamboohr');
const team = require('../src/lib/hr/team');
const bamboo = require('../src/lib/hr/bamboo');
const S = require('../src/lib/hr/timesheets');
const R = require('../src/lib/hr/reminders');
const { creativeMay, growthMay } = require('../src/middleware/auth');

const BOSS = { id: 'u-boss', name: 'Bo Sample' };
const OTHER_ADMIN = { id: 'u-admin2', name: 'Ada Example' };
const day = (o) => ({ date: '2026-11-10', workday: true, hours: 9, tasks: [], moves: [], ...o });
const kinds = (d, o) => S.flagsFor(d, { today: '2026-12-01', ...o }).map(f => f.kind);

test('weird days: much more, much less, nothing at all, no clock-out, weekend, a day off with hours', () => {
  assert.deepEqual(kinds(day({ hours: 9.5 })), []);
  assert.deepEqual(kinds(day({ hours: 7.2 })), []);
  assert.deepEqual(kinds(day({ hours: 12 })), ['long']);
  assert.deepEqual(kinds(day({ hours: 5 })), ['short']);
  assert.deepEqual(kinds(day({ hours: 0 })), ['missing']);
  assert.deepEqual(kinds(day({ hours: 8, no_out: true })), ['no_out']);
  assert.deepEqual(kinds(day({ hours: 3, workday: false })), ['weekend']);
  assert.deepEqual(kinds(day({ hours: 0, workday: false })), []);
  assert.deepEqual(kinds(day({ hours: 0, holiday: 'Passover' })), []);
  assert.deepEqual(kinds(day({ hours: 0 }), { share: 1 }), []);                       // vacation / sick: fine
  assert.deepEqual(kinds(day({ hours: 6 }), { share: 1 }), ['off_worked']);
  assert.deepEqual(kinds(day({ hours: 4.5 }), { share: 0.5 }), []);                   // half a day off + half a day of work
  assert.deepEqual(kinds(day({ hours: 0 }), { share: 0.5 }), ['missing']);
  assert.deepEqual(kinds(day({ hours: 2, date: '2026-12-01' })), []);                 // today isn't over
  assert.deepEqual(kinds(day({ hours: 9 }), { hasBoard: true }), ['no_ticket']);
  assert.deepEqual(kinds(day({ hours: 9, tasks: [{ ms: 3.6e6 }] }), { hasBoard: true }), []);
  assert.deepEqual(kinds(day({ hours: 9, moves: [{}] }), { hasBoard: true }), []);
  assert.deepEqual(kinds(day({ hours: 6 }), { dayHours: 6 }), []);                    // part time
});

test('how much of a day the time off takes: whole, half, or hours', () => {
  assert.equal(S.offShare(null, '2026-11-10', 9), 0);
  assert.equal(S.offShare({ dates: null }, '2026-11-10', 9), 1);
  assert.equal(S.offShare({ unit: 'days', dates: { '2026-11-10': 0.5 } }, '2026-11-10', 9), 0.5);
  assert.equal(S.offShare({ unit: 'hours', dates: { '2026-11-10': 4.5 } }, '2026-11-10', 9), 0.5);
  assert.equal(S.offShare({ unit: 'days', dates: { '2026-11-09': 1 } }, '2026-11-10', 9), 0);
});

test('full time: time off counts, holidays don’t ask for hours, a running month is judged on finished days', () => {
  const days = [day({ date: '2026-11-08', hours: 9 }), day({ date: '2026-11-09', hours: 0, off_share: 1 }), day({ date: '2026-11-10', hours: 8.5 }),
    day({ date: '2026-11-11', hours: 0, holiday: 'X' }), day({ date: '2026-11-13', workday: false, hours: 0 }), day({ date: '2026-11-12', hours: 0 })];
  const running = S.monthSum(days, { today: '2026-11-12' });
  assert.equal(running.target, 33.4); assert.equal(running.counted, 26.1); assert.equal(running.gap_so_far, 0.3); assert.equal(running.full_time, 'ok'); assert.equal(running.left, 7.3);
  const over = S.monthSum(days, { today: '2026-12-01' });
  assert.equal(over.gap_so_far, -7.3); assert.equal(over.full_time, 'under');
});

test('a full day is 8.6h Sunday to Wednesday and 7.6h on Thursday: 42h a week, 182h in an average month (Tomer, 31 Dec 2026)', () => {
  const P = require('../src/lib/hr/personal');
  assert.deepEqual(['2026-11-08', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-14'].map(d => P.hoursOn(d)), [8.6, 8.6, 7.6, 0, 0]);   // Sun, Wed, Thu, Fri, Sat
  assert.equal(P.hoursOn('2026-11-12', 6), 6); assert.equal(P.hoursOn('2026-11-13', 6), 0);                                      // part time: the same every day
  const week = ['08', '09', '10', '11', '12'].map(n => day({ date: `2026-11-${n}`, hours: 9 }));
  const s = S.monthSum(week, { today: '2026-12-01' });
  assert.equal(s.target, 42); assert.equal(s.target_so_far, 42); assert.equal(s.gap_so_far, 3);
  assert.equal(Math.round((s.target * 52) / 12), 182);
  // December 2026 asks for its own workdays: 18 × 8.6 + 5 × 7.6
  const dec = Array.from({ length: 31 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`).map(date => day({ date, workday: P.hoursOn(date) > 0, hours: 0 }));
  assert.equal(S.monthSum(dec, { today: '2027-01-01' }).target, 192.8);
  // a whole week off is a whole week: never short, never over
  const off = S.monthSum(week.map(d => ({ ...d, hours: 0, off_share: 1 })), { today: '2026-12-01' });
  assert.equal(off.off_so_far, 42); assert.equal(off.gap_so_far, 0);
  assert.equal(S.monthSum(week, { today: '2026-12-01', own: 6 }).target, 30);
  assert.deepEqual(kinds(day({ date: '2026-11-12', hours: 6.2 })), []);        // 1h 24m less on a Thursday: fine
  assert.deepEqual(kinds(day({ date: '2026-11-11', hours: 6.2 })), ['short']);
});

test('the browser asks for the same hours as the server', () => {
  const P = require('../src/lib/hr/personal');
  const src = require('fs').readFileSync(require('path').join(__dirname, '../../src/lib/hrService.js'), 'utf8');
  assert.equal(Number(src.match(/EXPECTED_DAY_HOURS = ([\d.]+);/)[1]), P.EXPECTED_DAY_HOURS);
  assert.equal(Number(src.match(/EXPECTED_THU_HOURS = ([\d.]+);/)[1]), P.EXPECTED_THU_HOURS);
});

test('“It’s fine” stops counting when the hours change afterwards', () => {
  assert.equal(S.checkHolds({ hours: '5.00' }, { hours: 5 }), true);
  assert.equal(S.checkHolds({ hours: '5.00' }, { hours: 7 }), false);
  assert.equal(S.checkHolds(undefined, { hours: 5 }), false);
});

// ── a stand-in BambooHR + database ──────────────────────────────────────────
function setup({ today, offFails = false } = {}) {
  const st = { posts: [], notes: [], asks: [], checks: [], lostAnswer: false,
    sheets: [
      { id: 1, employeeId: 201, startDate: '2026-11-01', endDate: '2026-11-30', status: 'PENDING_APPROVAL', totalHours: 180, approvedAt: null, hoursLastChangedAt: '2026-11-30T16:00:00Z' },
      { id: 2, employeeId: 202, startDate: '2026-11-01', endDate: '2026-11-30', status: 'APPROVED', totalHours: 180, approvedAt: '2026-12-02T07:00:00Z', hoursLastChangedAt: '2026-12-03T07:00:00Z' },
      { id: 3, employeeId: 300, startDate: '2026-11-01', endDate: '2026-11-30', status: 'PENDING_APPROVAL', totalHours: 180, approvedAt: null, hoursLastChangedAt: '2026-11-30T16:00:00Z' },   // someone else's team
      { id: 4, employeeId: 201, startDate: '2026-12-01', endDate: '2026-12-31', status: 'OPEN', totalHours: 9, approvedAt: null, hoursLastChangedAt: '2026-12-01T16:00:00Z' },
    ] };
  const links = { 'u-boss': '200', 'u-admin2': '250', 'u-dana': '201' };
  const keep = { query: db.query, creds: company.creds, directory: team.directory, connections: team.connections, fetch: global.fetch };
  db.query = async (sql, p = []) => {
    const s = String(sql).replace(/\s+/g, ' ');
    if (/FROM user_bamboohr WHERE user_id::text = \$1/.test(s)) return { rows: links[p[0]] ? [{ employee_id: links[p[0]] }] : [] };
    if (/INSERT INTO hr_timesheet_checks/.test(s)) { st.checks.push({ employee_id: p[0], date: p[1], hours: p[2], note: p[3], checked_by: p[4] }); return { rows: [] }; }
    if (/FROM hr_timesheet_checks/.test(s)) return { rows: st.checks };
    if (/INSERT INTO hr_timesheet_asks/.test(s)) st.asks.push(p);
    return { rows: [] };
  };
  company.creds = async () => ({ subdomain: 'demo', api_key: 'k' });
  team.directory = async () => [{ id: '201', name: 'Dana Demo' }, { id: '202', name: 'Ori Sample' }, { id: '300', name: 'Not Mine' }];
  team.connections = async () => Object.entries(links).map(([id, e]) => ({ id, name: id, email: `${id}@example.com`, hr: { connected: true, employee_id: e } }));
  global.fetch = async (url, opt = {}) => {
    const u = new URL(String(url));
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (u.pathname.endsWith('/employees/0')) return json({ id: '200' });
    if (u.pathname.endsWith('/reports/custom')) return json({ employees: [{ id: '201', supervisorEId: '200' }, { id: '202', supervisorEId: '200' }, { id: '300', supervisorEId: '250' }] });
    if (u.pathname.endsWith('/timesheet-approvals')) {
      const b = JSON.parse(opt.body); st.posts.push(b);
      const t = st.sheets.find(x => x.id === b.timesheetId); t.status = 'APPROVED';
      return st.lostAnswer ? json({ message: 'boom' }, 500) : json(t);
    }
    const one = u.pathname.match(/\/time-tracking\/timesheets\/(\d+)$/);
    if (one) return json(st.sheets.find(x => x.id === Number(one[1])) || {}, st.sheets.some(x => x.id === Number(one[1])) ? 200 : 404);
    if (u.pathname.endsWith('/time-tracking/timesheets')) return json({ data: st.sheets, meta: { totalPages: 1 } });
    if (u.pathname.endsWith('/time_tracking/timesheet_entries')) return json([
      { id: 1, employeeId: 201, date: '2026-11-02', start: '2026-11-02T07:00:00Z', end: '2026-11-02T16:00:00Z', hours: 9 },
      { id: 2, employeeId: 201, date: '2026-11-03', start: '2026-11-03T06:00:00Z', end: '2026-11-03T19:00:00Z', hours: 13 },
      { id: 3, employeeId: 300, date: '2026-11-03', start: '2026-11-03T06:00:00Z', end: '2026-11-03T19:00:00Z', hours: 13 },
    ]);
    if (u.pathname.endsWith('/time_off/requests')) return offFails ? json({}, 500) : json([{ id: 9, employeeId: 201, status: { status: 'approved' }, start: '2026-11-04', end: '2026-11-05', dates: { '2026-11-04': '1', '2026-11-05': '0.5' }, type: { id: 1, name: 'Day Off' }, amount: { unit: 'days', amount: '1.5' } }]);
    if (u.pathname.endsWith('/time_off/whos_out/')) return json([{ type: 'holiday', name: 'Demo day', start: '2026-11-08', end: '2026-11-08' }]);
    return json({}, 404);
  };
  bamboo.resetForTests();
  st.notify = async (n) => { st.notes.push(n); return 1; };
  return { st, restore: () => { db.query = keep.query; company.creds = keep.creds; team.directory = keep.directory; team.connections = keep.connections; global.fetch = keep.fetch; bamboo.resetForTests(); } };
}

test('only the manager whose BambooHR is connected gets in — not another admin, not the team', async () => {
  const { st, restore } = setup();
  try {
    assert.equal((await S.access(BOSS)).allowed, true);
    assert.equal((await S.access(OTHER_ADMIN)).allowed, false);
    assert.equal((await S.access({ id: 'u-nobody' })).allowed, false);
    for (const fn of [() => S.list(OTHER_ADMIN, {}), () => S.approve(OTHER_ADMIN, [{ id: '1', last_changed_at: '2026-11-30T16:00:00Z' }]), () => S.check(OTHER_ADMIN, { employee_id: '201', date: '2026-11-03' }),
      () => S.setDayHours(OTHER_ADMIN, { employee_id: '201', day_hours: 8 }), () => S.ask(OTHER_ADMIN, { employee_id: '201', month: '2026-11', days: [{ date: '2026-11-03' }] }, { notify: st.notify })]) await assert.rejects(fn, { status: 403 });
    assert.equal(st.posts.length, 0); assert.equal(st.notes.length, 0);
    for (const may of [creativeMay, growthMay]) for (const [m, p] of [['GET', ''], ['GET', '/access'], ['POST', '/approve'], ['PUT', '/check'], ['POST', '/ask']]) assert.equal(may(m, `/api/hr/team/timesheets${p}`), false);
  } finally { restore(); }
});

test('the month: my people only, the waiting month first, weird days, time off and holidays counted, changed after approval', async () => {
  const { restore } = setup();
  try {
    const d = await S.list(BOSS, { tickets: false });
    assert.equal(d.month, '2026-11');                                               // waiting beats the running month
    assert.deepEqual(d.people.map(p => p.id).sort(), ['201', '202']);
    assert.deepEqual(d.waiting, { '2026-11': 1 });
    const p = d.people.find(x => x.id === '201');
    const f = (date) => p.days.find(x => x.date === date);
    assert.deepEqual(f('2026-11-02').flags, []);
    assert.equal(f('2026-11-03').flags[0].kind, 'long');
    assert.deepEqual(f('2026-11-04').flags, []);
    assert.equal(f('2026-11-05').flags[0].kind, 'missing');                         // half off, nothing for the other half
    assert.deepEqual(f('2026-11-08').flags, []);
    assert.equal(p.sum.target, 176.6);                                            // 22 workdays − the holiday, four of them Thursdays
    assert.equal(p.sum.off, 12.4); assert.equal(p.sum.worked, 22); assert.equal(p.sum.full_time, 'under'); assert.equal(p.clear, false);
    const q = d.people.find(x => x.id === '202');
    assert.equal(q.sheet.changed_after, true);
    assert.equal(q.unread, true);                                                   // 180h in BambooHR but no days came back: say so
  } finally { restore(); }
});

test('a failed read of the time off is an error — never “everyone has missing days”', async () => {
  const { restore } = setup({ offFails: true });
  try { await assert.rejects(() => S.list(BOSS, { month: '2026-11', tickets: false }), /BambooHR/); } finally { restore(); }
});

test('“It’s fine” clears a day', async () => {
  const { restore } = setup();
  try {
    await S.check(BOSS, { employee_id: '201', date: '2026-11-03', hours: 13, note: 'shoot day' });
    const d = await S.list(BOSS, { month: '2026-11', tickets: false });
    const x = d.people.find(p => p.id === '201').days.find(z => z.date === '2026-11-03');
    assert.equal(x.needs_look, false); assert.equal(x.checked.note, 'shoot day');
    await assert.rejects(() => S.check(BOSS, { employee_id: '300', date: '2026-11-03' }), { status: 403 });
  } finally { restore(); }
});

test('approving: only waiting ones, only mine, only what was on the screen — and a lost answer is read back', async () => {
  const { st, restore } = setup();
  const seen = '2026-11-30T16:00:00Z';
  try {
    const r = await S.approve(BOSS, [{ id: '1', last_changed_at: '2026-11-29T10:00:00Z' }, { id: '3', last_changed_at: seen }, { id: '4', last_changed_at: '2026-12-01T16:00:00Z' }, { id: '2' }, { id: 'x' }]);
    assert.deepEqual(r.results.map(x => x.ok), [false, false, false, true, false]);
    assert.match(r.results[0].error, /changed since you looked/); assert.match(r.results[1].error, /doesn’t report to you/); assert.match(r.results[2].error, /once it’s over/); assert.equal(r.results[3].already, true);
    assert.equal(st.posts.length, 0);
    st.lostAnswer = true;                                                           // BambooHR approved it, but answered 500
    const ok = await S.approve(BOSS, [{ id: '1', last_changed_at: seen }]);
    assert.equal(ok.approved, 1);
    assert.deepEqual(st.posts, [{ timesheetId: 1, lastChangedAt: seen }]);
    await assert.rejects(() => S.approve(BOSS, []), { status: 400 });
  } finally { restore(); }
});

test('asking someone goes to that person only, with the days', async () => {
  const { st, restore } = setup();
  try {
    await S.ask(BOSS, { employee_id: '201', month: '2026-11', days: [{ date: '2026-11-03', why: '4h more than a normal day' }, { date: '2026-12-01' }] }, { notify: st.notify });
    assert.deepEqual(st.notes[0].userIds, ['u-dana']);
    assert.match(st.notes[0].message, /Tue,? 3 Nov \(4h more/); assert.doesNotMatch(st.notes[0].message, /Dec/);
    await assert.rejects(() => S.ask(BOSS, { employee_id: '202', month: '2026-11', days: [{ date: '2026-11-03' }] }, { notify: st.notify }), { code: 'no_cp_user' });
  } finally { restore(); }
});

test('the reminder: first five days of a month, in the 10:00 window, once a day, only while something waits', async () => {
  const { st, restore } = setup();
  try {
    assert.ok((await R.approvals(new Date('2026-12-02T12:00:00Z'), { notify: st.notify })).skipped);            // 14:00
    assert.ok((await R.approvals(new Date('2026-12-08T08:10:00Z'), { notify: st.notify })).skipped);            // the 8th
    assert.equal((await R.approvals(new Date('2026-12-02T08:10:00Z'), { notify: st.notify })).waiting, 1);
    assert.deepEqual(st.notes[0].userIds, ['u-boss']); assert.equal(st.notes[0].dedupe, 'hr:approve:2026-12-02'); assert.match(st.notes[0].message, /^1 November timesheet waits/);
    st.sheets[0].status = 'APPROVED'; bamboo.resetForTests();
    assert.equal((await R.approvals(new Date('2026-12-03T08:10:00Z'), { notify: st.notify })).waiting, 0);
    assert.equal(st.notes.length, 1);
  } finally { restore(); }
});
