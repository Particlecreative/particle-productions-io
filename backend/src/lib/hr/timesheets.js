/**
 * Approve timesheets (Tomer, 31 Dec 2026: "once a month I need to approve my employees' monthly timesheets — help me do it
 * easily: the weird days (worked much more or much less), crossed with the projects they worked on and vacation / sick days,
 * and make sure they finish their full-time hours"). Team HR → Approve timesheets.
 *
 * Who sees it: only the person whose BambooHR key CP uses (the company connection), and only for the people who report to
 * them in BambooHR — an approval through that key is recorded in BambooHR as theirs, so nobody else may press the button.
 *
 * BambooHR's side: GET /time-tracking/timesheets (OPEN → PENDING_APPROVAL once the month is over → APPROVED) and
 * POST /time-tracking/timesheet-approvals { timesheetId, lastChangedAt }. Its API has no "undo" and no "reject".
 * CP never changes anyone's hours: a wrong day is fixed in BambooHR, "Ask" only sends that person a CP notification.
 */
const db = require('../../db');
const W = require('../creative/week');
const P = require('./personal');
const T = require('./team');
const I = require('./insights');
const { call, memo, forget } = require('./bamboo');

const round2 = (n) => Math.round(n * 100) / 100;
const bad = (msg, status = 400, code = null) => Object.assign(new Error(msg), { status, ...(code ? { code } : {}) });
const HOUR = 3600000;
const isMonth = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || ''));
const lastOf = (m) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10);

/** How far from a normal day counts as weird, and when a month counts as full. */
const RULES = { long_over: 2, short_under: 2, month_slack: 2, no_ticket_hours: 4, board_min_tickets: 5 };

let ready = null;
function ensure() {
  ready = ready || db.query(`CREATE TABLE IF NOT EXISTS hr_timesheet_people (employee_id TEXT PRIMARY KEY, day_hours NUMERIC NOT NULL, updated_by TEXT, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
    CREATE TABLE IF NOT EXISTS hr_timesheet_checks (employee_id TEXT NOT NULL, date DATE NOT NULL, hours NUMERIC NOT NULL DEFAULT 0, note TEXT, checked_by TEXT, checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (employee_id, date));
    CREATE TABLE IF NOT EXISTS hr_timesheet_asks (employee_id TEXT NOT NULL, month TEXT NOT NULL, dates JSONB NOT NULL DEFAULT '[]', asked_by TEXT, asked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (employee_id, month));
    CREATE TABLE IF NOT EXISTS hr_timesheet_approvals (timesheet_id TEXT PRIMARY KEY, employee_id TEXT, month TEXT, hours NUMERIC, approved_by TEXT, approved_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`)
    .catch((e) => { ready = null; throw e; });
  return ready;
}

// ── pure (tested) ─────────────────────────────────────────────────────────────

/** How much of a workday this time off takes: 1 = the whole day, 0.5 = half (from BambooHR's per-day amounts). */
function offShare(request, date, dayHours) {
  if (!request) return 0;
  const a = request.dates ? request.dates[date] : null;
  if (a == null) return request.dates ? 0 : 1;
  return Math.max(0, Math.min(1, request.unit === 'hours' ? a / dayHours : a));
}

/**
 * What's weird about a day. day = { date, workday, hours, no_out, open, holiday, tasks, moves }, share = part of it off.
 * level 'fix' = the sheet is wrong or incomplete · 'look' = unusual · 'note' = worth knowing, doesn't hold the approval.
 */
function flagsFor(day, { today, dayHours = P.hoursOn(day.date) || P.EXPECTED_DAY_HOURS, share = 0, hasBoard = false } = {}) {
  const out = [];
  if (day.date >= today || day.open) return out;                 // today isn't over yet
  const expected = day.workday && !day.holiday ? dayHours * (1 - share) : 0;
  if (!day.hours) {
    if (expected > 0) out.push({ kind: 'missing', level: 'fix', text: share ? 'Half a day off, and no hours for the other half' : 'No hours and no time off' });
    return out;
  }
  if (day.no_out) out.push({ kind: 'no_out', level: 'fix', text: 'No clock-out' });
  if (share >= 1) out.push({ kind: 'off_worked', level: 'fix', text: 'Clocked in on a day off' });
  else if (!expected) out.push({ kind: 'weekend', level: 'look', text: day.holiday ? 'Worked on a holiday' : 'Worked on the weekend' });
  else if (day.hours > expected + RULES.long_over) out.push({ kind: 'long', level: 'look', text: `${fmtH(day.hours - expected)} more than a normal day` });
  else if (day.hours < expected - RULES.short_under) out.push({ kind: 'short', level: 'look', text: `${fmtH(expected - day.hours)} less than a normal day` });
  if (hasBoard && day.hours >= RULES.no_ticket_hours && !(day.tasks || []).some(t => t.ms >= 10 * 60000) && !(day.moves || []).length) {
    out.push({ kind: 'no_ticket', level: 'note', text: 'No ticket in Working that day' });
  }
  return out;
}

function fmtH(h) { const m = Math.round(Math.abs(h || 0) * 60); return `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`; }

/**
 * The month against full time: target = workdays that aren't a company holiday × that day's hours (8.6h, Thu 7.6h — or the
 * person's own normal day); a day off counts as the hours that day asks for, so it never makes anyone short or over.
 * so_far looks at finished days only, so a running month isn't "short" just because it isn't over.
 */
function monthSum(days, { today, own = null }) {
  let target = 0, targetSoFar = 0, worked = 0, off = 0, offSoFar = 0, workedSoFar = 0;
  for (const d of days) {
    const full = d.workday && !d.holiday ? P.hoursOn(d.date, own) : 0;
    const o = full * (d.off_share || 0);
    target += full; worked += d.hours; off += o;
    if (d.date < today) { targetSoFar += full; offSoFar += o; workedSoFar += d.hours; }
  }
  const gapSoFar = round2(workedSoFar + offSoFar - targetSoFar);
  return {
    target: round2(target), target_so_far: round2(targetSoFar), worked: round2(worked), worked_so_far: round2(workedSoFar), off_so_far: round2(offSoFar), off: round2(off), counted: round2(worked + off),
    left: round2(Math.max(0, target - worked - off)), gap_so_far: gapSoFar,
    full_time: gapSoFar >= -RULES.month_slack ? 'ok' : 'under',
  };
}

/** A day is still open when it needs a look and nobody said it's fine — or the hours changed after they did. */
const checkHolds = (check, day) => !!check && Math.abs(Number(check.hours) - day.hours) < 0.02;

// ── BambooHR ────────────────────────────────────────────────────────────────

const ownerId = (c) => memo(`hrts:${c.subdomain}|owner`, 6 * HOUR, async () => {
  const me = await call(c, 'GET', '/employees/0', { query: { fields: 'id' } });   // "0" = whose key this is — only used to know that
  return me?.id != null ? String(me.id) : null;
});

const reportIds = (c, managerId) => memo(`hrts:${c.subdomain}|reports:${managerId}`, HOUR, async () => {
  const r = await call(c, 'POST', '/reports/custom', { prefer: 'gateway', fallback: false, query: { format: 'JSON', onlyCurrent: 'true' }, body: { title: 'CP reports to', fields: ['id', 'supervisorEId'] } });
  return (r?.employees || []).filter(e => String(e.supervisorEId || '') === String(managerId)).map(e => String(e.id));
});

function normSheet(t) {
  return {
    id: String(t.id), employee_id: String(t.employeeId), start: t.startDate, end: t.endDate, status: t.status, total_hours: Number(t.totalHours) || 0,
    approved_at: t.approvedAt || null, last_changed_at: t.hoursLastChangedAt || null,
  };
}

/** The latest timesheets (newest first) — up to 400, enough for more than two years of a team of ten. */
const sheets = (c, { force = false } = {}) => memo(`hrts:${c.subdomain}|sheets`, 60 * 1000, async () => {
  const out = [];
  for (let page = 1; page <= 2; page++) {
    const r = await call(c, 'GET', '/time-tracking/timesheets', { query: { pageSize: 200, page } });
    out.push(...(r?.data || []).map(normSheet));
    if (page >= (r?.meta?.totalPages || 1)) break;
  }
  return out;
}, { force });

/** The BambooHR employee this CP account is (their own key, or the company link). */
async function employeeOf(userId) {
  await P.ensure();
  const { rows } = await db.query(`SELECT employee_id FROM user_bamboohr WHERE user_id::text = $1 AND employee_id IS NOT NULL
    UNION ALL SELECT employee_id FROM hr_links WHERE user_id = $1 LIMIT 1`, [String(userId)]);
  return rows[0] ? String(rows[0].employee_id) : null;
}

/** The approver's context, or a refusal. Every function below starts here. */
async function approver(user) {
  const c = await I.creds();
  const [mine, owner] = await Promise.all([employeeOf(user?.id), ownerId(c)]);
  if (!mine || !owner || mine !== owner) throw bad('Only the manager whose BambooHR is connected can approve timesheets', 403, 'not_approver');
  return { c, me: owner, ids: await reportIds(c, owner) };
}
async function access(user) {
  try { const a = await approver(user); return { allowed: true, people: a.ids.length }; } catch (e) { return { allowed: false, reason: e.code || 'error' }; }
}

/** Without a month: the oldest-to-newest rule Tomer needs — the newest month that waits for him, else the running one. */
function pickMonth(list, ids, today) {
  const mine = list.filter(t => ids.includes(t.employee_id));
  const waiting = mine.filter(t => t.status === 'PENDING_APPROVAL').map(t => t.start.slice(0, 7)).sort();
  return waiting.length ? waiting[waiting.length - 1] : today.slice(0, 7);
}

// ── the page ────────────────────────────────────────────────────────────────

/** Everyone who reports to me, for a month. tickets: false answers fast without Monday; the page asks again with them. */
async function list(user, { month, tickets = true, force = false } = {}) {
  const { c, ids } = await approver(user);
  await ensure();
  const nowMs = Date.now();
  const today = W.localDate(nowMs);
  const all = await sheets(c, { force });
  const m = isMonth(month) ? month : pickMonth(all, ids, today);
  const from = `${m}-01`, end = lastOf(m);
  const waiting = {};
  for (const t of all) if (ids.includes(t.employee_id) && t.status === 'PENDING_APPROVAL') waiting[t.start.slice(0, 7)] = (waiting[t.start.slice(0, 7)] || 0) + 1;
  if (from > today) return { month: m, today, people: [], waiting, future: true };
  const [emps, entries, out, offs, conns, settings, checks, asks] = await Promise.all([
    T.directory(c), T.entries(c, from, end < today ? end : today, ids), T.whosOut(c, from, end), I.approvedOff(c, from, end, { strict: true }), T.connections().catch(() => []),
    db.query('SELECT employee_id, day_hours FROM hr_timesheet_people').then(r => r.rows),
    db.query("SELECT employee_id, to_char(date, 'YYYY-MM-DD') AS date, hours, note, checked_by FROM hr_timesheet_checks WHERE date BETWEEN $1 AND $2", [from, end]).then(r => r.rows),
    db.query('SELECT employee_id, dates, asked_at FROM hr_timesheet_asks WHERE month = $1', [m]).then(r => r.rows),
  ]);
  let data = null, ticketsError = null;
  if (tickets) {
    try { data = await require('../timetrack/data').load({ from, to: end < today ? end : today }); } catch (e) { ticketsError = e.message; }
  }
  const holidays = out.filter(r => r.type === 'holiday');
  const people = [];
  for (const id of ids) {
    const emp = emps.find(e => e.id === id) || { id, name: `Employee ${id}` };
    const sheet = all.find(t => t.employee_id === id && t.start <= end && t.end >= from) || null;
    const mine = entries.filter(e => e.employee_id === id);
    if (!sheet && !mine.length) continue;                         // reports to me but isn't on time tracking
    const own = Number(settings.find(s => s.employee_id === id)?.day_hours) || null;
    const myOff = offs.filter(r => r.employee_id === id);
    const mondayId = data ? I.mondayIdFor(emp, data) : null;
    const myTasks = I.tasksOf(data, mondayId);
    const hasBoard = myTasks.length >= RULES.board_min_tickets;
    const days = I.daysFor({ from, to: end, entries: mine, holidays, myOff, tasks: myTasks, mondayId, today, nowMs }).map((d) => {
      const dayHours = P.hoursOn(d.date, own) || own || P.EXPECTED_DAY_HOURS;
      const share = d.workday && !d.holiday ? Math.min(1, myOff.filter(r => r.start <= d.date && r.end >= d.date).reduce((a, r) => a + offShare(r, d.date, dayHours), 0)) : 0;
      const flags = flagsFor(d, { today, dayHours, share, hasBoard });
      const check = checks.find(x => x.employee_id === id && x.date === d.date);
      const ok = checkHolds(check, d);
      return { ...d, summary: undefined, off_share: share, flags, checked: ok ? { note: check.note || null, by: check.checked_by || null } : null,
        needs_look: !ok && flags.some(f => f.level !== 'note'),
        tasks: d.tasks.slice(0, 6).map(t => ({ id: t.id, board: t.board, name: t.name, url: t.url, hours: round2(t.ms / HOUR) })), moves: d.moves.slice(0, 6) };
    });
    const byTicket = new Map();
    for (const d of days) for (const t of d.tasks) { const x = byTicket.get(t.id) || { ...t, hours: 0, days: 0 }; x.hours = round2(x.hours + t.hours); x.days++; byTicket.set(t.id, x); }
    const sum = monthSum(days, { today, own });
    const open = days.filter(d => d.needs_look).length;
    const unread = !mine.length && (sheet?.total_hours || 0) > sum.off + 1;   // BambooHR has hours for them but wouldn't show the days
    const ask = asks.find(a => a.employee_id === id);
    const u = conns.find(x => x.hr?.connected && String(x.hr.employee_id) === id);
    people.push({
      id, name: emp.name, job_title: emp.job_title || null, photo_url: emp.photo_url || null, cp_user: !!u, day_hours: own,
      sheet: sheet && { id: sheet.id, status: sheet.status, total_hours: round2(sheet.total_hours), approved_at: sheet.approved_at, last_changed_at: sheet.last_changed_at,
        changed_after: !!(sheet.approved_at && sheet.last_changed_at && Date.parse(sheet.last_changed_at) > Date.parse(sheet.approved_at)) },
      sum, days, days_to_look: open, unread, clear: !unread && !open && sum.full_time === 'ok', tickets: [...byTicket.values()].sort((a, b) => b.hours - a.hours).slice(0, 12), has_board: hasBoard,
      asked: ask ? { at: ask.asked_at, dates: ask.dates } : null,
      bamboo_url: `https://${c.subdomain}.bamboohr.com/employees/timesheet/?id=${encodeURIComponent(id)}`,
    });
  }
  people.sort((a, b) => (a.sheet?.status === 'APPROVED') - (b.sheet?.status === 'APPROVED') || a.clear - b.clear || b.days_to_look - a.days_to_look || a.name.localeCompare(b.name));
  return { month: m, from, to: end, today, ended: end < today, waiting, default_day_hours: P.EXPECTED_DAY_HOURS, thu_hours: P.EXPECTED_THU_HOURS, rules: RULES,
    tickets: tickets ? (ticketsError ? 'error' : 'ready') : 'later', tickets_error: ticketsError,
    holidays: holidays.map(h => ({ name: h.name, start: h.start, end: h.end })), people };
}

/**
 * Approve timesheets in BambooHR, one after the other. items = [{ id, last_changed_at }] — last_changed_at is what the page
 * showed: when the hours changed since, that one is skipped with the reason. Every answer is read back from BambooHR.
 */
async function approve(user, items) {
  const { c, ids } = await approver(user);
  await ensure();
  const want = (Array.isArray(items) ? items : []).slice(0, 60);
  if (!want.length) throw bad('Pick at least one timesheet');
  const results = [];
  for (const it of want) {
    const id = String(it?.id || '');
    const r = { id, ok: false };
    results.push(r);
    try {
      if (!/^\d{1,12}$/.test(id)) throw bad('That isn’t a BambooHR timesheet');
      const t = normSheet(await call(c, 'GET', `/time-tracking/timesheets/${id}`));
      r.employee_id = t.employee_id;
      if (!ids.includes(t.employee_id)) throw bad('This person doesn’t report to you in BambooHR', 403);
      if (t.status === 'APPROVED') { r.ok = true; r.already = true; continue; }
      if (t.status !== 'PENDING_APPROVAL') throw bad('BambooHR opens this month for approval once it’s over', 409);
      if (!t.last_changed_at || Date.parse(t.last_changed_at) !== Date.parse(it.last_changed_at || '')) throw bad('The hours changed since you looked — check them again', 409);
      try {
        await call(c, 'POST', '/time-tracking/timesheet-approvals', { body: { timesheetId: Number(id), lastChangedAt: t.last_changed_at },
          messages: { 403: 'BambooHR didn’t let CP approve this one — approve it in BambooHR', 409: 'BambooHR says the hours just changed, or it’s already approved — refresh and look again' } });
      } catch (e) {
        // it may have gone through and only the answer got lost — BambooHR says which
        const again = await call(c, 'GET', `/time-tracking/timesheets/${id}`).then(normSheet).catch(() => null);
        if (again?.status !== 'APPROVED') throw e;
      }
      r.ok = true;
      await db.query(`INSERT INTO hr_timesheet_approvals (timesheet_id, employee_id, month, hours, approved_by) VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT (timesheet_id) DO UPDATE SET hours = EXCLUDED.hours, approved_by = EXCLUDED.approved_by, approved_at = NOW()`,
      [id, t.employee_id, t.start.slice(0, 7), t.total_hours, user?.name || null]).catch((e) => console.warn('[timesheets] log', e.message));
    } catch (e) { r.error = e.status ? e.message : 'Something went wrong — try again'; if (!e.status) console.error('[timesheets]', e.message); }
  }
  forget(`hrts:${c.subdomain}|sheets`);
  return { results, approved: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length };
}

async function mine(user, employeeId) {
  const a = await approver(user);
  const id = String(employeeId || '');
  if (!a.ids.includes(id)) throw bad('This person doesn’t report to you in BambooHR', 403);
  await ensure();
  return { ...a, id };
}

/** "It's fine" for a day (or take it back). The hours are kept with it: when they change, the day needs a look again. */
async function check(user, { employee_id, date, ok = true, note, hours }) {
  const { id } = await mine(user, employee_id);
  if (!P.isYmd(date)) throw bad('Pick a day');
  if (!ok) { await db.query('DELETE FROM hr_timesheet_checks WHERE employee_id = $1 AND date = $2', [id, date]); return { ok: true, checked: false }; }
  await db.query(`INSERT INTO hr_timesheet_checks (employee_id, date, hours, note, checked_by) VALUES ($1,$2,$3,$4,$5)
    ON CONFLICT (employee_id, date) DO UPDATE SET hours = EXCLUDED.hours, note = EXCLUDED.note, checked_by = EXCLUDED.checked_by, checked_at = NOW()`,
  [id, date, Number(hours) || 0, String(note || '').trim().slice(0, 300) || null, user?.name || null]);
  return { ok: true, checked: true };
}

/** Hours of this person's normal day, the same every day (part time, a different contract). null = back to everyone's 8.6h / Thu 7.6h. */
async function setDayHours(user, { employee_id, day_hours }) {
  const { id } = await mine(user, employee_id);
  if (day_hours == null || day_hours === '') { await db.query('DELETE FROM hr_timesheet_people WHERE employee_id = $1', [id]); return { ok: true, day_hours: null }; }
  const h = Number(day_hours);
  if (!(h >= 1 && h <= 12)) throw bad('A day is between 1 and 12 hours');
  await db.query(`INSERT INTO hr_timesheet_people (employee_id, day_hours, updated_by) VALUES ($1,$2,$3)
    ON CONFLICT (employee_id) DO UPDATE SET day_hours = EXCLUDED.day_hours, updated_by = EXCLUDED.updated_by, updated_at = NOW()`, [id, h, user?.name || null]);
  return { ok: true, day_hours: h };
}

/** Ask someone to fix their days — a CP notification to them alone, with the days and why. */
async function ask(user, { employee_id, month, days }, { notify = require('../notify/store').notify } = {}) {
  const { id } = await mine(user, employee_id);
  if (!isMonth(month)) throw bad('Pick a month');
  const list = (Array.isArray(days) ? days : []).filter(d => P.isYmd(d?.date) && d.date.startsWith(month)).slice(0, 31);
  if (!list.length) throw bad('Pick at least one day');
  const u = (await T.connections()).find(x => x.hr?.connected && String(x.hr.employee_id) === id);
  if (!u) throw bad('They aren’t in CP yet — ask them in Slack', 409, 'no_cp_user');
  const day = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  const words = list.map(d => `${day(d.date)}${d.why ? ` (${String(d.why).slice(0, 60)})` : ''}`);
  const shown = words.slice(0, 6).join(', ') + (words.length > 6 ? ` and ${words.length - 6} more` : '');
  await notify({ userIds: [u.id], type: 'hr', link: '/my-hr', actor: user?.name || 'Team HR',
    message: `Please check your hours in BambooHR before they’re approved: ${shown}.`, meta: { action: 'timesheet', month } });
  await db.query(`INSERT INTO hr_timesheet_asks (employee_id, month, dates, asked_by) VALUES ($1,$2,$3,$4)
    ON CONFLICT (employee_id, month) DO UPDATE SET dates = EXCLUDED.dates, asked_by = EXCLUDED.asked_by, asked_at = NOW()`, [id, month, JSON.stringify(list.map(d => d.date)), user?.name || null]);
  return { ok: true, asked: list.length };
}

/** Days 1–5 of a month, in the 10:00 window: "9 timesheets for December wait for you" — once a day while they wait. */
async function remind(today, { notify = require('../notify/store').notify } = {}) {
  if (Number(today.slice(8)) > 5) return { skipped: 'not the start of a month' };
  let c; try { c = await I.creds(); } catch { return { skipped: 'not connected' }; }
  const owner = await ownerId(c);
  const user = (await T.connections()).find(x => x.hr?.connected && String(x.hr.employee_id) === String(owner));
  if (!user) return { skipped: 'the approver isn’t in CP' };
  const ids = await reportIds(c, owner);
  const m = W.addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7);
  const n = (await sheets(c)).filter(t => ids.includes(t.employee_id) && t.start.startsWith(m) && t.status === 'PENDING_APPROVAL').length;
  if (!n) return { waiting: 0 };
  const name = new Date(`${m}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
  await notify({ userIds: [user.id], type: 'hr', link: `/hr?tab=approve&month=${m}`, actor: 'Team HR', dedupe: `hr:approve:${today}`,
    message: `${n} ${name} timesheet${n === 1 ? ' waits' : 's wait'} for your approval.`, meta: { action: 'approve_timesheets', month: m } });
  return { waiting: n };
}

module.exports = { list, approve, check, setDayHours, ask, access, remind, flagsFor, monthSum, offShare, checkHolds, pickMonth, RULES };
