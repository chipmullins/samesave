// The save-path database: the Ludusavi Manifest (https://github.com/mtkennerly/ludusavi-manifest),
// built from PCGamingWiki. It's an 18 MB YAML file listing where ~22,000 games
// keep their saves, e.g.  Hollow Knight -> <winAppData>/../LocalLow/Team Cherry/Hollow Knight
//
// Licensing: the data is CC BY-NC-SA. Each user's copy of SameSave downloads it
// straight from GitHub (we don't bundle or re-host it), and the app credits it.
// If SameSave ever becomes paid, revisit this (see the project notes).
//
// Parsing 18 MB of YAML is slow and memory-hungry, so we do it once, keep only
// what we need in a compact index, and save that as JSON.
const yaml = require('js-yaml');

function normalizeName(name) {
  return String(name)
    .toLowerCase()
    .replace(/[™®©]/g, '')
    .replace(/&/g, 'and')
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

const whenList = (when) => (Array.isArray(when) ? when.map((w) => ({ os: w.os, store: w.store, bit: w.bit })) : []);

function buildIndex(yamlText) {
  const data = yaml.load(yamlText, { json: true });
  const games = [];
  const bySteam = {};
  const byGog = {};
  const byName = {};
  const aliases = [];

  for (const [name, entry] of Object.entries(data)) {
    if (!entry || typeof entry !== 'object') continue;
    if (entry.alias) { aliases.push([name, entry.alias]); continue; }

    const files = Object.entries(entry.files || {}).map(([p, info]) => ({
      path: p,
      tags: (info && info.tags) || [],
      when: whenList(info && info.when),
    }));
    const steamCloud = Boolean(entry.cloud && entry.cloud.steam);
    if (files.length === 0 && !steamCloud) continue; // nothing useful to us

    const launch = [];
    for (const [p, rules] of Object.entries(entry.launch || {})) {
      for (const rule of Array.isArray(rules) ? rules : [{}]) launch.push({ path: p, when: whenList(rule.when) });
    }

    const index = games.length;
    games.push({ name, files, steamCloud, launch });
    const steamIds = [entry.steam && entry.steam.id, ...((entry.id && entry.id.steamExtra) || [])].filter(Boolean);
    const gogIds = [entry.gog && entry.gog.id, ...((entry.id && entry.id.gogExtra) || [])].filter(Boolean);
    for (const id of steamIds) bySteam[id] = index;
    for (const id of gogIds) byGog[id] = index;
    byName[normalizeName(name)] = index;
    for (const dir of Object.keys(entry.installDir || {})) {
      const key = normalizeName(dir);
      if (!(key in byName)) byName[key] = index;
    }
  }
  // "Alias" entries point another title at a real entry.
  for (const [alias, target] of aliases) {
    const t = byName[normalizeName(target)];
    if (t !== undefined && !(normalizeName(alias) in byName)) byName[normalizeName(alias)] = t;
  }
  return { version: 1, builtAt: new Date().toISOString(), games, bySteam, byGog, byName };
}

// Find the database entry for an installed game: by store id first (exact),
// then by name, then by its install folder's name.
function lookup(index, installed) {
  let i;
  if (installed.store === 'steam') i = index.bySteam[installed.storeId];
  if (i === undefined && installed.store === 'gog') i = index.byGog[installed.storeId];
  if (i === undefined) i = index.byName[normalizeName(installed.name)];
  if (i === undefined && installed.installDir) {
    const folder = installed.installDir.split(/[\\/]/).filter(Boolean).pop();
    i = index.byName[normalizeName(folder)];
  }
  return i === undefined ? null : index.games[i];
}

module.exports = { buildIndex, lookup, normalizeName };
