// Builds fake Steam / Epic / GOG installs and save folders on disk, laid out
// exactly as the real launchers do, then checks detection end to end.
// "Windows" is simulated by pointing the Windows placeholders at temp folders.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseVdf } = require('../src/main/services/detection/vdf');
const { findSteamGames } = require('../src/main/services/detection/steam');
const { findEpicGames } = require('../src/main/services/detection/epic');
const { parseRegOutput } = require('../src/main/services/detection/gog');
const { buildIndex, lookup } = require('../src/main/services/detection/manifestIndex');
const { detectGames } = require('../src/main/services/detection/detector');
const { snapshotFolders, findChangedFolders, LearnSession } = require('../src/main/services/detection/learnMode');

let tmp;
const write = (p, text = 'x') => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };

// A tiny version of the real database, same format.
const MANIFEST = `
Hollow Knight:
  cloud:
    steam: true
  files:
    <home>/AppData/LocalLow/Team Cherry/Hollow Knight/*.dat:
      tags: [save]
      when: [{os: windows}]
  steam:
    id: 367520
Crysis Remastered:
  files:
    <home>/Saved Games/CrysisRemastered/SaveGames:
      tags: [save]
      when: [{os: windows}]
  launch:
    <base>/Bin64/CrysisRemastered.exe:
      - when: [{os: windows}]
Duskline:
  files:
    <winAppData>/Duskline/Saves:
      tags: [save]
      when: [{os: windows}]
    <winAppData>/Duskline/settings.ini:
      tags: [config]
      when: [{os: windows}]
  steam:
    id: 1000
Pale Orchard:
  files:
    <winDocuments>/Pale Orchard/Profiles:
      tags: [save]
      when: [{os: windows}]
Lantern Keep:
  files:
    <base>/saves:
      tags: [save]
  steam:
    id: 2000
Tidebreaker:
  files:
    <root>/userdata/<storeUserId>/3000/remote:
      tags: [save]
      when: [{store: steam}]
  steam:
    id: 3000
Fresh Install Game:
  files:
    <winAppData>/FreshGame:
      tags: [save]
  steam:
    id: 4000
Greedy Game:
  files:
    <winAppData>/*.sav:
      tags: [save]
  steam:
    id: 5000
Whole Install Game:
  files:
    <base>:
      tags: [save]
  steam:
    id: 7000
Copperhead Rally Alias:
  alias: Copperhead Rally
Copperhead Rally:
  files:
    <winLocalAppData>/CopperheadRally/Saved:
      tags: [save]
  gog:
    id: 777
`;

function steamApp(library, id, name, dir) {
  write(path.join(library, 'steamapps', `appmanifest_${id}.acf`),
    `"AppState"\n{\n\t"appid"\t\t"${id}"\n\t"name"\t\t"${name}"\n\t"installdir"\t\t"${dir}"\n}\n`);
  fs.mkdirSync(path.join(library, 'steamapps', 'common', dir), { recursive: true });
}

let index;
let winEnv;
let steamRoot;
let otherLibrary;

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'samesave-detect-'));
  index = buildIndex(MANIFEST);

  // ---- fake "Windows" user folders ----
  const home = path.join(tmp, 'Users', 'chip');
  winEnv = {
    os: 'windows', home, osUserName: 'chip',
    winAppData: path.join(home, 'AppData', 'Roaming'),
    winLocalAppData: path.join(home, 'AppData', 'Local'),
    winDocuments: [path.join(home, 'Documents'), path.join(home, 'OneDrive', 'Documents')],
    winProgramData: path.join(tmp, 'ProgramData'),
  };

  // ---- fake Steam, with a second library on "another drive" ----
  const linuxHome = path.join(tmp, 'linuxhome');
  steamRoot = path.join(linuxHome, '.local', 'share', 'Steam');
  otherLibrary = path.join(tmp, 'D-drive', 'SteamLibrary');
  write(path.join(steamRoot, 'steamapps', 'libraryfolders.vdf'),
    `"libraryfolders"\n{\n\t"0"\n\t{\n\t\t"path"\t\t"${steamRoot}"\n\t}\n\t"1"\n\t{\n\t\t"path"\t\t"${otherLibrary}"\n\t}\n}\n`);
  fs.mkdirSync(path.join(otherLibrary, 'steamapps'), { recursive: true });
  steamApp(steamRoot, 367520, 'Hollow Knight', 'Hollow Knight');
  steamApp(steamRoot, 1000, 'Duskline', 'Duskline');
  steamApp(otherLibrary, 2000, 'Lantern Keep', 'LanternKeep');
  steamApp(steamRoot, 3000, 'Tidebreaker', 'Tidebreaker');
  steamApp(steamRoot, 4000, 'Fresh Install Game', 'Fresh');
  steamApp(steamRoot, 5000, 'Greedy Game', 'Greedy');
  steamApp(steamRoot, 6000, 'Hexfall', 'Hexfall');
  steamApp(steamRoot, 7000, 'Whole Install Game', 'WholeGame');
  write(path.join(steamRoot, 'steamapps', 'common', 'WholeGame', 'game.pak'));
  steamApp(steamRoot, 1493710, 'Proton Experimental', 'Proton - Experimental');
  fs.mkdirSync(path.join(steamRoot, 'userdata', '123456'), { recursive: true });

  // ---- save folders that exist ----
  write(path.join(home, 'AppData', 'LocalLow', 'Team Cherry', 'Hollow Knight', 'user1.dat'));
  write(path.join(home, 'Saved Games', 'CrysisRemastered', 'SaveGames', 'slot1.sav'));
  write(path.join(home, 'Saved Games', 'CrysisRemastered', 'profile.xml'));
  write(path.join(winEnv.winAppData, 'Duskline', 'Saves', 'slot1.sav'));
  write(path.join(winEnv.winAppData, 'Duskline', 'settings.ini'));
  write(path.join(home, 'OneDrive', 'Documents', 'Pale Orchard', 'Profiles', 'p1.dat')); // Documents moved to OneDrive
  write(path.join(otherLibrary, 'steamapps', 'common', 'LanternKeep', 'saves', 'slot.sav')); // inside install dir
  write(path.join(steamRoot, 'userdata', '123456', '3000', 'remote', 'save.bin'));
  write(path.join(winEnv.winAppData, 'loose.sav')); // Greedy Game's files sit directly in AppData
  write(path.join(steamRoot, 'steamapps', 'common', 'Hexfall', 'Hexfall.exe'), 'x'.repeat(5000));
  write(path.join(steamRoot, 'steamapps', 'common', 'Hexfall', 'unins000.exe'), 'x'.repeat(9000));
  write(path.join(steamRoot, 'steamapps', 'common', 'Hexfall', 'redist', 'vcredist_x64.exe'), 'x'.repeat(9000));
});

afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('reading launcher files', () => {
  test('VDF parser handles nesting, escapes and mixed-case keys', () => {
    const data = parseVdf('"AppState"\n{\n "AppID" "42"\n "Name" "Say \\"hi\\""\n "Sub" { "A" "1" }\n}');
    expect(data).toEqual({ appstate: { appid: '42', name: 'Say "hi"', sub: { a: '1' } } });
  });

  test('Steam: finds games across library folders and skips Proton', async () => {
    const games = await findSteamGames({ platform: 'linux', home: path.join(tmp, 'linuxhome') });
    const names = games.map((g) => g.name).sort();
    expect(names).toContain('Lantern Keep'); // from the second library
    expect(names).not.toContain('Proton Experimental');
    expect(games.find((g) => g.name === 'Tidebreaker').storeUserIds).toEqual(['123456']);
  });

  test('Epic: reads .item manifests, skips engines and missing installs', async () => {
    const dir = path.join(tmp, 'epic-manifests');
    const install = path.join(tmp, 'Epic Games', 'CrysisRemastered');
    fs.mkdirSync(install, { recursive: true });
    write(path.join(dir, 'a.item'), JSON.stringify({ DisplayName: 'Crysis Remastered', InstallLocation: install, AppName: 'crysis', LaunchExecutable: 'Bin64/CrysisRemastered.exe' }));
    write(path.join(dir, 'b.item'), JSON.stringify({ DisplayName: 'Unreal Engine', InstallLocation: install, AppCategories: ['engines'] }));
    write(path.join(dir, 'c.item'), JSON.stringify({ DisplayName: 'Uninstalled', InstallLocation: path.join(tmp, 'gone') }));
    const games = await findEpicGames({ manifestsDir: dir });
    expect(games.map((g) => g.name)).toEqual(['Crysis Remastered']);
    expect(games[0].launchExe).toBe('CrysisRemastered.exe');
  });

  test('GOG: parses registry output', () => {
    const out = 'HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\GOG.com\\Games\\777\n    gameID    REG_SZ    777\n    gameName    REG_SZ    Copperhead Rally\n    path    REG_SZ    D:\\GOG\\Copperhead\n    exe    REG_SZ    D:\\GOG\\Copperhead\\rally.exe\n';
    expect(parseRegOutput(out)).toEqual([{ gameid: '777', gamename: 'Copperhead Rally', path: 'D:\\GOG\\Copperhead', exe: 'D:\\GOG\\Copperhead\\rally.exe' }]);
  });
});

describe('matching against the database', () => {
  test('by Steam id, GOG id, name, and alias', () => {
    expect(lookup(index, { store: 'steam', storeId: '367520', name: 'whatever' }).name).toBe('Hollow Knight');
    expect(lookup(index, { store: 'gog', storeId: '777', name: '?' }).name).toBe('Copperhead Rally');
    expect(lookup(index, { store: 'epic', storeId: 'x', name: 'Crysis™ Remastered' }).name).toBe('Crysis Remastered');
    expect(lookup(index, { store: 'epic', storeId: 'x', name: 'Copperhead Rally Alias' }).name).toBe('Copperhead Rally');
    expect(lookup(index, { store: 'steam', storeId: '1', name: 'Nope' })).toBeNull();
  });
});

describe('detection end to end ("Windows")', () => {
  let results;
  const by = (name) => results.find((r) => r.name === name);

  beforeAll(async () => {
    const installed = (await findSteamGames({ platform: 'linux', home: path.join(tmp, 'linuxhome') }))
      .map((g) => ({ ...g, protonPrefix: null }));
    const epicInstall = path.join(tmp, 'Epic Games', 'CrysisRemastered');
    write(path.join(epicInstall, 'Bin64', 'CrysisRemastered.exe'));
    installed.push({ store: 'epic', storeId: 'crysis', name: 'Crysis Remastered', installDir: epicInstall, storeRoot: path.dirname(epicInstall) });
    installed.push({ store: 'epic', storeId: 'pale', name: 'Pale Orchard', installDir: epicInstall, storeRoot: path.dirname(epicInstall) });
    results = await detectGames({ index, env: winEnv, installed });
  });

  test('a normal game: ready, with config files left out of the reasoning', () => {
    expect(by('Duskline')).toMatchObject({ status: 'ready', saveFolder: path.join(winEnv.winAppData, 'Duskline') });
  });

  test('Crysis rule: "SaveGames" widens to the game folder, so profile files come too', () => {
    expect(by('Crysis Remastered')).toMatchObject({
      status: 'ready',
      saveFolder: path.join(winEnv.home, 'Saved Games', 'CrysisRemastered'),
      exeName: 'CrysisRemastered.exe',
    });
  });

  test('Steam Cloud games are flagged (but the folder is still found)', () => {
    expect(by('Hollow Knight')).toMatchObject({ status: 'steam_cloud', saveFolder: path.join(winEnv.home, 'AppData', 'LocalLow', 'Team Cherry', 'Hollow Knight') });
  });

  test('Documents moved into OneDrive is still found', () => {
    expect(by('Pale Orchard')).toMatchObject({ status: 'ready', saveFolder: path.join(winEnv.home, 'OneDrive', 'Documents', 'Pale Orchard') });
  });

  test('saves inside Steam userdata are found via the account id wildcard', () => {
    expect(by('Tidebreaker')).toMatchObject({ status: 'ready', saveFolder: path.join(steamRoot, 'userdata', '123456', '3000', 'remote') });
  });

  test('a dedicated saves folder inside the install folder is fine', () => {
    expect(by('Lantern Keep')).toMatchObject({ status: 'ready', saveFolder: path.join(otherLibrary, 'steamapps', 'common', 'LanternKeep', 'saves') });
  });

  test('never syncs a whole game install folder (could be 100 GB)', () => {
    expect(by('Whole Install Game').status).toBe('in_install_dir');
  });

  test('never syncs a general folder like AppData itself', () => {
    expect(by('Greedy Game').status).toBe('no_save_yet');
  });

  test('known game, not played yet', () => {
    expect(by('Fresh Install Game').status).toBe('no_save_yet');
  });

  test('unknown game: guesses the program, skipping uninstallers and redistributables', () => {
    expect(by('Hexfall')).toMatchObject({ status: 'unknown', exeName: 'Hexfall.exe' });
  });

  test('results are ordered: ready first', () => {
    expect(results[0].status).toBe('ready');
    expect(results.map((r) => r.status).lastIndexOf('ready')).toBeLessThan(results.findIndex((r) => r.status !== 'ready'));
  });
});

describe('Steam Deck / Proton', () => {
  test('Windows saves are found inside the Proton prefix, even with different capitals', async () => {
    const prefix = path.join(steamRoot, 'steamapps', 'compatdata', '1000', 'pfx');
    write(path.join(prefix, 'drive_c', 'users', 'steamuser', 'AppData', 'Roaming', 'duskline', 'Saves', 'slot1.sav'));
    const steamGames = await findSteamGames({ platform: 'linux', home: path.join(tmp, 'linuxhome') });
    const dusk = steamGames.find((g) => g.name === 'Duskline');
    expect(dusk.protonPrefix).toBe(prefix);
    expect(steamGames.find((g) => g.name === 'Hollow Knight').protonPrefix).toBeNull(); // native game: no prefix
    const linuxEnv = { os: 'linux', home: path.join(tmp, 'linuxhome'), xdgData: path.join(tmp, 'linuxhome', '.local', 'share'), xdgConfig: path.join(tmp, 'linuxhome', '.config') };
    const [result] = await detectGames({ index, env: linuxEnv, installed: [dusk] });
    expect(result.status).toBe('ready');
    expect(result.saveFolder).toBe(path.join(dusk.protonPrefix, 'drive_c', 'users', 'steamuser', 'AppData', 'Roaming', 'duskline'));
  });
});

describe('learn mode', () => {
  test('finds the folder that changed while playing, ignoring noise', async () => {
    const roots = [path.join(tmp, 'learn', 'Roaming'), path.join(tmp, 'learn', 'Documents')];
    write(path.join(roots[0], 'OldGame', 'save.dat'));
    write(path.join(roots[0], 'Microsoft', 'thing.log'));
    const before = snapshotFolders(roots);
    const startedAt = Date.now();
    await new Promise((r) => setTimeout(r, 20));
    write(path.join(roots[1], 'My Games', 'Hexfall', 'Saves', 'slot1.sav')); // the game's save
    write(path.join(roots[0], 'SomeLauncher', 'Cache', 'blob.bin')); // noise: cache folder
    write(path.join(roots[0], 'Microsoft', 'thing.log'), 'changed'); // noise: Windows
    const after = snapshotFolders(roots);
    const candidates = findChangedFolders(before, after, { roots, startedAt, hints: ['Hexfall', 'Hexfall.exe'] });
    expect(candidates[0].folder).toBe(path.join(roots[1], 'My Games', 'Hexfall'));
    expect(candidates[0].nameMatch).toBe(true);
    expect(candidates.some((c) => c.folder.includes('Microsoft') || c.folder.includes('Cache'))).toBe(false);
  });

  test('a full session: waiting -> playing -> review', async () => {
    const home = path.join(tmp, 'learnhome');
    const env = { os: 'windows', home, winAppData: path.join(home, 'AppData', 'Roaming'), winLocalAppData: path.join(home, 'AppData', 'Local'), winDocuments: [path.join(home, 'Documents')] };
    fs.mkdirSync(env.winAppData, { recursive: true });
    let running = [];
    const { ProcessWatcher } = require('../src/main/services/processWatcher');
    const watcher = new ProcessWatcher({ lister: async () => running, intervalMs: 20 });
    const session = new LearnSession({ env, exeName: 'Hexfall.exe', gameName: 'Hexfall', watcher, quietMs: 10 });
    const steps = [];
    session.on('change', (s) => steps.push(s.step));
    session.start();
    running = ['Hexfall.exe'];
    await new Promise((r) => setTimeout(r, 80));
    write(path.join(env.winAppData, 'Hexfall', 'save0.dat'));
    running = [];
    await new Promise((r) => { session.on('change', (s) => s.step === 'review' && r()); });
    expect(steps).toEqual(['waiting', 'playing', 'scanning', 'review']);
    expect(session.state.candidates[0].folder).toBe(path.join(env.winAppData, 'Hexfall'));
  });
});

const realManifest = '/tmp/manifest.yaml';
(fs.existsSync(realManifest) ? describe : describe.skip)('the real database', () => {
  test('indexes and finds well-known games', () => {
    const real = buildIndex(fs.readFileSync(realManifest, 'utf8'));
    expect(real.games.length).toBeGreaterThan(15000);
    expect(lookup(real, { store: 'steam', storeId: '413150', name: '' }).name).toBe('Stardew Valley');
    expect(lookup(real, { store: 'epic', storeId: 'x', name: 'Crysis Remastered' }).files[0].path).toContain('CrysisRemastered');
  });
});
