// Which program name to watch for, so SameSave knows when the game starts
// and stops. Best source first:
//   1. The launcher told us (Epic and GOG store the launch program).
//   2. The database lists the launch program for this OS/store.
//   3. The biggest .exe in the install folder that isn't an uninstaller,
//      crash reporter, installer, or redistributable.
// The user can always change it in the app.
const fs = require('fs');
const path = require('path');
const { ruleApplies } = require('./resolvePaths');

const NOT_THE_GAME = /(unins|crash|setup|install|redist|vc_?redist|vcredist|dxsetup|dxwebsetup|directx|dotnet|ue4prereq|prereq|helper|report|easyanticheat|battleye|cefsharp|uplay|launcherpatcher)/i;

function guessExe(installed, entry, osName) {
  if (installed.launchExe) return installed.launchExe;

  const wantsExe = osName === 'windows' || installed.protonPrefix;
  if (entry) {
    for (const rule of entry.launch || []) {
      const name = path.basename(rule.path.replace(/\\/g, '/'));
      const isExe = /\.exe$/i.test(name);
      if (NOT_THE_GAME.test(name) || /\.(pdf|txt|html?|url|bat|cmd|sh)$/i.test(name)) continue;
      if (wantsExe && isExe && ruleApplies(rule.when, 'windows', installed.store)) return name;
      if (!wantsExe && !isExe && ruleApplies(rule.when, osName, installed.store)) return name;
    }
  }
  if (!wantsExe) return null;

  let best = null;
  const scan = (dir, depth) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory() && depth > 0) scan(full, depth - 1);
      else if (e.isFile() && /\.exe$/i.test(e.name) && !NOT_THE_GAME.test(e.name)) {
        const { size } = fs.statSync(full);
        if (!best || size > best.size) best = { name: e.name, size };
      }
    }
  };
  scan(installed.installDir, 2);
  return best && best.name;
}

module.exports = { guessExe };
