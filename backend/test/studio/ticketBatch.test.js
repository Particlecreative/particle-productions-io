// 30 Nov 2026 — several tickets from one request: the planner decides the batch (one / several / ask), each ticket is
// then drafted on its own with its slice of the request. Runs the real lib/studio/tickets.js with a stand-in Claude.
//   cd backend && node --test test/studio/ticketBatch.test.js
const test = require('node:test');
const assert = require('node:assert/strict');

const calls = [];
let answer = {};
const anthropic = require('../../src/lib/anthropic');
anthropic.getAnthropic = () => ({
  beta: { messages: { stream: (body) => { calls.push(body); return { finalMessage: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(typeof answer === 'function' ? answer(body) : answer) }] }) }; } } },
});
const sources = require('../../src/lib/studio/sources');
sources.gather = async () => ({ blocks: [], summary: [] });
const T = require('../../src/lib/studio/tickets');

const user = (content) => [{ role: 'user', content }];

test('A list of different pieces becomes several tickets — each with its board, its own focus and only its files', async () => {
  calls.length = 0;
  answer = { mode: 'multi', reply: 'I’ll make 3 tickets.', choices: ['ignored'], tickets: [
    { ref: -1, title: 'Gravité Meta Static | Sticky Note', board: 'design', focus: 'Gravité static, 1x1 + 4x5, due Thursday.', update: true, files: ['ref.png', 'not-attached.pdf'] },
    { ref: -1, title: 'NeoRoot UGC Edit — 3 Hooks', board: 'video', focus: 'NeoRoot UGC edit from the creator footage, 3 hooks, 9x16.', update: true, files: [] },
    { ref: -1, title: 'Black Friday Hero Banner', board: 'banana', focus: 'Website hero banner.', update: false, files: [] },
  ] };
  const plan = await T.planTickets({ messages: user('1. Gravité static 1x1+4x5 by Thursday\n2. NeoRoot UGC edit, 3 hooks\n3. BF hero banner'), batch: [], userName: 'Tomer', files: [], fileNames: ['ref.png'] });
  assert.equal(plan.mode, 'multi');
  assert.deepEqual(plan.choices, []);                                        // choices only when asking
  assert.equal(plan.tickets.length, 3);
  assert.equal(plan.tickets[0].title, 'Gravité Meta Static Sticky Note');     // no | or / in a ticket name
  assert.deepEqual(plan.tickets[0].files, ['ref.png']);                     // only files that were attached
  assert.equal(plan.tickets[2].board, 'video');                             // unknown board → video
  assert.equal(plan.tickets[2].update, true);                               // a new ticket is always written
  const sent = calls[0];
  assert.match(sent.system[0].text, /One ticket = one piece of work/);
  assert.equal(sent.output_config.format.type, 'json_schema');
  assert.match(sent.messages.at(-1).content, /"current_batch":\[\]/);
});

test('Unclear → one ticket plus a question with choices; a one-ticket "multi" is single; refs stay unique; at most 8', () => {
  const ask = T.cleanPlan({ mode: 'ask', reply: 'Three different statics, or one with 3 versions?', choices: ['3 separate tickets', 'One ticket, 3 versions', 'x', 'y'], tickets: [{ ref: -1, title: 'BF statics', board: 'design', focus: '', update: true, files: [] }] });
  assert.equal(ask.mode, 'ask');
  assert.equal(ask.tickets.length, 1);
  assert.deepEqual(ask.choices, ['3 separate tickets', 'One ticket, 3 versions', 'x']);
  assert.equal(T.cleanPlan({ mode: 'multi', tickets: [{ ref: -1, title: 'A', board: 'video', focus: '', update: true, files: [] }] }).mode, 'single');
  const refs = T.cleanPlan({ mode: 'multi', tickets: [{ ref: 0, title: 'A', board: 'video' }, { ref: 0, title: 'B', board: 'video' }, { ref: 7, title: 'C', board: 'design' }] }, { batchSize: 2 });
  assert.deepEqual(refs.tickets.map(t => t.ref), [0, -1, -1]);            // ref 0 used once; 7 doesn't exist
  const many = T.cleanPlan({ mode: 'multi', tickets: Array.from({ length: 12 }, (_, i) => ({ ref: -1, title: `T${i}`, board: 'video' })) });
  assert.equal(many.tickets.length, T.MAX_BATCH);
  assert.equal(T.cleanPlan({}).tickets.length, 1);                         // nothing usable → one empty ticket
});

test('A follow-up about one ticket of a batch only updates that one (the batch is sent to the planner)', async () => {
  calls.length = 0;
  answer = { mode: 'multi', reply: '', choices: [], tickets: [
    { ref: 0, title: 'Gravité Static', board: 'design', focus: 'x', update: false, files: [] },
    { ref: 1, title: 'NeoRoot UGC', board: 'video', focus: 'now 15s', update: true, files: [] },
  ] };
  const plan = await T.planTickets({ messages: user('make the NeoRoot one 15s'), batch: [{ title: 'Gravité Static', board: 'design', ready: true }, { title: 'NeoRoot UGC', board: 'video', ready: false }] });
  assert.deepEqual(plan.tickets.map(t => [t.ref, t.update]), [[0, false], [1, true]]);
  assert.match(calls[0].messages.at(-1).content, /"current_batch":\[\{"ref":0,"title":"Gravité Static","board":"design","ready":true\}/);
});

test('Each ticket of a batch is drafted with only its slice: the batch note names it and the others', async () => {
  calls.length = 0;
  const form = { boards: { video: { fields: [{ key: 'task_name', label: 'Task name', required: true, type: 'text' }] }, design: { fields: [{ key: 'task_name', label: 'Task name', required: true, type: 'text' }] } } };
  answer = { reply: 'Ticket 2 ready.', board: 'video', fields: { ...T.emptyFields(), task_name: 'NeoRoot UGC Edit' }, missing: [], ready: true };
  const out = await T.draftTicket({ form, messages: user('1. Gravité static\n2. NeoRoot UGC edit'), draft: T.emptyFields(), board: 'video', userName: 'Tomer',
    batch: { index: 1, total: 2, title: 'NeoRoot UGC Edit', focus: 'NeoRoot UGC edit, 3 hooks.', others: ['Gravité Static'] } });
  assert.equal(out.fields.task_name, 'NeoRoot UGC Edit');
  const last = calls[0].messages.at(-1).content;
  assert.match(last, /Write ONLY ticket 2 of 2: "NeoRoot UGC Edit" — NeoRoot UGC edit, 3 hooks\./);
  assert.match(last, /don't put their work in this one: "Gravité Static"/);
  assert.equal(T.batchNote(null), '');
  assert.equal(T.batchNote({ total: 1 }), '');                              // one ticket: no note
});
