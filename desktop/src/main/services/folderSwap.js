// Replaces a save folder with a downloaded version, safely.
//
//   1. Unzip into a temporary folder NEXT TO the save folder (same drive,
//      so the later renames are instant and can't half-finish).
//   2. Check the unzipped files match the version's fingerprint. If not,
//      stop: the current save is untouched.
//   3. Rename the current folder aside, rename the new one into place.
//   4. Only then delete the old one. If step 3 fails, put the old one back.
//
// The whole folder is replaced, so no stray files from the old save remain.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { hashFolder } = require('samesave-shared');
const { unzipTo } = require('./zipService');

async function replaceFolder(saveFolder, zipBuffer, expectedHash) {
  const parent = path.dirname(saveFolder);
  const name = path.basename(saveFolder);
  const tag = crypto.randomBytes(4).toString('hex');
  const incoming = path.join(parent, `.${name}.samesave-new-${tag}`);
  const outgoing = path.join(parent, `.${name}.samesave-old-${tag}`);

  await fs.promises.mkdir(incoming, { recursive: true });
  try {
    unzipTo(zipBuffer, incoming);
    const { hash } = await hashFolder(incoming);
    if (expectedHash && hash !== expectedHash) {
      throw new Error('Downloaded save did not match its fingerprint; your current save was left alone');
    }
  } catch (err) {
    await fs.promises.rm(incoming, { recursive: true, force: true });
    throw err;
  }

  const hadFolder = fs.existsSync(saveFolder);
  if (hadFolder) await fs.promises.rename(saveFolder, outgoing);
  try {
    await fs.promises.rename(incoming, saveFolder);
  } catch (err) {
    // Put everything back the way it was.
    if (hadFolder) await fs.promises.rename(outgoing, saveFolder).catch(() => {});
    await fs.promises.rm(incoming, { recursive: true, force: true });
    throw err;
  }
  if (hadFolder) await fs.promises.rm(outgoing, { recursive: true, force: true });
}

module.exports = { replaceFolder };
