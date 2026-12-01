// Fingerprints a whole save folder.
//
// We hash every file, then hash the sorted list of (path, size, file hash).
// Same files with the same contents = same fingerprint, on any computer,
// whatever order the operating system lists them in. Change one byte
// anywhere, or add or delete a file, and the fingerprint changes.
//
// Timestamps are deliberately ignored: they differ between machines and
// change on copy, which would make identical saves look different.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    fs.createReadStream(filePath)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex')))
      .on('error', reject);
  });
}

async function listFiles(root, dir = root) {
  const entries = await fs.promises.readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await listFiles(root, full)));
    else if (entry.isFile()) files.push(full);
    // Symlinks and other special files are skipped on purpose.
  }
  return files;
}

async function hashFolder(folder) {
  const files = await listFiles(folder);
  const entries = [];
  for (const full of files) {
    // Use "/" everywhere so Windows and Linux produce the same paths.
    const relative = path.relative(folder, full).split(path.sep).join('/');
    const { size } = await fs.promises.stat(full);
    entries.push({ path: relative, size, hash: await sha256File(full) });
  }
  entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const summary = entries.map((e) => `${e.path}\t${e.size}\t${e.hash}`).join('\n');
  return {
    hash: crypto.createHash('sha256').update(summary).digest('hex'),
    files: entries,
    totalBytes: entries.reduce((sum, e) => sum + e.size, 0),
  };
}

// An empty or missing folder counts as "no save yet".
async function folderHashOrNull(folder) {
  try {
    const result = await hashFolder(folder);
    return result.files.length ? result : null;
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

module.exports = { hashFolder, folderHashOrNull };
