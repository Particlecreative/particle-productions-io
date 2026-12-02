// Slack DMs for CP notifications (2 Dec 2026).   cd backend && node --test test/slackDm.test.js
const test = require('node:test');
const assert = require('node:assert/strict');

test('the DM text links back to CP with a full address', () => {
  const { format } = require('../src/lib/notify/slackDm');
  assert.match(format('Dana tagged you on “Face Cream”', '/scripts?script_id=1'), /^Dana tagged you on “Face Cream”\n<https:\/\/[^|]+\/scripts\?script_id=1\|Open in CP>$/);
  assert.equal(format('Plain', null), 'Plain');
});

test('no bot token → nothing is sent and nothing throws', async () => {
  const saved = process.env.SLACK_BOT_TOKEN; delete process.env.SLACK_BOT_TOKEN;
  const { dmUsers, _reset } = require('../src/lib/notify/slackDm');
  _reset();
  assert.equal(await dmUsers(['u1'], 'hi', '/x'), 0);
  if (saved) process.env.SLACK_BOT_TOKEN = saved;
});

test('a missing scope turns lookups off once instead of failing every message', async () => {
  process.env.SLACK_BOT_TOKEN = 'test-token';
  const realFetch = global.fetch; let calls = 0;
  global.fetch = async () => { calls++; return { json: async () => ({ ok: false, error: 'missing_scope' }) }; };
  const { slackIdFor, _reset } = require('../src/lib/notify/slackDm');
  _reset();
  assert.equal(await slackIdFor('someone@example.test'), null);
  assert.equal(await slackIdFor('other@example.test'), null);
  assert.equal(calls, 1, 'the second lookup is skipped');
  global.fetch = realFetch; delete process.env.SLACK_BOT_TOKEN;
});
