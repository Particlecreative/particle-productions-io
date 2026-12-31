/**
 * Opens a locked CP database backup. Works on any computer with Node 20: this file + lib/vault.js, no database, no other packages.
 *
 *   node src/tools/openBackup.js cp-2027-01-05.sql.gz.enc            → cp-2027-01-05.sql.gz
 *
 * It asks for the recovery key (or takes it from RECOVERY_KEY). The whole way back is in docs/restore-backup.md.
 */
const fs = require('fs');
const { pipeline } = require('stream/promises');
const { openStream } = require('../lib/vault');

function ask(question) {
  return new Promise((resolve) => {
    const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl.question(question, (a) => { rl.close(); process.stdout.write('\n'); resolve(a); });
    rl._writeToOutput = () => {};   // what is typed doesn't show
  });
}

async function open(from, to, key) {
  const part = `${to}.part`;
  try {
    await pipeline(fs.createReadStream(from), openStream(key), fs.createWriteStream(part, { mode: 0o600 }));
    fs.renameSync(part, to);
  } catch (e) { fs.rmSync(part, { force: true }); throw e; }   // never leave half a file, or one that isn't what CP wrote
  return to;
}

if (require.main === module) {
  (async () => {
    const from = process.argv[2];
    if (!from) { console.log('node src/tools/openBackup.js <file.sql.gz.enc> [where to]'); process.exit(1); }
    const to = process.argv[3] || (from.endsWith('.enc') ? from.slice(0, -4) : `${from}.sql.gz`);
    if (fs.existsSync(to)) throw new Error(`${to} is already there`);
    console.log('Opened:', await open(from, to, process.env.RECOVERY_KEY || await ask('Recovery key: ')));
  })().catch((e) => { console.error(e.message); process.exit(1); });
}
module.exports = { open };
