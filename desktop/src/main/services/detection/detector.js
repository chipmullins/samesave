// Puts detection together: find installed games, look each one up in the
// database, find its save folder on this PC, and label it for the
// "Detected games" screen.
//
// Statuses:
//   ready          - found the saves, one click to add
//   steam_cloud    - Steam already syncs this one (can still add anyway)
//   no_save_yet    - known game, but no save on this PC yet (play once, rescan)
//   unknown        - not in the database: use "learn" mode
//   in_install_dir - saves live in the game's install folder: needs a hand
//   too_big        - save folder over 1 GB: needs a hand
const { findSteamGames } = require('./steam');
const { findEpicGames } = require('./epic');
const { findGogGames } = require('./gog');
const { lookup } = require('./manifestIndex');
const { resolveSavePaths, systemEnv } = require('./resolvePaths');
const { chooseFolder } = require('./chooseFolder');
const { guessExe } = require('./guessExe');

const ORDER = ['ready', 'installing', 'steam_cloud', 'no_save_yet', 'unknown', 'in_install_dir', 'too_big'];

async function findInstalledGames(options = {}) {
  const lists = await Promise.all([
    findSteamGames(options).catch(() => []),
    findEpicGames(options).catch(() => []),
    findGogGames(options).catch(() => []),
  ]);
  return lists.flat();
}

function detectOne(installed, index, env) {
  const entry = lookup(index, installed);
  const key = `${installed.store}:${installed.storeId}`;
  const base = {
    key,
    name: entry ? entry.name : installed.name,
    store: installed.store,
    installDir: installed.installDir,
    exeName: guessExe(installed, entry, env.os),
  };
  // Still downloading: nothing to look at yet. Re-checked when it finishes.
  if (installed.installing) return { ...base, status: 'installing' };
  if (!entry) return { ...base, status: 'unknown' };
  if (entry.files.length === 0) return { ...base, status: entry.steamCloud ? 'steam_cloud' : 'unknown' };

  const choice = chooseFolder(resolveSavePaths(entry, installed, env), installed, env);
  const result = { ...base, saveFolder: choice.folder || null, sizeBytes: choice.sizeBytes, modifiedAt: choice.modifiedAt, otherLocations: choice.otherLocations || 0 };
  if (choice.status === 'ready' && entry.steamCloud && installed.store === 'steam') return { ...result, status: 'steam_cloud' };
  return { ...result, status: choice.status };
}

async function detectGames({ index, env = systemEnv(), installed, launcherOptions } = {}) {
  const games = installed || (await findInstalledGames(launcherOptions));
  const seen = new Set();
  const results = [];
  for (const g of games) {
    const r = detectOne(g, index, env);
    if (seen.has(r.key)) continue;
    seen.add(r.key);
    results.push(r);
  }
  return results.sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || a.name.localeCompare(b.name));
}

module.exports = { detectGames, detectOne, findInstalledGames };
