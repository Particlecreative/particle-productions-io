// Storyboard and Shoot Mode are one board (Tomer, 2 Dec 2026: "isn't storyboard and shoot mode kind of the same now?").
// A scene without pictures of its own shows the drawn frames of its shots — in the Script view too (Tomer, 2 Dec 2026:
// "when a storyboard is created it should take the images for the script look", e.g. Neoroot 60: 21 frames drawn,
// the Script view's Visuals stayed empty).
// Same rule as backend lib/shoot.js sceneFrames (the share link gets it ready-made as script.scene_frames).

/** { scene_id: { url, shot_id, code, frames: [{ url, shot_id, code }] } } — url / shot_id / code are the first drawn shot. */
export function sceneFramesFromShoot(shoot) {
  const out = {};
  const shots = [...(shoot?.shots || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  for (const s of shots) {
    if (!s?.scene_id || !s.frame?.url || s.frame.drawing) continue;
    const f = { url: s.frame.url, shot_id: s.id, code: s.code || '' };
    if (!out[s.scene_id]) out[s.scene_id] = { ...f, frames: [] };
    out[s.scene_id].frames.push(f);
  }
  return out;
}

/** The frames a scene borrows from its shots (marked from_shot, for pins, the "Shot 1A" chip and no delete button). */
export function lentFrames(frames, sceneId) {
  const f = frames?.[sceneId];
  if (!f?.url) return [];
  return (f.frames?.length ? f.frames : [f]).filter((x) => x?.url).map((x) => ({
    id: `shot-${x.shot_id}`, url: x.url, name: x.code ? `Shot ${x.code}` : 'Shot', from_shot: x.shot_id, from_shot_code: x.code || '',
  }));
}

/** The scenes, each without pictures of its own given its shots' frames. */
export function withShotFrames(scenes, frames) {
  if (!frames || !Object.keys(frames).length) return scenes || [];
  return (scenes || []).map((sc) => {
    if ((sc.images || []).some((i) => i?.url)) return sc;
    const lent = lentFrames(frames, sc.id);
    return lent.length ? { ...sc, images: lent } : sc;
  });
}
