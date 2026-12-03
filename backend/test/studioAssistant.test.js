// 26 Nov 2026 — the Studio assistant: Claude picks the tasks and the kind of change, the dates are computed here.
//   cd backend && node --test test/studioAssistant.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../src/lib/studio/assistant');
const { creativeMay, growthMay } = require('../src/middleware/auth');
const A = require('../src/lib/activity');

// Thu 26 Nov 2026 is "today"; next week = Sun 29 Nov – Sat 5 Dec, the week after = Sun 6 – Sat 12 Dec
const TODAY = '2026-11-26';
const tasks = [
  { id: '11', board: 'video', title: 'Cut A', people: ['p1'], timeline: { from: '2026-11-29', to: '2026-12-01' }, deadline: '2026-12-02', status: 'Working' },
  { id: '12', board: 'video', title: 'Cut B', people: ['p1'], timeline: { from: '2026-12-03', to: '2026-12-03' }, deadline: null, status: 'Pending' },
  { id: '13', board: 'design', title: 'Banner', people: ['p2'], timeline: null, deadline: '2026-12-01', status: 'Working' },
];
const opts = { peopleIds: ['p1', 'p2', 'p3'], statuses: { video: ['Working', 'Review', 'Pending'], design: ['Working', 'Quality Check'] } };
const op = (o) => ({ task_ids: [], summary: '', shift: null, deadline_shift: null, start_on: null, set_timeline: null, set_deadline: null, clear_deadline: false, unschedule: false, assign_to: null, add_people: [], remove_people: [], status: null, update: null, mention_people: false, ...o });

test('“Move Omri’s tasks from next week to the week after, deadlines accordingly” → +7 days on timelines and deadlines', () => {
  const week = { amount: 7, unit: 'days' };
  const ch = S.changesFor([op({ task_ids: ['11', '12'], shift: week, deadline_shift: week })], tasks, opts);
  assert.deepEqual(ch.find(c => c.id === '11').next, { timeline: { from: '2026-12-06', to: '2026-12-08' }, deadline: '2026-12-09' });
  assert.deepEqual(ch.find(c => c.id === '11').before, { timeline: { from: '2026-11-29', to: '2026-12-01' }, deadline: '2026-12-02' });
  // no deadline → only the timeline moves
  assert.deepEqual(ch.find(c => c.id === '12').next, { timeline: { from: '2026-12-10', to: '2026-12-10' } });
});

test('Workdays skip Friday and Saturday; start_on keeps the task’s length in workdays', () => {
  assert.equal(S.addWorkdays('2026-12-03', 1), '2026-12-06');   // Thu + 1 workday = Sun
  assert.equal(S.addWorkdays('2026-12-06', -1), '2026-12-03');  // Sun − 1 = Thu
  assert.equal(S.workLength('2026-12-03', '2026-12-07'), 3);    // Thu, Sun, Mon
  const ch = S.changesFor([op({ task_ids: ['11'], start_on: '2026-12-03' })], tasks, opts);   // 3-workday task from Thu
  assert.deepEqual(ch[0].next.timeline, { from: '2026-12-03', to: '2026-12-07' });
  const fri = S.changesFor([op({ task_ids: ['12'], start_on: '2026-12-04' })], tasks, opts);  // a Friday start → Sunday
  assert.deepEqual(fri[0].next.timeline, { from: '2026-12-06', to: '2026-12-06' });
});

test('People, statuses and deadlines — only known ids and real statuses; an empty assign never unassigns', () => {
  const ch = S.changesFor([op({ task_ids: ['11'], assign_to: ['p3'], status: 'Review' })], tasks, opts);
  assert.deepEqual(ch[0].next, { people: ['p3'], status: 'Review' });
  assert.equal(S.changesFor([op({ task_ids: ['11'], assign_to: [] })], tasks, opts).length, 0);
  assert.equal(S.changesFor([op({ task_ids: ['11'], assign_to: ['ghost'] })], tasks, opts).length, 0);
  assert.equal(S.changesFor([op({ task_ids: ['13'], status: 'Review' })], tasks, opts).length, 0);   // not a design status
  assert.deepEqual(S.changesFor([op({ task_ids: ['13'], add_people: ['p1'] })], tasks, opts)[0].next.people, ['p2', 'p1']);
  assert.deepEqual(S.changesFor([op({ task_ids: ['13'], clear_deadline: true })], tasks, opts)[0].next, { deadline: null });
  assert.deepEqual(S.changesFor([op({ task_ids: ['11'], unschedule: true })], tasks, opts)[0].next, { timeline: null });
});

test('Unknown task ids and no-op changes are dropped; a task without a timeline ignores a shift', () => {
  assert.equal(S.changesFor([op({ task_ids: ['999'], shift: { amount: 7, unit: 'days' } })], tasks, opts).length, 0);
  assert.equal(S.changesFor([op({ task_ids: ['13'], shift: { amount: 7, unit: 'days' } })], tasks, opts).length, 0);
  assert.equal(S.changesFor([op({ task_ids: ['11'], status: 'Working' })], tasks, opts).length, 0);
});

test('The calendar names the weeks so Claude never computes weekdays', () => {
  const cal = S.calendar(TODAY);
  assert.match(cal, /this week: Sun 2026-11-22, .*Thu 2026-11-26 \(today\)/);
  assert.match(cal, /next week: Sun 2026-11-29,/);
  assert.match(cal, /the week after next: Sun 2026-12-06,/);
});

test('ask(): sends the request with the data, reads the JSON answer, returns computed changes (Claude mocked)', async () => {
  let sent = null;
  const client = { beta: { messages: { stream: (req) => { sent = req; return { finalMessage: async () => ({ stop_reason: 'end_turn', usage: {}, content: [{ type: 'text', text: JSON.stringify({
    reply: 'Moved Omri’s 2 tasks to the week after and pushed the deadline a week.', question: null,
    operations: [op({ task_ids: ['11', '12', 'nope'], summary: 'Omri: next week → week after', shift: { amount: 7, unit: 'days' }, deadline_shift: { amount: 7, unit: 'days' } })],
  }) }] }) }; } } } };
  const out = await S.ask({
    message: 'Move all of Omri’s tasks from next week to the week after and change the deadlines accordingly',
    people: [{ id: 'p1', name: 'Omri Test', division: 'video' }, { id: 'p2', name: 'Dana Test', division: 'design' }],
    tasks, statuses: opts.statuses, history: [{ role: 'user', text: 'hi' }, { role: 'assistant', text: 'Hi!' }],
  }, { client, today: TODAY });
  assert.equal(out.changes.length, 2);
  assert.equal(out.question, null);
  assert.deepEqual(out.summaries, ['Omri: next week → week after']);
  assert.equal(sent.model, 'claude-opus-5-5');
  assert.equal(sent.output_config.format.type, 'json_schema');
  const lastMsg = sent.messages[sent.messages.length - 1];
  assert.equal(lastMsg.role, 'user');
  assert.match(lastMsg.content, /<tasks>[\s\S]*11 \| video \| Cut A \| people: Omri Test/);
  assert.match(lastMsg.content, /<request>Move all of Omri/);
  assert.equal(sent.messages[0].role, 'user');
});

test('ask(): a question back means no changes; an empty message or no tasks is refused', async () => {
  const client = { beta: { messages: { stream: () => ({ finalMessage: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ reply: '', question: 'Omri Levi or Omri Cohen?', operations: [op({ task_ids: ['11'], unschedule: true })] }) }] }) }) } } };
  const out = await S.ask({ message: 'clear omri', people: [{ id: 'p1', name: 'X' }], tasks }, { client, today: TODAY });
  assert.equal(out.changes.length, 0);
  assert.equal(out.question, 'Omri Levi or Omri Cohen?');
  await assert.rejects(S.ask({ message: '  ', tasks }, { client }), /Write what you want/);
  await assert.rejects(S.ask({ message: 'move', tasks: [] }, { client }), /No tasks loaded/);
});

test('Access: editors and admins only — not the creative team or Growth; asking gets a Team activity line', () => {
  assert.equal(creativeMay('POST', '/api/studio/assistant'), false);
  assert.equal(growthMay('POST', '/api/studio/assistant'), false);
  assert.deepEqual(A.labelFor('POST', '/api/studio/assistant'), { kind: 'studio_assistant', label: 'Asked the Studio assistant', ref: null });
});

test('Updates (3 Dec 2026): “write an update on each one of those” → one update per task, tagging the people only when asked; nothing else changes', () => {
  const ups = S.updatesFor([
    op({ task_ids: ['11', '12', '99'], update: 'Can you send a status on this today?', mention_people: true }),
    op({ task_ids: ['13'], update: 'The client approved the copy — go ahead with the final.' }),
    op({ task_ids: ['11'], update: '' }),
  ], tasks);
  assert.deepEqual(ups.map(u => [u.id, u.mention]), [['11', ['p1']], ['12', ['p1']], ['13', []]], 'unknown ids skipped; mentions only when asked');
  assert.equal(ups[2].text, 'The client approved the copy — go ahead with the final.');
  // an update alone moves nothing
  assert.deepEqual(S.changesFor([op({ task_ids: ['11'], update: 'Status?' })], tasks, opts), []);
  // the same update twice on a task is posted once; at most MAX_UPDATES per request
  assert.equal(S.updatesFor([op({ task_ids: ['11', '11'], update: 'x' }), op({ task_ids: ['11'], update: 'x' })], tasks).length, 1);
  const many = Array.from({ length: 60 }, (_, i) => ({ id: String(100 + i), board: 'video', title: `T${i}`, people: [] }));
  assert.equal(S.updatesFor([op({ task_ids: many.map(t => t.id), update: 'Hi' })], many).length, S.MAX_UPDATES);
  // the schema asks for both new fields on every operation
  const req = S.SCHEMA.properties.operations.items.required;
  assert.ok(req.includes('update') && req.includes('mention_people'));
});
