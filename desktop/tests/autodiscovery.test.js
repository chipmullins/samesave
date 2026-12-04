// Finding new games without a manual rescan, and noticing uninstalls.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { findSteamGames } = require('../src/main/services/detection/steam');
const { detectOne } = require('../src/main/services/detection/detector');
const { InstallWatcher } = require('../src/main/services/installWatcher');
const DetectionService = require('../src/main/services/detection/detectionService');
const SettingsStore = require('../src/main/services/settingsStore');

let tmp;
beforeAll(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'samesave-auto-')); });
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const write = (p, text) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };

test('Steam: a game that is still downloading shows as installing, not ready', async () => {
  const home = path.join(tmp, 'home');
  const apps = path.join(home, '.steam', 'steam', 'steamapps');
  const acf = (id, name, flags) => write(path.join(apps, `appmanifest_${id}.acf`),
    `"AppState"\n{\n\t"appid"\t\t"${id}"\n\t"name"\t\t"${name}"\n\t"StateFlags"\t\t"${flags}"\n\t"installdir"\t\t"${name}"\n}\n`);
  acf(1, 'Done', 4);
  acf(2, 'Downloading', 1026);
  for (const n of ['Done', 'Downloading']) fs.mkdirSync(path.join(apps, 'common', n), { recursive: true });

  const games = await findSteamGames({ platform: 'linux', home });
  expect(games.find((g) => g.name === 'Done').installing).toBe(false);
  expect(games.find((g) => g.name === 'Downloading').installing).toBe(true);
  const result = detectOne(games.find((g) => g.name === 'Downloading'), { byName: {}, bySteam: {}, byGog: {} }, { os: 'linux' });
  expect(result.status).toBe('installing');
});

test('install watcher: a burst of manifest changes becomes one rescan; other files are ignored', async () => {
  const folder = path.join(tmp, 'steamapps');
  fs.mkdirSync(folder, { recursive: true });
  const fakeWatchers = [];
  const watch = (dir, cb) => { const w = new EventEmitter(); w.close = () => {}; w.fire = cb; fakeWatchers.push(w); return w; };
  const watcher = new InstallWatcher({ getFolders: async () => [folder], debounceMs: 30, watch });
  let changes = 0;
  watcher.on('change', () => { changes += 1; });
  await watcher.start();

  fakeWatchers[0].fire('change', 'appmanifest_10.acf');
  fakeWatchers[0].fire('change', 'appmanifest_10.acf');
  fakeWatchers[0].fire('rename', 'appmanifest_11.acf');
  fakeWatchers[0].fire('change', 'downloading.tmp'); // not a manifest
  await new Promise((r) => setTimeout(r, 80));
  expect(changes).toBe(1);
  watcher.stop();
});

describe('uninstalled here', () => {
  const games = [
    { id: '00000000-0000-4000-8000-000000000001', manifestKey: 'steam:10', name: 'Tidebreaker' },
    { id: '00000000-0000-4000-8000-000000000002', manifestKey: 'learned:mygame.exe', name: 'Hand added' },
    { id: '00000000-0000-4000-8000-000000000003', manifestKey: 'steam:30', name: 'Never installed here' },
  ];
  let results;
  let service;
  let settings;
  beforeEach(() => {
    settings = new SettingsStore({ dir: fs.mkdtempSync(path.join(tmp, 'settings-')) });
    results = [{ key: 'steam:10', status: 'ready', name: 'Tidebreaker' }];
    service = new DetectionService({
      api: {}, settings, engine: { games, refresh: async () => {} },
      manifestStore: { get: async () => ({}) },
      detect: async () => results,
    });
  });

  test('only a game this PC had installed is paused once its store stops listing it', async () => {
    await service.scan();
    expect(games.map((g) => service.isUninstalled(g))).toEqual([false, false, false]);

    results = []; // Steam no longer lists Tidebreaker
    await service.scan();
    expect(service.isUninstalled(games[0])).toBe(true); // was installed here, now gone
    expect(service.isUninstalled(games[1])).toBe(false); // set up by hand: never paused
    expect(service.isUninstalled(games[2])).toBe(false); // never installed on this PC

    results = [{ key: 'steam:10', status: 'ready', name: 'Tidebreaker' }]; // reinstalled
    await service.scan();
    expect(service.isUninstalled(games[0])).toBe(false);
  });

  test('a failed scan never pauses anything', async () => {
    await service.scan();
    service.detect = async () => { throw new Error('disk asleep'); };
    await service.scan();
    expect(service.isUninstalled(games[0])).toBe(false);
  });
});
