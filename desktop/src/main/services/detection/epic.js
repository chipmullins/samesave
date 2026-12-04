// Finds installed Epic Games Store games. The Epic launcher writes one JSON
// ".item" file per installed game into its Manifests folder.
const fs = require('fs');
const os = require('os');
const path = require('path');

function manifestsDir({ platform = process.platform, home = os.homedir(), programData = process.env.PROGRAMDATA } = {}) {
  if (platform === 'win32') return path.join(programData || 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
  return null; // no official Epic launcher on Linux
}

async function findEpicGames(options = {}) {
  const dir = options.manifestsDir || manifestsDir(options);
  if (!dir || !fs.existsSync(dir)) return [];
  const games = [];
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.item'))) {
    try {
      const item = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      // Skip things like Unreal Engine itself and add-on content.
      if (!item.InstallLocation || !item.DisplayName || item.bIsApplication === false) continue;
      if ((item.AppCategories || []).some((c) => /^(plugins|engines|addons)/i.test(c))) continue;
      if (!fs.existsSync(item.InstallLocation)) continue;
      games.push({
        store: 'epic',
        storeId: item.AppName || item.CatalogItemId,
        name: item.DisplayName,
        installDir: item.InstallLocation,
        storeRoot: path.dirname(item.InstallLocation),
        launchExe: item.LaunchExecutable ? path.basename(item.LaunchExecutable) : null,
      });
    } catch { /* unreadable: skip */ }
  }
  return games;
}

module.exports = { findEpicGames, manifestsDir };
