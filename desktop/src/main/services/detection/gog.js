// Finds installed GOG games (Windows). GOG Galaxy and the offline installers
// both register games under HKLM\SOFTWARE\WOW6432Node\GOG.com\Games.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

function readGogRegistry() {
  return new Promise((resolve) => {
    execFile('reg', ['query', 'HKLM\\SOFTWARE\\WOW6432Node\\GOG.com\\Games', '/s'],
      { windowsHide: true, maxBuffer: 10 * 1024 * 1024 }, (err, out) => resolve(err ? '' : out));
  });
}

// Turns `reg query /s` output into one object per game key.
function parseRegOutput(out) {
  const games = [];
  let current = null;
  for (const line of out.split(/\r?\n/)) {
    if (/^HKEY_/.test(line)) {
      current = {};
      games.push(current);
    } else if (current) {
      const m = line.match(/^\s+(\S+)\s+REG_\w+\s+(.*)$/);
      if (m) current[m[1].toLowerCase()] = m[2].trim();
    }
  }
  return games.filter((g) => g.gameid && g.path);
}

async function findGogGames({ platform = process.platform, registryText } = {}) {
  if (platform !== 'win32' && registryText === undefined) return [];
  const text = registryText !== undefined ? registryText : await readGogRegistry();
  return parseRegOutput(text)
    .filter((g) => fs.existsSync(g.path))
    .map((g) => ({
      store: 'gog',
      storeId: g.gameid,
      name: g.gamename || path.basename(g.path),
      installDir: g.path,
      storeRoot: path.dirname(g.path),
      launchExe: g.exe ? path.basename(g.exe) : null,
    }));
}

module.exports = { findGogGames, parseRegOutput };
