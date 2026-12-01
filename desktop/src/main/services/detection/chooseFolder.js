// SameSave syncs ONE whole folder per game. The database may point at several
// files or folders, so this picks the folder to sync, and refuses folders
// that would be dangerous or silly to sync.
//
// Rules, in order:
//   - Files count as their folder.
//   - Several folders? Use the folder they share, unless that's a general
//     folder like AppData or Documents. Then use the most recently changed one.
//   - Never a general folder: home, AppData, Documents, Saved Games, Steam itself...
//   - Never the game's whole install folder (could be 100 GB): flag it instead.
//   - Generic names like "SaveGames" or "Profiles" widen to the parent when the
//     parent belongs to the game (e.g. Saved Games/CrysisRemastered), because
//     some games need the files next to their save folder.
//   - Over 1 GB: flag it instead of syncing.
const fs = require('fs');
const path = require('path');

const GENERIC_NAMES = /^(saves?|savegames?|saved ?games|saved|savedata|save ?files?|profiles?|gamesaves|userdata|data|slots?)$/i;
const MAX_BYTES = 1024 ** 3;

const norm = (p) => path.resolve(p).replace(/[\\/]+$/, '').toLowerCase();
const isInside = (child, parent) => {
  const c = norm(child); const p = norm(parent);
  return c !== p && (c.startsWith(`${p}/`) || c.startsWith(`${p}\\`));
};

// Folders we must never sync as a whole.
function protectedFolders(env, installed) {
  const list = [
    env.home, env.winAppData, env.winLocalAppData, env.winProgramData, env.winPublic, env.winDir,
    env.xdgData, env.xdgConfig, installed.storeRoot,
    ...[].concat(env.winDocuments || []),
  ].filter(Boolean);
  const extra = [];
  for (const base of [env.home, ...[].concat(env.winDocuments || [])].filter(Boolean)) {
    extra.push(path.join(base, 'Saved Games'), path.join(base, 'My Games'), path.join(base, 'Documents'),
      path.join(base, 'AppData'), path.join(base, 'AppData', 'LocalLow'), path.join(base, 'Library'),
      path.join(base, 'Library', 'Application Support'), path.join(base, '.config'), path.join(base, '.local', 'share'));
  }
  if (installed.storeRoot) extra.push(path.join(installed.storeRoot, 'userdata'), path.join(installed.storeRoot, 'steamapps'));
  return new Set([...list, ...extra].map(norm));
}

function folderStats(dir, { maxFiles = 20000 } = {}) {
  let bytes = 0; let files = 0; let newest = 0;
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (files > maxFiles || bytes > MAX_BYTES) return;
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) {
        const s = fs.statSync(full);
        bytes += s.size; files += 1; newest = Math.max(newest, s.mtimeMs);
      }
    }
  };
  try { walk(dir); } catch { /* unreadable parts are skipped */ }
  return { bytes, files, newest: newest ? new Date(newest) : null };
}

function commonParent(dirs) {
  const split = dirs.map((d) => path.resolve(d).split(/[\\/]/));
  const first = split[0];
  let n = 0;
  while (n < first.length && split.every((s) => s[n] !== undefined && s[n].toLowerCase() === first[n].toLowerCase())) n += 1;
  if (n === 0) return null;
  const joined = first.slice(0, n).join(path.sep);
  return joined || path.sep;
}

function chooseFolder(paths, installed, env) {
  const protectedSet = protectedFolders(env, installed);
  const isProtected = (d) => protectedSet.has(norm(d)) || norm(d) === norm(path.parse(d).root);

  const dirs = [...new Set(paths.map((p) => {
    try { return fs.statSync(p).isDirectory() ? p : path.dirname(p); } catch { return path.dirname(p); }
  }))].filter((d) => !isProtected(d));
  if (dirs.length === 0) return { status: 'no_save_yet' };

  let folder;
  if (dirs.length === 1) folder = dirs[0];
  else {
    const shared = commonParent(dirs);
    if (shared && !isProtected(shared) && !isInside(installed.installDir, shared)) folder = shared;
    else {
      // No safe shared folder: take the most recently used one.
      folder = dirs
        .map((d) => ({ d, t: folderStats(d, { maxFiles: 2000 }).newest || 0 }))
        .sort((a, b) => b.t - a.t)[0].d;
    }
  }

  // "SaveGames" -> its game-named parent (the Crysis rule).
  const parent = path.dirname(folder);
  if (GENERIC_NAMES.test(path.basename(folder)) && !isProtected(parent)
      && norm(parent) !== norm(installed.installDir) && !isInside(installed.installDir, parent)) {
    folder = parent;
  }

  if (norm(folder) === norm(installed.installDir) || isInside(installed.installDir, folder)) {
    return { status: 'in_install_dir', folder };
  }
  const stats = folderStats(folder);
  if (stats.bytes > MAX_BYTES) return { status: 'too_big', folder, sizeBytes: stats.bytes };
  return { status: 'ready', folder, sizeBytes: stats.bytes, files: stats.files, modifiedAt: stats.newest, otherLocations: dirs.length - 1 };
}

module.exports = { chooseFolder, folderStats, protectedFolders };
