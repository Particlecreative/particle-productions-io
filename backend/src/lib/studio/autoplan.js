/**
 * Studio planner — it suggests, you click (Tomer, 31 Dec 2026: "Should the planner stop moving dates by itself? Yes, it
 * only suggests and you click"). Until then it wrote to Monday by itself (16 Nov 2026: "sometimes editors or designers
 * start a project before it's scheduled… change the timeline to the day they're working on it… no one should go over
 * their tasks a day — move it to a date they're more available, considering the deadline and priority").
 *
 * When a task goes from a waiting status (Pending, Ready for Assignment…) to Working:
 *   1. start — it began before or after its planned dates, has no dates, or is planned longer than such a task takes now
 *      (video 2 working days, design 1 — Settings; a TV production keeps its length) → suggest the days they really work
 *      on it, around their time off and never past the deadline;
 *   2. room — if that leaves the person over capacity on a day (capacity.js; email tasks count too), suggest moving their
 *      tasks that haven't started to the first days with room: low priority and the most slack first. Critical work and
 *      work due within 2 working days stay; nothing goes past its deadline, and a task without one waits at most 10
 *      working days from its first planned day.
 * Left alone: dates a person changed in the last 5 working days, and what somebody dismissed or undid in the last 10.
 * Nothing changes on Monday until someone clicks: the task is read again first, and if its dates or status changed since,
 * the suggestion goes away instead. The change is written as the person who clicked, the assignee is told, Undo stays.
 */
const db = require('../../db');
const { nextSeen } = require('../seenEvents');
const monday = require('../monday');
const W = require('../creative/week');
const { getCreativeConfig } = require('../creative/config');
const C = require('./capacity');

const DEFAULTS = { mode: 'on', video_days: 2, design_days: 1, max_moves: 4 };
const MAX_WAIT = 10;      // working days a task without a deadline can wait, from its first planned day
const KEEP_HUMAN = 5;     // working days a person's own date change is left alone
const KEEP_NO = 10;       // working days a "no" (dismissed / undone) counts
const PRI = { critical: 3, high: 2, medium: 1, low: 0 };
const norm = (s) => String(s ?? '').trim().toLowerCase();

let ready = null;
function ensureTables() {
  if (!ready) {
    ready = db.query(`CREATE TABLE IF NOT EXISTS studio_autoplan_log (
        id SERIAL PRIMARY KEY, at TIMESTAMPTZ NOT NULL DEFAULT NOW(), kind TEXT NOT NULL, board TEXT, item_id TEXT, item_name TEXT,
        person_id TEXT, person_name TEXT, before JSONB, after JSONB, why TEXT, trigger_item TEXT, undone_at TIMESTAMPTZ, undone_by TEXT);
      CREATE INDEX IF NOT EXISTS studio_autoplan_log_at ON studio_autoplan_log (at DESC);
      ALTER TABLE studio_autoplan_log ADD COLUMN IF NOT EXISTS done_by TEXT;
      CREATE TABLE IF NOT EXISTS studio_plan_suggestions (
        id SERIAL PRIMARY KEY, at TIMESTAMPTZ NOT NULL DEFAULT NOW(), group_key TEXT NOT NULL, kind TEXT NOT NULL, board TEXT NOT NULL, item_id TEXT NOT NULL,
        item_name TEXT, person_id TEXT, person_name TEXT, before JSONB, after JSONB NOT NULL, day TEXT, deadline TEXT, why TEXT, warn TEXT, trigger_board TEXT, trigger_item TEXT,
        trigger_name TEXT, state TEXT NOT NULL DEFAULT 'open', decided_at TIMESTAMPTZ, decided_by TEXT, reason TEXT, UNIQUE (group_key, item_id));
      CREATE INDEX IF NOT EXISTS studio_plan_suggestions_open ON studio_plan_suggestions (state, at DESC);
      CREATE TABLE IF NOT EXISTS studio_autoplan_cursor (board_id TEXT PRIMARY KEY, last_ms BIGINT NOT NULL, seen JSONB NOT NULL DEFAULT '[]', updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());`)
      .catch(e => { ready = null; throw e; });
  }
  return ready;
}

async function getSettings(brandId = 'particle') {
  const { rows } = await db.query('SELECT config FROM studio_settings WHERE brand_id = $1', [brandId]).catch(() => ({ rows: [] }));
  return { ...DEFAULTS, ...(rows[0]?.config?.autoplan || {}) };
}
async function saveSettings(patch, brandId = 'particle') {
  const cur = await getSettings(brandId);
  const next = { ...cur };
  if (patch.mode !== undefined) { if (!['on', 'off'].includes(patch.mode)) throw Object.assign(new Error('Suggestions are on or off'), { status: 400 }); next.mode = patch.mode; }
  for (const k of ['video_days', 'design_days']) if (patch[k] !== undefined) {
    const n = Math.round(Number(patch[k]));
    if (!(n >= 1 && n <= 10)) throw Object.assign(new Error('A task takes 1–10 working days'), { status: 400 });
    next[k] = n;
  }
  await db.query(`INSERT INTO studio_settings (brand_id, config, updated_at) VALUES ($1, jsonb_build_object('autoplan', $2::jsonb), NOW())
    ON CONFLICT (brand_id) DO UPDATE SET config = studio_settings.config || jsonb_build_object('autoplan', $2::jsonb), updated_at = NOW()`, [brandId, JSON.stringify(next)]);
  return next;
}

// ── the rules (pure — tested) ─────────────────────────────────────────────────
const plannedDays = (it, s) => (it.board === 'design' ? s.design_days : s.video_days) || 1;

const outOn = (out, d) => (out || []).some(o => o.start <= d && o.end >= d);
const usable = (t) => (t?.from && t?.to ? t : null);
const sameDates = (a, b) => (usable(a) ? a.from : null) === (usable(b) ? b.from : null) && (usable(a) ? a.to : null) === (usable(b) ? b.to : null);

/** The day they finish `len` days of work that start on `day`: weekends and their time off don't count. */
function endOf(day, len, out = []) {
  let d = C.nextWorkday(day);
  for (let left = Math.max(1, len) - 1, i = 0; left > 0 && i < 90; i++) { d = C.nextWorkday(W.addDays(d, 1)); if (!outOn(out, d)) left--; }
  return d;
}

/**
 * A task that just went to Working on `day` → the dates to suggest, or null when its own are fine. Started inside its planned
 * days = fine, unless it's planned longer than such a task takes now.
 */
function planStart({ it, day, settings = DEFAULTS, out = [] }) {
  const s = { ...DEFAULTS, ...settings };
  const cur = usable(it.timeline);
  const curLen = cur ? C.workdays(cur.from, cur.to).length : 0;
  const planned = plannedDays(it, s);
  const len = C.isTvProduction(it) ? Math.max(1, curLen || planned) : Math.max(1, Math.min(curLen || planned, planned));
  let to = endOf(day, len, out);   // a Friday start ends on Sunday at the earliest
  if (it.deadline && it.deadline >= day && to > it.deadline) {
    to = it.deadline;
    while (to > day && (!C.isWorkday(to) || outOn(out, to))) to = W.addDays(to, -1);
  }
  const days = (n) => `${n} working day${n === 1 ? '' : 's'}`;
  if (cur && cur.from <= day && cur.to >= day) {
    if (curLen <= len || to >= cur.to) return null;
    return { from: day, to, len, why: `planned for ${days(curLen)}, and a ${it.board === 'design' ? 'design' : 'video'} takes ${len} now` };
  }
  if (cur && cur.from === day && cur.to === to) return null;
  const early = cur && cur.from > day ? C.workdays(day, W.addDays(cur.from, -1)).length : 0;
  return { from: day, to, len, why: !cur ? 'started without dates' : early ? `started ${days(early)} early` : 'started after its planned dates' };
}

const keepScore = (it, today) => (PRI[norm(it.priority?.label)] ?? 0.5) + (it.deadline && it.deadline <= C.addWorkdays(today, 2) ? 3 : 0);
/** The last day a waiting task may end on: its deadline, else 10 working days after the day it was first planned for. */
function latest(it, firstPlanned = {}) {
  if (it.deadline) return it.deadline;
  const planned = [firstPlanned[String(it.id)], it.timeline?.from].filter(Boolean).sort()[0];
  return planned ? C.addWorkdays(planned, MAX_WAIT) : null;
}
const slack = (it, today, firstPlanned) => { const l = latest(it, firstPlanned); return l ? C.workdays(today, l).length : 99; };

/** The first run of `len` working days from today with room every day, not off, ending by the deadline. */
function findWindow({ len, load, cap, today, deadline = null, out = [], horizon = 25 }) {
  let start = C.nextWorkday(today);
  for (let i = 0; i < horizon; i++) {
    const days = C.workdays(start, C.addWorkdays(start, len - 1));
    const to = days[days.length - 1];
    if (deadline && to > deadline) return null;
    if (days.every(d => !outOn(out, d) && (load[d] || 0) + 1 / len <= cap + 1e-9)) return { from: start, to };
    start = C.nextWorkday(W.addDays(start, 1));
  }
  return null;
}

/**
 * Make room on `days` for one person: move their tasks that haven't started yet to the first days with room.
 * protect = tasks that stay (the one that started, a person's own change, a "no", already suggested). Email tasks count in the
 * load but aren't moved. items are mutated as moves are planned. → { moves: [{ it, before, after, day }], notes: [{ day, why }] }
 */
function makeRoom({ person, items, cap, today, days, settings = DEFAULTS, protect = new Set(), out = [], firstPlanned = {} }) {
  const s = { ...DEFAULTS, ...settings };
  const moves = [], notes = [];
  const pid = String(person);
  for (const d of [...new Set(days)].filter(x => x >= today && C.isWorkday(x)).sort()) {
    for (let guard = 0; guard < 8 && moves.length < s.max_moves; guard++) {
      const load = C.loadByDay(items, pid, cap);
      if ((load[d] || 0) <= cap + 1e-9) break;
      const cands = items.filter(it => it.open && it.people?.includes(pid) && it.timeline?.from <= d && it.timeline?.to >= d && it.status?.category === 'queued' && ['video', 'design'].includes(it.board)
          && !protect.has(String(it.id)) && !C.isTvProduction(it) && !it._moved)
        .sort((a, b) => keepScore(a, today) - keepScore(b, today) || slack(b, today, firstPlanned) - slack(a, today, firstPlanned));
      let moved = false;
      for (const it of cands) {
        if (keepScore(it, today) >= 3) continue;                       // critical, or due within 2 working days: stays
        const len = Math.max(1, Math.min(C.workdays(it.timeline.from, it.timeline.to).length || plannedDays(it, s), plannedDays(it, s)));
        const win = findWindow({ len, load: C.loadByDay(items, pid, cap, { skipId: it.id }), cap, today, deadline: latest(it, firstPlanned), out });
        if (!win || (win.from <= d && win.to >= d && len >= C.workdays(it.timeline.from, it.timeline.to).length)) continue;
        moves.push({ it, before: { ...it.timeline }, after: win, day: d });
        it.timeline = win;
        it._moved = true;
        moved = true;
        break;
      }
      if (!moved) {
        notes.push({ day: d, why: cands.length ? 'everything else that day is critical, due soon, just moved by someone, or has no room before its deadline' : 'everything else that day has already started' });
        break;
      }
    }
  }
  return { moves, notes };
}

// ── running it ────────────────────────────────────────────────────────────────
const statusText = (v) => (v == null ? null : typeof v === 'string' ? v : (v.text || v.label?.text || v.label || null));
const inList = (list, v) => (list || []).some(x => norm(x) === norm(v));
const DAY = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const dayText = (d) => DAY.format(new Date(`${d}T12:00:00Z`)).replace(',', '');   // Node versions differ on the comma
const span = (t) => (t.from === t.to ? dayText(t.from) : `${dayText(t.from)} → ${dayText(t.to)}`);

/** Every 2 minutes (captain-worker): a task that just went from waiting to Working → look for suggestions. */
async function watch(brandId = 'particle') {
  const s = await getSettings(brandId);
  if (s.mode !== 'on') return { off: true };
  await ensureTables();
  const cfg = await getCreativeConfig(brandId);
  const { enqueue } = require('../captain/queue');
  const out = {};
  for (const bk of ['video', 'design']) {
    const b = cfg.boards[bk];
    if (!b) continue;
    const { rows } = await db.query('SELECT last_ms, seen FROM studio_autoplan_cursor WHERE board_id = $1', [b.board_id]);
    const now = Date.now();
    const since = rows[0] ? Number(rows[0].last_ms) - 5 * 60 * 1000 : now - 2 * 60 * 1000;   // first run: from now on only
    const seen = new Set(rows[0]?.seen || []);
    const { events } = await monday.activityLogs(b.board_id, { fromIso: new Date(since).toISOString(), columnIds: [b.columns.status], limit: 200, maxPages: 3 });
    let last = rows[0] ? Number(rows[0].last_ms) : since, queued = 0;
    for (const e of events) {
      last = Math.max(last, e.at_ms || 0);
      if (seen.has(e.id)) continue;
      const to = statusText(e.value), from = statusText(e.prev);
      if (!inList(b.statuses.in_progress, to)) continue;
      if (from && !inList(b.statuses.queued, from)) continue;          // resumed work (Paused, Fixes Round…) keeps its dates
      const id = await enqueue('studio_autoplan', { board: bk, item_id: String(e.pulse_id), at_ms: e.at_ms }, { dedupeKey: `autoplan:${e.id}`, delaySec: 45, maxAttempts: 2, priority: 6 }).catch(() => null);
      if (id) queued++;
    }
    await db.query(`INSERT INTO studio_autoplan_cursor (board_id, last_ms, seen) VALUES ($1, $2, $3)
      ON CONFLICT (board_id) DO UPDATE SET last_ms = GREATEST(studio_autoplan_cursor.last_ms, EXCLUDED.last_ms), seen = EXCLUDED.seen, updated_at = NOW()`,
      [b.board_id, last || now, JSON.stringify(nextSeen(events, seen))]);
    out[bk] = queued;
  }
  return out;
}

const parse = (v) => { try { return typeof v === 'string' ? JSON.parse(v) : v; } catch { return null; } };
const back = (today, n) => { let d = today; for (let k = 0; k < n; k++) { d = W.addDays(d, -1); while (!C.isWorkday(d)) d = W.addDays(d, -1); } return d; };

/**
 * Tasks whose dates a person changed (from one date to another — setting the first date isn't a change), → { itemId: at_ms }.
 * own = what the old planner wrote by itself (until 31 Dec 2026), which isn't a person. Pure.
 */
function humanMoves(events, own = []) {
  const out = {};
  for (const e of events || []) {
    const a = parse(e.prev_raw), z = parse(e.value_raw);
    if (!e.pulse_id || !a?.from || !z?.from || (a.from === z.from && a.to === z.to)) continue;
    const mine = own.some(r => String(r.item_id) === String(e.pulse_id) && r.after?.from === z.from && r.after?.to === z.to && Math.abs(new Date(r.at).getTime() - e.at_ms) < 5 * 60 * 1000);
    if (!mine) out[String(e.pulse_id)] = Math.max(out[String(e.pulse_id)] || 0, e.at_ms || 0);
  }
  return out;
}

/** What to suggest for one started task (pure — tested). → [{ kind, it, person, before, after, why, day, warn }] */
function plan({ it, at_ms, items, people = {}, capacityWeek, today, settings = DEFAULTS, moved = {}, no = new Set(), open = [], firstPlanned = {} }) {
  const day = W.localDate(at_ms || Date.now());
  const outOf = (pid) => people[pid]?.out || [];
  const rows = [];
  // what is already suggested counts as done, so the same day isn't cleared twice
  const waiting = new Set();
  for (const o of open) {
    const x = items.find(i => String(i.id) === String(o.item_id));
    if (x) { x.timeline = { ...o.after }; waiting.add(String(x.id)); }
  }
  const id = String(it.id);
  const start = waiting.has(id) || no.has(id) || (moved[id] || 0) >= (at_ms || 0) ? null : planStart({ it, day, settings, out: outOf(it.people[0]) });
  if (start) {
    rows.push({ kind: 'start', it, person: it.people[0] || null, before: usable(it.timeline) ? { ...it.timeline } : null, after: { from: start.from, to: start.to }, why: start.why });
    it.timeline = { from: start.from, to: start.to };
  }
  if (!usable(it.timeline)) return rows;
  const keepSince = Date.parse(`${back(today, KEEP_HUMAN)}T00:00:00Z`);
  const protect = new Set([id, ...waiting, ...no, ...Object.keys(moved).filter(k => moved[k] >= keepSince)]);
  for (const pid of it.people) {
    if (people[pid] && !['design', 'video'].includes(people[pid].role)) continue;   // not on the creative team (team.js)
    const cap = C.perDay(capacityWeek, people[pid]?.role || it.board);
    const r = makeRoom({ person: pid, items, cap, today, days: C.workdays(it.timeline.from, it.timeline.to), settings, protect, out: outOf(pid), firstPlanned });
    for (const m of r.moves) rows.push({ kind: 'room', it: m.it, person: pid, before: m.before, after: m.after, day: m.day, why: `too much on ${dayText(m.day)}` });
    // still too much on some day: said on the suggestion itself — never a message of its own
    if (r.notes.length && rows.length) rows[0].warn = [rows[0].warn, `Still more than a full day on ${r.notes.map(n => dayText(n.day)).join(', ')}: ${r.notes[0].why}.`].filter(Boolean).join(' ');
  }
  return rows;
}

/** One start: payload { board, item_id, at_ms } → its suggestions, saved. dry = only show them. */
async function run(payload, { brandId = 'particle', dry = false } = {}) {
  const s = await getSettings(brandId);
  if (s.mode !== 'on') return { off: true };
  await ensureTables();
  const cfg = await getCreativeConfig(brandId);
  const { getStudio } = require('./data');
  const today = W.localDate(Date.now());
  const from = W.addDays(today, -W.dow(today));
  if (!dry) monday.clearCache(`studio:${brandId}:`);
  const data = await getStudio({ brandId, from, to: W.addDays(from, 34), lite: true, force: !dry });
  const items = [...Object.values(data.items).filter(it => ['video', 'design'].includes(it.board)), ...(data.emails || [])]
    .map(it => ({ ...it, id: String(it.id), people: (it.people || []).map(String), timeline: it.timeline ? { ...it.timeline } : null }));
  const it = items.find(x => x.id === String(payload.item_id));
  if (!it || !it.open) return { skipped: 'not open' };
  if (it.status?.category !== 'in_progress') return { skipped: `moved on to ${it.status?.label}` };
  const since = `${back(today, KEEP_HUMAN)}T00:00:00Z`;
  const [hist, own, noRows, firsts, openRows] = await Promise.all([
    Promise.all(['video', 'design'].filter(k => cfg.boards[k]).map(k => monday.cached(`studio:${brandId}:datemoves:${k}`, 60 * 1000,
      () => monday.activityLogs(cfg.boards[k].board_id, { fromIso: since, columnIds: [cfg.boards[k].columns.timeline], limit: 500, maxPages: 3, raw: true })))),
    db.query("SELECT item_id, after, at FROM studio_autoplan_log WHERE done_by IS NULL AND kind IN ('start','room') AND at > $1", [since]).then(r => r.rows),
    db.query(`SELECT item_id FROM studio_plan_suggestions WHERE state = 'dismissed' AND decided_at > $1
      UNION SELECT item_id FROM studio_autoplan_log WHERE undone_at > $1`, [`${back(today, KEEP_NO)}T00:00:00Z`]).then(r => r.rows),
    db.query("SELECT item_id, MIN(before->>'from') AS first FROM studio_autoplan_log WHERE kind = 'room' AND undone_at IS NULL AND at > NOW() - INTERVAL '60 days' GROUP BY 1").then(r => r.rows),
    db.query("SELECT item_id, after FROM studio_plan_suggestions WHERE state = 'open'").then(r => r.rows),
  ]);
  const rows = plan({
    it, at_ms: payload.at_ms, items, people: data.people || {}, capacityWeek: data.capacity_week, today, settings: s,
    moved: humanMoves(hist.flatMap(h => h.events), own), no: new Set(noRows.map(r => String(r.item_id))), open: openRows,
    firstPlanned: Object.fromEntries(firsts.map(r => [String(r.item_id), r.first])),
  });
  if (dry) return { rows: rows.map(r => ({ kind: r.kind, item: r.it.id, before: r.before, after: r.after, why: r.why, day: r.day || null, warn: r.warn || null })) };
  const key = `${it.id}:${payload.at_ms || today}`;
  for (const r of rows) {
    await db.query(`INSERT INTO studio_plan_suggestions (group_key, kind, board, item_id, item_name, person_id, person_name, before, after, day, deadline, why, warn, trigger_board, trigger_item, trigger_name)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) ON CONFLICT (group_key, item_id) DO NOTHING`,
    [key, r.kind, r.it.board, r.it.id, r.it.name || null, r.person, data.people?.[r.person]?.name || null, r.before ? JSON.stringify(r.before) : null, JSON.stringify(r.after),
      r.day || null, r.it.deadline || null, r.why, r.warn || null, it.board, it.id, it.name || null]);
  }
  return { suggested: rows.length };
}

// ── the suggestions ───────────────────────────────────────────────────────────
const fail = (msg, status = 400) => Object.assign(new Error(msg), { status });

/** Why a suggestion no longer fits what's on Monday now, or null when it still does (pure — tested). live = { itemId: { timeline, category, label } } */
function stale(row, live, today) {
  const x = live[String(row.item_id)];
  if (!x) return 'it isn’t on the board any more';
  if (!sameDates(x.timeline, row.before)) return 'its dates were changed since';
  if (row.kind === 'start') {
    if (x.category !== 'in_progress') return `it moved on to ${x.label || 'another status'}`;
    return row.after.to < today ? 'those days are over' : null;
  }
  if (x.category !== 'queued') return `it moved on to ${x.label || 'another status'}`;
  if (row.after.from < today || (row.day && row.day < today)) return 'those days are over';
  const t = live[String(row.trigger_item)];
  if (!t || ['queued', 'paused', 'stuck', 'delivered'].includes(t.category)) return 'the task that started isn’t being worked on now';
  return null;
}

/** The dates and status these tasks have on Monday right now. */
async function liveOf(cfg, ids) {
  const cols = [...new Set(['video', 'design'].flatMap(k => (cfg.boards[k] ? [cfg.boards[k].columns.timeline, cfg.boards[k].columns.status] : [])))];
  const items = await monday.itemsByIds(ids, { cols });
  const out = {};
  for (const it of items) {
    const b = Object.values(cfg.boards).find(x => String(x.board_id) === String(it.board?.id));
    if (!b || (it.state && it.state !== 'active')) continue;
    const cv = Object.fromEntries((it.column_values || []).map(c => [c.id, c]));
    const tl = cv[b.columns.timeline], label = cv[b.columns.status]?.label ?? cv[b.columns.status]?.text ?? '';
    const from = W.dateOnly(tl?.from), to = W.dateOnly(tl?.to);
    out[String(it.id)] = { timeline: from && to ? { from, to } : null, label, category: Object.keys(b.statuses).find(k => inList(b.statuses[k], label)) || (label ? 'other' : 'queued') };
  }
  return out;
}

const openRowsQ = () => db.query("SELECT * FROM studio_plan_suggestions WHERE state = 'open' ORDER BY at DESC, id").then(r => r.rows);
const close = (id, state, by, reason) => db.query('UPDATE studio_plan_suggestions SET state = $2, decided_at = NOW(), decided_by = $3, reason = $4 WHERE id = $1', [id, state, by || null, reason || null]);

/** The open suggestions, the ones that no longer fit taken away first. → [{ key, at, person_name, trigger_name, warn, rows }] */
async function suggestions(brandId = 'particle') {
  await ensureTables();
  await db.query("UPDATE studio_plan_suggestions SET state = 'open' WHERE state = 'applying' AND decided_at < NOW() - INTERVAL '3 minutes'");   // a restart in the middle of a click
  let rows = await openRowsQ();
  if (rows.length) {
    const cfg = await getCreativeConfig(brandId);
    const ids = [...new Set(rows.flatMap(r => [r.item_id, r.trigger_item]).filter(Boolean).map(String))];
    const live = await monday.cached(`studio:${brandId}:planlive:${ids.join(',')}`, 45 * 1000, () => liveOf(cfg, ids)).catch(() => null);   // Monday down → show them as they are; the click checks again
    if (live) {
      const today = W.localDate(Date.now());
      const gone = rows.map(r => [r, stale(r, live, today)]).filter(([, why]) => why);
      for (const [r, why] of gone) await close(r.id, 'expired', null, why);
      if (gone.length) { const g = new Set(gone.map(([r]) => r.id)); rows = rows.filter(r => !g.has(r.id)); }
    }
  }
  const groups = [];
  for (const r of rows) {
    let g = groups.find(x => x.key === r.group_key);
    if (!g) groups.push(g = { key: r.group_key, at: r.at, trigger_item: r.trigger_item, trigger_board: r.trigger_board, trigger_name: r.trigger_name, person_name: null, warn: null, rows: [] });
    g.warn = g.warn || r.warn || null;
    if (r.kind === 'start' || !g.person_name) g.person_name = r.person_name;
    g.rows.push({ id: r.id, kind: r.kind, board: r.board, item_id: r.item_id, item_name: r.item_name, person_id: r.person_id, person_name: r.person_name, before: r.before, after: r.after, day: r.day, deadline: r.deadline, why: r.why });
  }
  return groups;
}

/** Do the suggestions somebody clicked, as that person. → { done: [ids], failed: [{ id, error }] } */
async function apply(ids, { user, token = null, brandId = 'particle' } = {}) {
  await ensureTables();
  const want = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter(n => Number.isInteger(n) && n > 0))].slice(0, 20).sort((a, b) => a - b);
  if (!want.length) throw fail('Pick a suggestion first');
  const by = user?.name || user?.email || 'Someone';
  // taken in one step, so two people clicking at once never write it twice
  const { rows } = await db.query("UPDATE studio_plan_suggestions SET state = 'applying', decided_at = NOW(), decided_by = $2 WHERE id = ANY($1::int[]) AND state = 'open' RETURNING *", [want, by]);
  const done = [], failed = want.filter(id => !rows.some(r => r.id === id)).map(id => ({ id, error: 'Somebody already decided this one, or it no longer fits' }));
  if (!rows.length) return { done, failed };
  const cfg = await getCreativeConfig(brandId);
  const today = W.localDate(Date.now());
  let live;
  try { live = await liveOf(cfg, [...new Set(rows.flatMap(r => [r.item_id, r.trigger_item]).filter(Boolean).map(String))]); } catch (e) {
    await db.query("UPDATE studio_plan_suggestions SET state = 'open', decided_at = NULL, decided_by = NULL WHERE id = ANY($1::int[])", [rows.map(r => r.id)]);
    throw e;
  }
  const { updateTask } = require('./write');
  for (const r of rows.sort((a, b) => a.id - b.id)) {
    const why = stale(r, live, today);
    if (why) { await close(r.id, 'expired', null, why); failed.push({ id: r.id, error: `“${r.item_name}” stayed: ${why}` }); continue; }
    try {
      await updateTask(cfg, { board: r.board, itemId: r.item_id, timeline: r.after }, { token });
    } catch (e) {
      await db.query("UPDATE studio_plan_suggestions SET state = 'open', decided_at = NULL, decided_by = NULL WHERE id = $1", [r.id]);
      failed.push({ id: r.id, error: `“${r.item_name}”: ${e.message}` });
      continue;
    }
    done.push(r.id);
    await close(r.id, 'applied', by);
    await db.query(`INSERT INTO studio_autoplan_log (kind, board, item_id, item_name, person_id, person_name, before, after, why, trigger_item, done_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [r.kind, r.board, r.item_id, r.item_name, r.person_id, r.person_name, r.before ? JSON.stringify(r.before) : null, JSON.stringify(r.after),
        r.kind === 'room' ? `${r.why}, after “${r.trigger_name}” started` : r.why, r.trigger_item, by]);
    if (r.kind === 'room') await tell(r, by, user?.id).catch(e => console.warn('[planner] telling the assignee failed:', e.message));
  }
  return { done, failed };
}

/** The person whose waiting task moved hears about it (not the one who clicked). */
async function tell(r, by, exceptUserId) {
  if (!r.person_id) return 0;
  const map = await require('../notify/people').cpUsersFor([r.person_id]);
  const userIds = (map.get(String(r.person_id)) || []).filter(id => String(id) !== String(exceptUserId));
  if (!userIds.length) return 0;
  return require('../notify/store').notify({
    userIds, type: 'dates', link: `task:${r.item_id}`, actor: by, dedupe: `plan:${r.id}`, meta: { item_id: String(r.item_id), board: r.board, item: r.item_name },
    message: `${String(by).split(' ')[0]} moved your task “${r.item_name}” to ${span(r.after)} (it was ${span(r.before)}), because there was too much on ${dayText(r.day)}`,
  });
}

async function dismiss(ids, { user } = {}) {
  await ensureTables();
  const want = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter(n => Number.isInteger(n) && n > 0))].slice(0, 50);
  if (!want.length) throw fail('Pick a suggestion first');
  const r = await db.query("UPDATE studio_plan_suggestions SET state = 'dismissed', decided_at = NOW(), decided_by = $2 WHERE id = ANY($1::int[]) AND state = 'open'", [want, user?.name || user?.email || null]);
  return { dismissed: r.rowCount || 0 };
}

/** Undo one change — only if nobody changed that task's dates since. */
async function undo(id, { actor = null, token = null, brandId = 'particle' } = {}) {
  await ensureTables();
  const { rows } = await db.query('SELECT * FROM studio_autoplan_log WHERE id = $1', [id]);
  const r = rows[0];
  if (!r || !['start', 'room'].includes(r.kind)) throw fail('Nothing to undo', 404);
  if (r.undone_at) throw fail('Already undone');
  const cfg = await getCreativeConfig(brandId);
  const now = (await liveOf(cfg, [String(r.item_id)]))[String(r.item_id)];
  if (!now || !sameDates(now.timeline, r.after)) throw fail('Its dates were changed since — not undone', 409);
  await require('./write').updateTask(cfg, { board: r.board, itemId: r.item_id, timeline: r.before || null }, { token });
  await db.query('UPDATE studio_autoplan_log SET undone_at = NOW(), undone_by = $2 WHERE id = $1', [id, actor]);
  return { ok: true, timeline: r.before };
}

/** The date changes of the last 7 days (done_by empty = the planner did it by itself, before 31 Dec 2026). */
async function recent({ days = 7, limit = 40 } = {}) {
  await ensureTables();
  const { rows } = await db.query(`SELECT id, at, kind, board, item_id, item_name, person_id, person_name, before, after, why, done_by, undone_at, undone_by
    FROM studio_autoplan_log WHERE kind IN ('start', 'room') AND at > NOW() - make_interval(days => $1) ORDER BY at DESC LIMIT $2`, [days, limit]);
  return rows;
}

module.exports = { DEFAULTS, getSettings, saveSettings, planStart, makeRoom, findWindow, latest, humanMoves, plan, stale, watch, run, suggestions, apply, dismiss, undo, recent, plannedDays };
