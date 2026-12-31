/**
 * What is locked in the database, by hand (on the server, inside the api container):
 *   node src/tools/vault.js status    counts only, never a value
 *   node src/tools/vault.js seal      lock what's still readable or locked the old way
 *   node src/tools/vault.js unlock    before going back to a version from before 31 Dec 2026
 */
const U = require('../lib/vaultUpkeep');
(async () => {
  const what = process.argv[2] || 'status';
  if (!['status', 'seal', 'unlock'].includes(what)) throw new Error('status, seal or unlock');
  if (!(await U.check()) && what !== 'status') throw new Error('The key doesn’t fit, nothing was changed');
  if (what === 'seal') console.log('seal', JSON.stringify(await U.sealAll()));
  if (what === 'unlock') console.log('unlock', JSON.stringify(await U.unlockAll()));
  console.log('status', JSON.stringify(await U.status()));
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
