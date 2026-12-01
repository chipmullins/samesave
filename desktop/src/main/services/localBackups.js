// Before SameSave ever replaces a save folder, it zips the current one into
// the app's data folder. A last line of defense, even beyond cloud history:
// it also covers saves that were never uploaded. Keeps the newest 5 per game.
const fs = require('fs');
const path = require('path');
const { zipFolder } = require('./zipService');

const KEEP = 5;

function backupFolder(backupsDir, gameId, saveFolder) {
  if (!fs.existsSync(saveFolder) || fs.readdirSync(saveFolder).length === 0) return null;
  const dir = path.join(backupsDir, gameId);
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = path.join(dir, `${stamp}.zip`);
  fs.writeFileSync(file, zipFolder(saveFolder));

  const old = fs.readdirSync(dir).filter((f) => f.endsWith('.zip')).sort().slice(0, -KEEP);
  for (const f of old) fs.rmSync(path.join(dir, f), { force: true });
  return file;
}

module.exports = { backupFolder };
