// Storyboard and Shoot Mode are one board (Tomer, 2 Dec 2026: "isn't storyboard and shoot mode kind of the same now?").
// A scene without a frame of its own shows the first drawn frame of its shots, so drawing the shots fills the Scenes view.
// Same rule as backend lib/shoot.js sceneFrames (the share link gets it ready-made as script.scene_frames).

/** { scene_id: { url, shot_id, code } } — the first drawn shot of each scene. */
export function sceneFramesFromShoot(shoot) {
  const out = {};
  const shots = [...(shoot?.shots || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  for (const s of shots) {
    if (!s?.scene_id || out[s.scene_id] || !s.frame?.url || s.frame.drawing) continue;
    out[s.scene_id] = { url: s.frame.url, shot_id: s.id, code: s.code || '' };
  }
  return out;
}

/** The scenes, each without a frame given its first shot's frame (marked from_shot, for pins and the "Shot 1A" chip). */
export function withShotFrames(scenes, frames) {
  if (!frames || !Object.keys(frames).length) return scenes || [];
  return (scenes || []).map((sc) => {
    if ((sc.images || []).some((i) => i?.url)) return sc;
    const f = frames[sc.id];
    if (!f?.url) return sc;
    return { ...sc, images: [{ id: `shot-${f.shot_id}`, url: f.url, name: f.code ? `Shot ${f.code}` : 'Shot', from_shot: f.shot_id, from_shot_code: f.code }] };
  });
}
