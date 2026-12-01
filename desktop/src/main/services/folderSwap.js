// Replaces a save folder with a downloaded version, safely.
//
//   1. Unzip into a temporary folder NEXT TO the save folder (same drive,
//      so the later moves are instant and can't half-finish).
//   2. Check the unzipped files match the version's fingerprint. If not,
//      stop: the current save is untouched.
//   3. Swap: move the current folder aside, move the new one into place.
//   4. Only then delete the old one. Any failure puts everything back.
//
// Windows: a folder can't be renamed while any program has it, or a file in
// it, open (File Explorer showing it, antivirus scanning it, the game or its
// launcher still running). So:
//   - each move is retried for a few seconds (most locks are brief), and
//   - if the folder itself stays locked, we swap its CONTENTS instead, file by
//     file: Explorer blocks renaming a folder, not the files inside it.
//   - if a file is truly in use (the game is still open), everything is put
//     back and a plain-language error explains what to close.
//
// The whole folder is replaced, so no stray files from the old save remain.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { hashFolder } = require('samesave-shared');
const { unzipTo } = require('./zipService');

const LOCK_CODES = new Set(['EPERM', 'EBUSY', 'EACCES', 'ENOTEMPTY']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class FolderInUseError extends Error {
  constructor(folder) {
    super(`Couldn't update the save because another program is using ${folder}. `
      + 'Close the game (and any File Explorer window showing that folder), then click Sync now. Your current save was left alone.');
    this.code = 'FOLDER_IN_USE';
  }
}

// Rename, retrying briefly while Windows has the file locked.
async function moveWithRetry(from, to, { attempts = 8, delayMs = 250 } = {}) {
  for (let i = 1; ; i += 1) {
    try {
      return await fs.promises.rename(from, to);
    } catch (err) {
      if (!LOCK_CODES.has(err.code) || i >= attempts) throw err;
      await sleep(delayMs * i); // 250 ms, 500 ms, 750 ms... about 7 s in total
    }
  }
}

// Plan A: swap the folders themselves.
async function swapFolders(saveFolder, incoming, outgoing, opts) {
  const hadFolder = fs.existsSync(saveFolder);
  if (hadFolder) await moveWithRetry(saveFolder, outgoing, opts);
  try {
    await moveWithRetry(incoming, saveFolder, opts);
  } catch (err) {
    if (hadFolder) await moveWithRetry(outgoing, saveFolder, opts).catch(() => {});
    throw err;
  }
  return hadFolder;
}

// Plan B: keep the folder, swap what's inside it. Every move is recorded,
// so on any failure they're undone in reverse order.
async function swapContents(saveFolder, incoming, outgoing, opts) {
  const done = []; // [from, to] pairs, in order
  const move = async (from, to) => { await moveWithRetry(from, to, opts); done.push([from, to]); };
  try {
    await fs.promises.mkdir(outgoing, { recursive: true });
    for (const name of await fs.promises.readdir(saveFolder)) {
      await move(path.join(saveFolder, name), path.join(outgoing, name));
    }
    for (const name of await fs.promises.readdir(incoming)) {
      await move(path.join(incoming, name), path.join(saveFolder, name));
    }
  } catch (err) {
    for (const [from, to] of done.reverse()) await moveWithRetry(to, from, opts).catch(() => {});
    throw err;
  }
}

// Leftover temp folders from an earlier crash (never the save itself).
async function removeLeftovers(parent, name) {
  const prefix = `.${name}.samesave-new-`;
  let entries = [];
  try { entries = await fs.promises.readdir(parent); } catch { return; }
  for (const e of entries) {
    if (e.startsWith(prefix)) await fs.promises.rm(path.join(parent, e), { recursive: true, force: true }).catch(() => {});
  }
}

async function replaceFolder(saveFolder, zipBuffer, expectedHash, opts = {}) {
  const parent = path.dirname(saveFolder);
  const name = path.basename(saveFolder);
  const tag = crypto.randomBytes(4).toString('hex');
  const incoming = path.join(parent, `.${name}.samesave-new-${tag}`);
  const outgoing = path.join(parent, `.${name}.samesave-old-${tag}`);

  await removeLeftovers(parent, name);
  await fs.promises.mkdir(incoming, { recursive: true });
  try {
    unzipTo(zipBuffer, incoming);
    const { hash } = await hashFolder(incoming);
    if (expectedHash && hash !== expectedHash) {
      throw new Error('Downloaded save did not match its fingerprint; your current save was left alone');
    }

    try {
      await swapFolders(saveFolder, incoming, outgoing, opts);
    } catch (err) {
      if (!LOCK_CODES.has(err.code) || !fs.existsSync(saveFolder)) throw err;
      // The folder itself is locked (often File Explorer): swap the contents instead.
      try {
        await swapContents(saveFolder, incoming, outgoing, opts);
      } catch (inner) {
        if (LOCK_CODES.has(inner.code)) throw new FolderInUseError(saveFolder);
        throw inner;
      }
    }
  } finally {
    // Whatever happened, never leave the temp folder behind.
    await fs.promises.rm(incoming, { recursive: true, force: true }).catch(() => {});
  }
  await fs.promises.rm(outgoing, { recursive: true, force: true }).catch(() => {});
}

module.exports = { replaceFolder, FolderInUseError, moveWithRetry };
