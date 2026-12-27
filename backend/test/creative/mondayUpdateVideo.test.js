const test = require('node:test');
const assert = require('node:assert');
const media = require('../../src/lib/creative/media');

// A ticket with no Frame.io / Dropbox link: the video attached to a Monday update is its video (27 Dec 2026)
test('autoPick: no Frame.io / Dropbox → newest video attached to a Monday update', async () => {
  const mediaRefs = {
    newer: { kind: 'monday_asset', asset_id: '2', name: 'v2.mp4', in_update: true, item_id: 't1' },
    older: { kind: 'monday_asset', asset_id: '1', name: 'v1.mp4', in_update: true, item_id: 't1' },
  };
  const pick = await media.autoPick({ id: 't1', board: 'video', status: { label: 'Completed' }, media_refs: ['newer', 'older'] }, mediaRefs);
  assert.deepStrictEqual(pick, { refId: 'newer', key: '_', kind: 'video', source: 'monday' });
});

test('autoPick: Monday file-column attachments stay references — never picked', async () => {
  const mediaRefs = { ref: { kind: 'monday_asset', asset_id: '9', name: 'brief.mp4', item_id: 't2' } };
  const pick = await media.autoPick({ id: 't2', board: 'video', status: { label: 'Completed' }, media_refs: ['ref'] }, mediaRefs);
  assert.strictEqual(pick, null);
});

test('Snapshot: tickets without Frame.io / Dropbox get the videos from their Monday updates, newest first', async () => {
  const monday = require('../../src/lib/monday');
  const S = require('../../src/lib/creative/snapshot');
  const realQuery = monday.mondayQuery;
  const asked = [];
  monday.mondayQuery = async (q, vars) => {
    asked.push(vars.ids);
    return { items: [
      { id: '1', updates: [
        { created_at: '2026-12-27T13:08:27Z', assets: [{ id: '30', name: 'final.mp4', file_extension: '.mp4', created_at: '2026-12-27T13:08:24Z' }] },
        { created_at: '2026-12-20T10:00:00Z', assets: [{ id: '20', name: 'ref.png', file_extension: '.png' }, { id: '10', name: 'rough.mov', file_extension: '.MOV', created_at: '2026-12-20T09:59:00Z' }] },
      ] },
    ] };
  };
  try {
    const mk = (id, board, links = {}) => ({ id, board, status: { label: 'Completed', category: 'delivered' }, links: { frame: null, dropbox: null, figma: null, project: null, ...links }, assets: [], media_refs: [] });
    const items = {
      1: mk('1', 'video'),
      2: mk('2', 'video', { frame: 'https://f.io/AbC123' }),                              // has Frame.io — not looked up
      3: mk('3', 'design', { figma: 'https://www.figma.com/design/CCCCCCCCCCCC/x' }),     // design with Figma — not looked up
    };
    const warnings = [];
    assert.strictEqual(await S.videosFromUpdates(items, { deadline: Date.now() + 60000, warnings }), 1);
    assert.deepStrictEqual(asked, [['1']]);
    assert.deepStrictEqual(items[1].update_videos.map(v => v.asset_id), ['30', '10']);   // the picture is skipped
    const refs = {};
    S.registerMedia(items[1], refs);
    const first = refs[items[1].media_refs[0]];
    assert.strictEqual(first.in_update, true);
    assert.strictEqual(first.asset_id, '30');
    const media = require('../../src/lib/creative/media');
    const pick = await media.autoPick(items[1], refs);
    assert.strictEqual(pick.refId, items[1].media_refs[0]);
    assert.deepStrictEqual(warnings, []);
  } finally {
    monday.mondayQuery = realQuery;
  }
});
