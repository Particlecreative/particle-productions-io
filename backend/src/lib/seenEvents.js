/**
 * Which Monday changes were already handled (Captain's autopilot and the studio planner both read the activity log every
 * 2 minutes, with a 5-minute overlap). Newest first, capped. Until 30 Dec 2026 the cap kept the OLD end of the list: past
 * 300 ids the newest change fell off, so it was handled again every 2 minutes until another one came in (6,983 runs for 517
 * real changes in a month). Everything just fetched is always kept, then the newest of what was known. Pure — tested.
 */
function nextSeen(events, seen, max = 1000) {
  const now = (events || []).map(e => e?.id).filter(Boolean);
  return [...new Set([...now, ...(seen || [])])].slice(0, Math.max(max, now.length));
}
module.exports = { nextSeen };
