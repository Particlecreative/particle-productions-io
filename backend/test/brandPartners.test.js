// Brand partners (Tomer, 2 Dec 2026): Efi & Roei for Clearstep, Levitas, Blurr and Biomella — "they are not Particle,
// they are other brands that ask tickets from the Particle studio".
const test = require('node:test');
const assert = require('node:assert/strict');
const { brandMay } = require('../src/middleware/auth');
const { rulesFor, keepTicket } = require('../src/lib/studio/brandTickets');

test('Brand gate: their tickets, New ticket, the Ads Library, Monday and notifications are open', () => {
  const ok = [
    ['GET', '/api/auth/me'], ['GET', '/api/notifications'], ['GET', '/api/notifications/settings'], ['PUT', '/api/notifications/settings'],
    ['GET', '/api/brands'], ['GET', '/api/settings/particle'], ['GET', '/api/me/onboarding'], ['GET', '/api/me/monday'], ['POST', '/api/me/monday/token'],
    ['GET', '/api/studio/brand-requests'], ['GET', '/api/studio/brand-library'], ['GET', '/api/studio/thumbs'], ['GET', '/api/studio/ticket-form'],
    ['GET', '/api/studio/items/123/updates'], ['GET', '/api/studio/items/123/activity'], ['POST', '/api/studio/items/123/updates'],
    ['POST', '/api/studio/items/123/updates/9/like'], ['PUT', '/api/studio/items/123/updates/9'],
    ['POST', '/api/studio/ticket/draft'], ['POST', '/api/studio/ticket/plan'], ['POST', '/api/studio/ticket/files'], ['POST', '/api/studio/ticket/submit'],
    ['GET', '/api/growth/afterlife-pass'],
  ];
  for (const [m, p] of ok) assert.ok(brandMay(m, p), `${m} ${p} should be allowed`);
});

test('Brand gate: Particle’s studio, money, HR, Medium, TV, On Air and productions are closed', () => {
  const no = [
    ['GET', '/api/studio/dashboard'], ['GET', '/api/studio/campaigns'], ['GET', '/api/studio/my-requests'], ['GET', '/api/studio/campaign-groups'],
    ['PATCH', '/api/studio/items/123'], ['PATCH', '/api/studio/items/123/link'], ['DELETE', '/api/studio/items/123/updates/9'],
    ['GET', '/api/medium/briefs'], ['POST', '/api/medium/generate'], ['GET', '/api/productions'], ['GET', '/api/library'], ['GET', '/api/onair/tv'],
    ['GET', '/api/growth/productions'], ['GET', '/api/hr/me'], ['POST', '/api/hr/me/clock-in'], ['GET', '/api/line-items'], ['GET', '/api/invoices'],
    ['GET', '/api/users'], ['GET', '/api/scripts'], ['GET', '/api/finance/dashboard'], ['GET', '/api/creative-reports'], ['GET', '/api/timetrack/me'],
  ];
  for (const [m, p] of no) assert.equal(brandMay(m, p), false, `${m} ${p} should be refused`);
});

test('Brand tickets: one Monday filter per board — the Brands column, the brand in the name or old Brand text, or asked by the team', () => {
  const meta = { columns: { req: {}, bs: {}, bt: {} }, statusMaps: { bs: { byLabel: { blurr: 3, biomella: 7, particle: 0 } } } };
  const r = rulesFor({ columns: { requested_by: 'req', brand_status: 'bs', brand: 'bt' }, meta, brands: ['Biomella', 'Blurr'], teamIds: ['11', '22'] });
  assert.deepEqual(r[0], { column_id: 'req', compare_value: ['person-11', 'person-22'], operator: 'any_of' });
  assert.deepEqual(r[1], { column_id: 'bs', compare_value: [7, 3], operator: 'any_of' });
  assert.deepEqual(r.slice(2).map(x => [x.column_id, x.compare_value[0]]), [['name', 'Biomella'], ['bt', 'Biomella'], ['name', 'Blurr'], ['bt', 'Blurr']]);
  // a board without those columns: only the name rules
  assert.deepEqual(rulesFor({ columns: {}, meta: { columns: {} }, brands: ['Levitas'], teamIds: [] }), [{ column_id: 'name', compare_value: ['Levitas'], operator: 'contains_text' }]);
});

test('Brand tickets: only their brands — plus a ticket the team asked for that names no brand; never Particle’s', () => {
  const ctx = { brands: ['Blurr', 'Biomella'], teamIds: ['11'] };
  assert.equal(keepTicket({ brand: { label: 'Blurr', source: 'column' }, requested_by: ['99'] }, ctx), true, 'their brand, anyone asked');
  assert.equal(keepTicket({ brand: { label: 'Particle', source: 'column' }, requested_by: ['11'] }, ctx), false, 'Particle, even if they asked');
  assert.equal(keepTicket({ brand: { label: 'Particle', source: 'default' }, requested_by: ['11'] }, ctx), true, 'no brand named, the team asked');
  assert.equal(keepTicket({ brand: { label: 'Particle', source: 'default' }, requested_by: ['99'] }, ctx), false, 'no brand named, someone else asked');
  assert.equal(keepTicket({ brand: { label: 'Ashford', source: 'name' }, requested_by: [] }, ctx), false);
});

test('New ticket: a Google Doc open to anyone with the link is read through Google’s text export; a private one is not', async () => {
  const { publicGoogleText, cantOpen } = require('../src/lib/studio/sources');
  const real = global.fetch;
  const seen = [];
  try {
    global.fetch = async (url) => { seen.push(url); return new Response('BRIEF: 3 statics for Blurr, 1080x1350, headline “See less, live more”', { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8' } }); };
    assert.match(await publicGoogleText('document', 'abcdefghijklmnopqrstuvwx'), /3 statics for Blurr/);
    assert.equal(seen[0], 'https://docs.google.com/document/d/abcdefghijklmnopqrstuvwx/export?format=txt');
    await publicGoogleText('spreadsheets', 'abcdefghijklmnopqrstuvwx');
    assert.match(seen[1], /spreadsheets\/d\/.+\/export\?format=csv$/);
    global.fetch = async () => new Response('<html>Sign in</html>', { status: 200, headers: { 'content-type': 'text/html' } });
    assert.equal(await publicGoogleText('document', 'abcdefghijklmnopqrstuvwx'), null, 'Google’s sign-in page is not the doc');
  } finally { global.fetch = real; }
  assert.match(cantOpen('cp@example.com'), /Anyone with the link can view.*share it with cp@example\.com/);
});

test('New ticket: when Monday refuses the person’s own account ("User unauthorized to perform action"), CP’s account creates it', async () => {
  const { asPerson } = require('../src/lib/studio/write');
  const calls = [];
  const run = async (token) => {
    calls.push(token);
    if (token) throw Object.assign(new Error('User unauthorized to perform action'), { name: 'MondayError' });
    return { id: '123' };
  };
  const done = await asPerson('their-token', run);
  assert.deepEqual(calls, ['their-token', null]);
  assert.equal(done.result.id, '123');
  assert.equal(done.as_user, false);
  assert.match(done.refused, /unauthorized/);
  // a real problem (a bad value) is not hidden
  await assert.rejects(asPerson('t', async () => { throw new Error('ColumnValueException: invalid date'); }), /invalid date/);
});

test('New ticket: a column Monday refuses is left out (and named) — the ticket is still filled with the rest', async () => {
  const monday = require('../src/lib/monday');
  const { fillColumns, FIELDS } = require('../src/lib/studio/tickets');
  const real = monday.mondayQuery;
  const sent = [];
  const brandCol = FIELDS.video.find(f => f.key === 'brand').col;
  try {
    monday.mondayQuery = async (q, vars) => {
      const vals = JSON.parse(vars.vals);
      sent.push(Object.keys(vals)[0]);
      if (vals[brandCol]) throw Object.assign(new Error('User unauthorized to perform action'), { name: 'MondayError' });
      return { change_multiple_column_values: { id: vars.item } };
    };
    const r = await fillColumns('1', '99', { text_a: 'x', [brandCol]: { index: 5 }, date_b: { date: '2026-12-09' } }, 'video');
    assert.deepEqual(sent, ['text_a', brandCol, 'date_b'], 'every column is tried, one at a time');
    assert.deepEqual(r.skipped, ['Brand']);
  } finally { monday.mondayQuery = real; }
});
