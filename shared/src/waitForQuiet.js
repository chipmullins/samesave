// Many games keep writing their save for a few seconds after the window
// closes. This waits until the folder's fingerprint stops changing for
// quietMs (default 5 seconds), so we never upload a half-written save.
const { folderHashOrNull } = require('./hashFolder');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForQuiet(folder, { quietMs = 5000, checkEveryMs = 1000, timeoutMs = 120000 } = {}) {
  const started = Date.now();
  let last = await folderHashOrNull(folder);
  let stableSince = Date.now();

  while (Date.now() - stableSince < quietMs) {
    if (Date.now() - started > timeoutMs) {
      throw new Error('Save folder kept changing; try again after the game has fully closed');
    }
    await sleep(checkEveryMs);
    const now = await folderHashOrNull(folder);
    if ((now && now.hash) !== (last && last.hash)) {
      last = now;
      stableSince = Date.now(); // it changed: start the quiet timer over
    }
  }
  return last; // the settled fingerprint (or null if the folder is empty)
}

module.exports = { waitForQuiet };
