// Turns database paths like  <winDocuments>/Saved Games/Hades
// into real folders that exist on THIS computer.
//
// Three jobs:
//   1. Pick only the rules that apply here (right OS, right store, tagged "save").
//   2. Fill in the placeholders for this OS and this user.
//   3. Expand wildcards (*, **) against the real disk and keep what exists.
//
// Steam Deck / Linux: Windows games run through Proton inside a fake Windows
// drive at steamapps/compatdata/<appid>/pfx/drive_c. For those we fill the
// Windows placeholders with paths INSIDE that fake drive.
const fs = require('fs');
const os = require('os');
const path = require('path');

const OS_NAMES = { win32: 'windows', darwin: 'mac', linux: 'linux' };

// Real folders for each placeholder on this machine.
function systemEnv({ platform = process.platform, home = os.homedir(), env = process.env } = {}) {
  const user = (() => { try { return os.userInfo().username; } catch { return 'user'; } })();
  if (platform === 'win32') {
    return {
      os: 'windows',
      home,
      osUserName: user,
      winAppData: env.APPDATA || path.join(home, 'AppData', 'Roaming'),
      winLocalAppData: env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'),
      // Documents is often moved into OneDrive, so try both.
      winDocuments: [path.join(home, 'Documents'), path.join(home, 'OneDrive', 'Documents')],
      winProgramData: env.PROGRAMDATA || 'C:\\ProgramData',
      winPublic: env.PUBLIC || 'C:\\Users\\Public',
      winDir: env.WINDIR || 'C:\\Windows',
    };
  }
  return {
    os: OS_NAMES[platform] || 'linux',
    home,
    osUserName: user,
    xdgData: env.XDG_DATA_HOME || path.join(home, '.local', 'share'),
    xdgConfig: env.XDG_CONFIG_HOME || path.join(home, '.config'),
  };
}

// The same placeholders, but pointing inside a Proton prefix.
function protonEnv(prefix) {
  const drive = path.join(prefix, 'drive_c');
  const home = path.join(drive, 'users', 'steamuser');
  return {
    os: 'windows',
    home,
    osUserName: 'steamuser',
    winAppData: path.join(home, 'AppData', 'Roaming'),
    winLocalAppData: path.join(home, 'AppData', 'Local'),
    winDocuments: [path.join(home, 'Documents'), path.join(home, 'My Documents')],
    winProgramData: path.join(drive, 'ProgramData'),
    winPublic: path.join(drive, 'users', 'Public'),
    winDir: path.join(drive, 'windows'),
  };
}

function ruleApplies(when, osName, store) {
  if (!when || when.length === 0) return true;
  return when.some((w) => (!w.os || w.os === osName) && (!w.store || w.store === store));
}

const isSave = (file) => file.tags.length === 0 || file.tags.includes('save');

// Replace placeholders. Returns every possible filled-in path (a placeholder
// can have more than one value, like Documents vs OneDrive\Documents),
// or [] if this path uses a placeholder that doesn't exist on this OS.
function fillPlaceholders(pattern, values) {
  let results = [pattern];
  for (const [, name] of pattern.matchAll(/<([a-zA-Z]+)>/g)) {
    const value = values[name];
    if (value === undefined || value === null) return [];
    const options = Array.isArray(value) ? value : [value];
    results = results.flatMap((r) => options.map((o) => r.replace(`<${name}>`, o.replace(/\\/g, '/'))));
  }
  return results;
}

function globToRegex(segment) {
  const escaped = segment.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp(`^${escaped}$`, 'i');
}

function readdirSafe(dir) {
  try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
}

// Walks the pattern one folder at a time against the real disk.
// Matching is case-insensitive, because Windows folder names inside a Proton
// prefix often differ in case from what the database says.
function expand(pattern, { maxResults = 200 } = {}) {
  const normalized = pattern.replace(/\\/g, '/');
  let root;
  let rest;
  if (/^[A-Za-z]:\//.test(normalized)) { root = `${normalized.slice(0, 2)}\\`; rest = normalized.slice(3); }
  else if (normalized.startsWith('/')) { root = '/'; rest = normalized.slice(1); }
  else return [];
  const segments = rest.split('/').filter(Boolean);
  const out = [];

  function walk(dir, i, depthLeft) {
    if (out.length >= maxResults) return;
    if (i === segments.length) { out.push(dir); return; }
    const seg = segments[i];
    if (seg === '**') {
      walk(dir, i + 1, depthLeft); // zero folders
      if (depthLeft > 0) for (const e of readdirSafe(dir)) if (e.isDirectory()) walk(path.join(dir, e.name), i, depthLeft - 1);
      return;
    }
    if (/[*?]/.test(seg)) {
      const re = globToRegex(seg);
      for (const e of readdirSafe(dir)) if (re.test(e.name)) walk(path.join(dir, e.name), i + 1, depthLeft);
      return;
    }
    const exact = path.join(dir, seg);
    if (fs.existsSync(exact)) return walk(exact, i + 1, depthLeft);
    const lower = seg.toLowerCase();
    const match = readdirSafe(dir).find((e) => e.name.toLowerCase() === lower);
    if (match) walk(path.join(dir, match.name), i + 1, depthLeft);
  }
  walk(root, 0, 5);
  return out;
}

// All existing save paths for one installed game.
function resolveSavePaths(entry, installed, env = systemEnv()) {
  const contexts = [{ ...env }];
  // Steam on Linux: also look inside this game's Proton prefix.
  if (env.os === 'linux' && installed.store === 'steam' && installed.protonPrefix && fs.existsSync(installed.protonPrefix)) {
    contexts.push(protonEnv(installed.protonPrefix));
  }
  const found = new Set();
  for (const ctx of contexts) {
    const values = {
      ...ctx,
      base: installed.installDir,
      root: installed.storeRoot,
      storeUserId: '*',
    };
    for (const file of entry.files) {
      if (!isSave(file) || !ruleApplies(file.when, ctx.os, installed.store)) continue;
      for (const filled of fillPlaceholders(file.path, values)) {
        for (const p of expand(filled)) found.add(p);
      }
    }
  }
  return [...found];
}

module.exports = { resolveSavePaths, systemEnv, protonEnv, fillPlaceholders, expand, ruleApplies };
