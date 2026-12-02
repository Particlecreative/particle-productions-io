// Script comments upgrade (2 Dec 2026): mention parsing, suggestion apply, frame pins, triage ("needs my reply"),
// who gets notified. Pure functions only — nothing here touches the database, the bell or Slack.
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/lib/scriptComments');

const U = {
  dan: '11111111-1111-4111-8111-111111111111',
  danB: '22222222-2222-4222-8222-222222222222',
  maya: '33333333-3333-4333-8333-333333333333',
  tom: '44444444-4444-4444-8444-444444444444',
};
const PEOPLE = [
  { id: U.dan, name: 'Dan Levi' },
  { id: U.danB, name: 'Dan Cohen' },
  { id: U.maya, name: 'Maya Ron' },
  { id: U.tom, name: 'Tom' },
];

test('mentions: full names, longest first, word boundaries, unique first names', () => {
  assert.deepEqual(C.parseMentions('@Dan Levi can you check?', PEOPLE), [U.dan]);
  assert.deepEqual(C.parseMentions('cc @dan cohen and @Maya Ron.', PEOPLE), [U.danB, U.maya]);
  assert.deepEqual(C.parseMentions('@Maya please', PEOPLE), [U.maya]);           // only one Maya → first name works
  assert.deepEqual(C.parseMentions('@Dan please', PEOPLE), []);                  // two Dans → ambiguous, nobody
  assert.deepEqual(C.parseMentions('mail tom@site.com', PEOPLE), []);            // e-mail, not a tag
  assert.deepEqual(C.parseMentions('@Tommy hi', PEOPLE), []);                    // runs on into a longer word
  assert.deepEqual(C.parseMentions('(@Tom) twice @Tom', PEOPLE), [U.tom]);       // once per person
  assert.deepEqual(C.parseMentions('no tags here', PEOPLE), []);
  assert.deepEqual(C.mergeMentions(['nope', U.tom, U.tom], '@Maya Ron', PEOPLE), [U.tom, U.maya]);
});

test('suggestions: cleaned, only on scene text fields, a no-op is refused', () => {
  const scenes = [{ id: 's1', what_we_see: 'A man walks in.' }];
  assert.deepEqual(C.cleanSuggestion({ scene_id: 's1', field: 'what_we_see', from: 'walks', to: 'strides' }, scenes),
    { scene_id: 's1', field: 'what_we_see', from: 'walks', to: 'strides' });
  assert.equal(C.cleanSuggestion({ scene_id: 's1', field: 'duration', from: '3', to: '4' }, scenes), null);
  assert.equal(C.cleanSuggestion({ scene_id: 'zz', field: 'what_we_see', from: 'a', to: 'b' }, scenes), null);
  assert.equal(C.cleanSuggestion({ scene_id: 's1', field: 'location', from: 'x ', to: ' x' }, scenes), null);
});

test('apply a suggestion: exact, across line breaks and entities, whole cell, empty cell, changed text', () => {
  const scenes = [
    { id: 's1', what_we_see: 'A man <b>walks</b> into the bar.<br>He smiles.', what_we_hear: 'VO: Tom &amp; Jerry<br>are back', location: '' },
    { id: 's2', what_we_see: 'Close up', what_we_hear: '', location: 'INT. BATHROOM - DAY' },
  ];
  // exact substring of the HTML
  let r = C.applySuggestion(scenes, { scene_id: 's1', field: 'what_we_see', from: 'into the bar', to: 'into a bright <bar>' });
  assert.equal(r.ok, true);
  assert.equal(r.scenes[0].what_we_see, 'A man <b>walks</b> into a bright &lt;bar&gt;.<br>He smiles.');
  assert.equal(scenes[0].what_we_see.includes('into the bar'), true, 'input not changed');
  // a selection that spans an inline tag and a line break
  r = C.applySuggestion(scenes, { scene_id: 's1', field: 'what_we_see', from: 'walks into the bar.\nHe smiles', to: 'runs out' });
  assert.equal(r.ok, true);
  assert.equal(r.scenes[0].what_we_see, 'A man <b>runs out</b>.');
  // & in the selection, &amp; in the HTML; a new line becomes <br>
  r = C.applySuggestion(scenes, { scene_id: 's1', field: 'what_we_hear', from: 'Tom & Jerry are back', to: 'They are back\nfor good' });
  assert.equal(r.ok, true);
  assert.equal(r.scenes[0].what_we_hear, 'VO: They are back<br>for good');
  // empty cell takes the suggestion
  r = C.applySuggestion(scenes, { scene_id: 's1', field: 'location', from: '', to: 'EXT. ROOF' });
  assert.equal(r.ok, true);
  assert.equal(r.scenes[0].location, 'EXT. ROOF');
  // text changed since → refused with the current text
  r = C.applySuggestion(scenes, { scene_id: 's2', field: 'location', from: 'INT. KITCHEN', to: 'INT. HALL' });
  assert.deepEqual(r, { ok: false, reason: 'text_changed', current: 'INT. BATHROOM - DAY' });
  r = C.applySuggestion(scenes, { scene_id: 'gone', field: 'location', from: 'a', to: 'b' });
  assert.equal(r.reason, 'scene_missing');
});

test('frame pins: clamped 0–1, must say which frame', () => {
  assert.deepEqual(C.cleanAnchor({ kind: 'frame', scene_id: 's1', x: 0.123456, y: 1.4 }), { kind: 'frame', x: 0.1235, y: 1, scene_id: 's1' });
  assert.deepEqual(C.cleanAnchor({ kind: 'frame', shot_id: 'sh3', image_index: 1, x: -2, y: 0.5, image_url: 'javascript:alert(1)' }),
    { kind: 'frame', x: 0, y: 0.5, shot_id: 'sh3', image_index: 1 });
  assert.equal(C.cleanAnchor({ kind: 'frame', x: 0.5, y: 0.5 }), null);
  assert.equal(C.cleanAnchor({ kind: 'text', scene_id: 's1', x: 0.5, y: 0.5 }), null);
  assert.equal(C.cleanAnchor(null), null);
});

const at = (min) => new Date(Date.UTC(2026, 11, 2, 9, min)).toISOString();
const meDan = { id: U.dan, name: 'Dan Levi' };

test('triage: mentions, assignments and replies to my threads that I have not answered', () => {
  // Maya tags me → needs my reply; after I answer it doesn't
  const t1 = { id: 'c1', status: 'open', author_name: 'Maya Ron', author_user_id: U.maya, mentions: [U.dan], created_at: at(1) };
  assert.deepEqual(C.triage(t1, [], meDan).reasons, ['mention']);
  const answered = [{ id: 'r1', author_user_id: U.dan, author_name: 'Dan Levi', created_at: at(5) }];
  assert.equal(C.triage(t1, answered, meDan).needs_reply, false);
  assert.equal(C.triage(t1, answered, meDan).mentioned, true);
  // tagged again after my answer → back in the list
  const again = [...answered, { id: 'r2', author_user_id: U.maya, mentions: [U.dan], created_at: at(9) }];
  assert.deepEqual(C.triage(t1, again, meDan).reasons, ['mention']);

  // assigned to me by someone else, I haven't written since
  const t2 = { id: 'c2', status: 'open', author_user_id: U.maya, assignee_id: U.dan, assigned_by_name: 'Maya Ron', assigned_at: at(3), created_at: at(2), mentions: [] };
  assert.deepEqual(C.triage(t2, [], meDan).reasons, ['assigned']);
  assert.equal(C.triage(t2, [], meDan).assigned, true);
  assert.equal(C.triage({ ...t2, assigned_by_name: 'Dan Levi' }, [], meDan).needs_reply, false);   // I assigned myself

  // my thread (old comment, matched by name), someone replied after me
  const t3 = { id: 'c3', status: 'open', author_name: 'dan levi', created_at: at(1), mentions: [] };
  assert.deepEqual(C.triage(t3, [{ id: 'r', author_name: 'Tom', author_user_id: U.tom, created_at: at(4) }], meDan).reasons, ['reply']);
  assert.equal(C.triage(t3, [], meDan).needs_reply, false);
  assert.equal(C.triage(t3, [], meDan).mine, true);

  // resolved threads never need a reply; other people's threads don't either
  assert.equal(C.triage({ ...t1, status: 'resolved' }, [], meDan).needs_reply, false);
  assert.equal(C.triage({ id: 'c4', status: 'open', author_user_id: U.maya, mentions: [], created_at: at(1) }, [], meDan).involved, false);

  const threads = [t1, t2, t3, { ...t1, id: 'c9', status: 'resolved' }].map(t => ({ ...t, triage: C.triage(t, [], meDan) }));
  assert.deepEqual(C.tabCounts(threads), { needs_reply: 2, assigned: 1, open: 3, resolved: 1 });
});

test('threadify: replies under their thread, oldest first', () => {
  const rows = [
    { id: 'a', created_at: at(1) },
    { id: 'r2', parent_comment_id: 'a', created_at: at(5) },
    { id: 'r1', parent_comment_id: 'a', created_at: at(3) },
    { id: 'b', created_at: at(2) },
  ];
  const out = C.threadify(rows);
  assert.deepEqual(out.map(t => [t.id, t.replies.map(r => r.id)]), [['a', ['r1', 'r2']], ['b', []]]);
});

test('who gets notified: one per person, strongest reason, never the actor, only new tags on edit', () => {
  const comment = { id: 'c', mentions: [U.maya, U.tom], assignee_id: U.maya };
  assert.deepEqual(C.recipients({ comment, actorId: U.tom }), [{ userId: U.maya, reason: 'mention', type: 'mention' }]);
  // a reply notifies the thread's author and assignee
  const parent = { id: 'p', author_user_id: U.dan, assignee_id: U.danB };
  assert.deepEqual(C.recipients({ comment: { id: 'r', mentions: [] }, parent, actorId: U.maya }).map(r => [r.userId, r.reason]),
    [[U.dan, 'reply'], [U.danB, 'reply']]);
  // an edit that adds one tag → only the new one
  assert.deepEqual(C.recipients({ comment: { id: 'c', mentions: [U.maya, U.dan] }, prevMentions: [U.maya], actorId: U.tom, created: false }).map(r => r.userId), [U.dan]);
  // a new assignee only when it changed
  assert.deepEqual(C.recipients({ comment: { id: 'c', mentions: [], assignee_id: U.dan }, prevAssignee: U.dan, created: false }), []);
  // a guest's comment on a share link → the script's owner
  assert.deepEqual(C.recipients({ comment: { id: 'g', mentions: [] }, script: { created_by: U.tom }, via: 'share' }), [{ userId: U.tom, reason: 'share', type: 'comment' }]);
  assert.match(C.messageFor('assigned', { actor: 'Maya', title: 'Hunt 30s', text: 'tighten the VO', due: '2026-12-05' }), /Maya assigned you a comment on “Hunt 30s” · due 2026-12-05: “tighten the VO”/);
  assert.equal(C.linkFor('abc', 'c1'), '/scripts?script_id=abc&comments=1&comment=c1');
});

test('guest keys and dates', () => {
  assert.equal(C.keyHash('short'), null);
  assert.equal(C.keyHash('k_0123456789abcdef').length, 64);
  assert.equal(C.cleanDate('2026-12-05T10:00:00Z'), '2026-12-05');
  assert.equal(C.cleanDate('next week'), null);
  assert.equal(C.plainText('A&nbsp;<b>b</b><br>c &amp; d'), 'A b\nc & d');
});

test('a guest can tag only the studio people already on the script', () => {
  const [A, B, M, D] = [U.dan, U.danB, U.maya, U.tom];
  const ids = C.involvedIds({
    script: { created_by: A },
    comments: [{ author_user_id: B, assignee_id: null, mentions: [M] }, { author_user_id: null, assignee_id: D, mentions: ['not-a-uuid'] }, { author_user_id: B }],
  });
  assert.deepEqual(ids.sort(), [A, B, M, D].sort());
  assert.deepEqual(C.involvedIds({}), []);
  // the guest's explicit ids are kept only when they are in that list
  const ppl = [{ id: A, name: 'Dana Cohen' }];
  assert.deepEqual(C.mergeMentions([A, B], 'hi @Dana Cohen', ppl), [A]);
});
