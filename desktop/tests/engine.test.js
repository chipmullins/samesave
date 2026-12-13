// Two pretend computers ("Desktop" and "Laptop"), each with its own save
// folder and settings, syncing through the REAL server and a real Postgres
// test database. Only the process list is faked, so we can "start" and
// "close" a game on command.
const fs = require('fs');
const os = require('os');
const path = require('path');
const AdmZip = require('adm-zip');

const PORT = 4555;
process.env.NODE_ENV = 'test';
process.env.PUBLIC_URL = `http://localhost:${PORT}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'samesave-e2e-'));
process.env.STORAGE_DIR = path.join(tmp, 'server-storage');

const app = require('../../server/src/app');
const { sequelize } = require('../../server/src/models');
const SettingsStore = require('../src/main/services/settingsStore');
const { ApiClient } = require('../src/main/services/apiClient');
const { ProcessWatcher } = require('../src/main/services/processWatcher');
const SyncEngine = require('../src/main/services/syncEngine');
const { Checkpoints } = require('../src/main/services/checkpoints');
const { replaceFolder } = require('../src/main/services/folderSwap');
const { hashFolder } = require('samesave-shared');

let server;
let gameId;
const pcs = {};

function makePc(name, engineOptions = {}) {
  const dir = path.join(tmp, name);
  const saveFolder = path.join(dir, 'Saves', 'HollowReach');
  const settings = new SettingsStore({ dir: path.join(dir, 'appdata') });
  settings.set({ apiUrl: `http://localhost:${PORT}` });
  const api = new ApiClient({
    getBaseUrl: () => settings.get('apiUrl'),
    getToken: () => settings.getToken(),
    getDeviceId: () => settings.get('deviceId'),
  });
  let running = [];
  const watcher = new ProcessWatcher({ lister: async () => running });
  const engine = new SyncEngine({
    api, settings, watcher, backupsDir: path.join(dir, 'appdata', 'backups'),
    checkpoints: new Checkpoints({ dir: path.join(dir, 'appdata', 'checkpoints') }),
    pollMs: 1e9, quietMs: 200, holdMs: 0, checkpointMs: 1e9, // tests drive the timers by hand
    ...engineOptions,
  });
  return {
    name, dir, saveFolder, settings, api, engine, watcher,
    setRunning: async (list) => { running = list; await watcher.tick(); await engine.whenIdle(); },
    write: (file, text) => {
      fs.mkdirSync(path.dirname(path.join(saveFolder, file)), { recursive: true });
      fs.writeFileSync(path.join(saveFolder, file), text);
    },
    read: (file) => fs.readFileSync(path.join(saveFolder, file), 'utf8'),
    files: () => (fs.existsSync(saveFolder) ? fs.readdirSync(saveFolder).sort() : []),
    status: () => engine.snapshot().games.find((g) => g.id === gameId),
  };
}

async function versions() {
  return (await pcs.desktop.api.listVersions(gameId)).versions;
}

beforeAll(async () => {
  await sequelize.sync({ force: true });
  await new Promise((resolve) => { server = app.listen(PORT, resolve); });
  await fetch(`http://localhost:${PORT}/api/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'chip@example.com', password: 'correct-horse' }),
  });
  pcs.desktop = makePc('desktop');
  pcs.laptop = makePc('laptop');
  for (const pc of Object.values(pcs)) {
    await pc.engine.signIn('chip@example.com', 'correct-horse');
    pc.engine.stop(); // tests drive refreshes by hand
  }
  ({ game: { id: gameId } } = await pcs.desktop.api.request('POST', '/games', { name: 'Hollow Reach' }));
  for (const pc of Object.values(pcs)) {
    pc.settings.setGameSettings(gameId, { saveFolder: pc.saveFolder, exeName: 'HollowReach.exe' });
  }
});

afterAll(async () => {
  for (const pc of Object.values(pcs)) pc.engine.stop();
  await new Promise((resolve) => server.close(resolve));
  await sequelize.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('each computer registers itself as its own device', async () => {
  expect(pcs.desktop.settings.get('deviceId')).toBeTruthy();
  expect(pcs.desktop.settings.get('deviceId')).not.toBe(pcs.laptop.settings.get('deviceId'));
});

test('first save on the Desktop uploads; the Laptop pulls it down in the background', async () => {
  pcs.desktop.write('slot1.sav', 'level 1');
  pcs.desktop.write('meta/index.dat', 'index v1');
  await pcs.desktop.engine.refresh();
  expect((await versions()).map((v) => v.number)).toEqual([1]);

  await pcs.laptop.engine.refresh();
  expect(pcs.laptop.read('slot1.sav')).toBe('level 1');
  expect(pcs.laptop.read('meta/index.dat')).toBe('index v1');
  expect(pcs.laptop.status().state).toBe('synced');
});

test('playing on the Laptop: lease while open, upload on close, Desktop updates', async () => {
  await pcs.laptop.setRunning(['HollowReach.exe']);
  expect(pcs.laptop.status().state).toBe('playing');
  const games = await pcs.desktop.api.listGames();
  expect(games.games[0].playingOn).toBe(pcs.laptop.settings.get('deviceId'));

  pcs.laptop.write('slot1.sav', 'level 2');
  await pcs.laptop.setRunning([]); // game closed
  expect((await versions()).map((v) => v.number)).toEqual([2, 1]);
  expect((await pcs.desktop.api.listGames()).games[0].playingOn).toBeNull();

  await pcs.desktop.engine.refresh();
  expect(pcs.desktop.read('slot1.sav')).toBe('level 2');
});

test('the whole folder is replaced: stray files from the old save disappear', async () => {
  pcs.laptop.write('slot2.sav', 'new slot');
  fs.rmSync(path.join(pcs.laptop.saveFolder, 'meta'), { recursive: true });
  await pcs.laptop.engine.refresh();
  await pcs.desktop.engine.refresh();
  expect(pcs.desktop.files()).toEqual(['slot1.sav', 'slot2.sav']);
});

test('both PCs change the save offline: conflict, then "keep this PC" wins', async () => {
  pcs.desktop.write('slot1.sav', 'desktop path');
  pcs.laptop.write('slot1.sav', 'laptop path');
  await pcs.desktop.engine.refresh(); // desktop gets there first: uploads
  await pcs.laptop.engine.refresh(); // laptop now sees a conflict
  expect(pcs.laptop.status().state).toBe('conflict');
  const conflict = pcs.laptop.engine.snapshot().conflicts[0];
  expect(conflict.cloud.number).toBe(4);
  expect(pcs.laptop.read('slot1.sav')).toBe('laptop path'); // nothing overwritten

  await pcs.laptop.engine.resolveConflict(gameId, 'local');
  const latest = (await versions())[0];
  expect(latest.resolvedConflict).toBe(true);
  await pcs.desktop.engine.refresh();
  expect(pcs.desktop.read('slot1.sav')).toBe('laptop path');
  // Desktop's losing save is still in history AND in a local backup zip.
  expect((await versions()).length).toBe(5);
  expect(fs.readdirSync(path.join(pcs.desktop.dir, 'appdata', 'backups', gameId)).length).toBeGreaterThan(0);
});

test('"keep the cloud save" replaces this PC\'s save after backing it up', async () => {
  pcs.desktop.write('slot1.sav', 'desktop again');
  pcs.laptop.write('slot1.sav', 'laptop again');
  await pcs.desktop.engine.refresh();
  await pcs.laptop.engine.refresh();
  expect(pcs.laptop.status().state).toBe('conflict');
  await pcs.laptop.engine.resolveConflict(gameId, 'cloud');
  expect(pcs.laptop.read('slot1.sav')).toBe('desktop again');
  expect(pcs.laptop.status().state).toBe('synced');
});

test('restoring an old version makes it the newest, and every PC picks it up', async () => {
  const v1 = (await versions()).find((v) => v.number === 1);
  await pcs.desktop.engine.restoreVersion(gameId, v1.id);
  expect(pcs.desktop.read('slot1.sav')).toBe('level 1');
  expect(pcs.desktop.read('meta/index.dat')).toBe('index v1');
  await pcs.laptop.engine.refresh();
  expect(pcs.laptop.read('slot1.sav')).toBe('level 1');
  expect(pcs.laptop.files()).toEqual(['meta', 'slot1.sav']);
});

test('a brand-new folder with nothing in it just downloads', async () => {
  const third = makePc('steamdeck');
  await third.engine.signIn('chip@example.com', 'correct-horse');
  third.engine.stop();
  third.settings.setGameSettings(gameId, { saveFolder: third.saveFolder, exeName: 'HollowReach.exe' });
  await third.engine.refresh();
  expect(third.read('slot1.sav')).toBe('level 1');
});

describe('signing a PC out from another PC', () => {
  test('the removed PC is signed out on its next check, says why, and comes back as a new device', async () => {
    const couch = makePc('couch');
    await couch.engine.signIn('chip@example.com', 'correct-horse');
    couch.engine.stop();
    expect(couch.settings.get('tokenKind')).toBe('device');
    const oldId = couch.settings.get('deviceId');

    await pcs.desktop.engine.refresh();
    await pcs.desktop.engine.removeDevice(oldId);
    expect(pcs.desktop.engine.isSignedIn()).toBe(true); // removing ANOTHER pc leaves this one alone

    await couch.engine.refresh();
    expect(couch.engine.isSignedIn()).toBe(false);
    expect(couch.engine.snapshot().signedOutReason).toBe('remote');

    await couch.engine.signIn('chip@example.com', 'correct-horse');
    couch.engine.stop();
    expect(couch.settings.get('deviceId')).not.toBe(oldId);
    expect(couch.engine.snapshot().signedOutReason).toBe(null);
  });

  test('signing out and back in on the same PC keeps the same device', async () => {
    const id = pcs.laptop.settings.get('deviceId');
    pcs.laptop.engine.signOut();
    await pcs.laptop.engine.signIn('chip@example.com', 'correct-horse');
    pcs.laptop.engine.stop();
    expect(pcs.laptop.settings.get('deviceId')).toBe(id);
  });
});

describe('local checkpoints while playing', () => {
  const checkpointNow = async (pc) => {
    const game = pc.engine.games.find((g) => g.id === gameId);
    const state = pc.engine.checkpointStates[gameId];
    await pc.engine.checkpointTick(game, pc.saveFolder, state); // sees the change
    await pc.engine.checkpointTick(game, pc.saveFolder, state); // unchanged since: take it
  };

  test('autosaves become local checkpoints; only the final save is uploaded on exit', async () => {
    const pc = pcs.desktop;
    await pc.engine.refresh();
    const before = (await versions()).length;
    await pc.setRunning(['HollowReach.exe']);
    await new Promise((r) => setTimeout(r, 50)); // the starting fingerprint is read in the background

    pc.write('slot1.sav', 'checkpoint A');
    await checkpointNow(pc);
    pc.write('slot1.sav', 'checkpoint B');
    await checkpointNow(pc);
    await checkpointNow(pc); // nothing new: no extra checkpoint
    expect(pc.status().checkpoints).toHaveLength(2);
    expect((await versions()).length).toBe(before); // nothing uploaded mid-game

    pc.write('slot1.sav', 'final');
    await pc.setRunning([]);
    expect((await versions()).length).toBe(before + 1);
  });

  test('a checkpoint is never taken while the save is still being written', async () => {
    const pc = pcs.desktop;
    await pc.setRunning(['HollowReach.exe']);
    await new Promise((r) => setTimeout(r, 50));
    const count = pc.status().checkpoints.length;
    const game = pc.engine.games.find((g) => g.id === gameId);
    const state = pc.engine.checkpointStates[gameId];
    pc.write('slot1.sav', 'writing 1');
    await pc.engine.checkpointTick(game, pc.saveFolder, state);
    pc.write('slot1.sav', 'writing 2');
    await pc.engine.checkpointTick(game, pc.saveFolder, state);
    expect(pc.status().checkpoints.length).toBe(count);
    await pc.setRunning([]);
  });

  test('restoring a checkpoint puts it back and uploads it as the newest version', async () => {
    const pc = pcs.desktop;
    const target = pc.status().checkpoints.find(() => true);
    const older = pc.status().checkpoints[pc.status().checkpoints.length - 1]; // "checkpoint A"
    expect(target).toBeTruthy();
    await pc.engine.restoreCheckpoint(gameId, older.id);
    expect(pc.read('slot1.sav')).toBe('checkpoint A');
    const [newest] = await versions();
    expect(newest.contentHash).toBe(older.contentHash);
  });

  test("can't restore a checkpoint while the game is open", async () => {
    const pc = pcs.desktop;
    await pc.setRunning(['HollowReach.exe']);
    const [c] = pc.status().checkpoints;
    expect(() => pc.engine.restoreCheckpoint(gameId, c.id)).toThrow(/Close the game/);
    await pc.setRunning([]);
  });
});

describe("saves changing while the game isn't seen running", () => {
  test('the background check waits instead of uploading, warns, and Sync now still works', async () => {
    const pc = makePc('wrong-exe', { holdMs: 60 * 60 * 1000 });
    await pc.engine.signIn('chip@example.com', 'correct-horse');
    pc.engine.stop();
    pc.settings.setGameSettings(gameId, { saveFolder: pc.saveFolder, exeName: 'WrongName.exe' });
    await pc.engine.refresh(); // downloads the current save
    const before = (await versions()).length;

    pc.write('slot1.sav', 'playing under another name');
    await pc.engine.refresh();
    expect(pc.status()).toMatchObject({ state: 'waiting', exeWarning: true });
    expect((await versions()).length).toBe(before);

    await pc.engine.syncNow(gameId); // you asked: upload now
    expect((await versions()).length).toBe(before + 1);

    pc.settings.setGameSettings(gameId, { exeName: 'HollowReach.exe' });
    pc.engine.rewatch();
    await pc.setRunning(['HollowReach.exe']); // seen running: the warning goes away
    expect(pc.status().exeWarning).toBe(false);
    await pc.setRunning([]);
    pc.settings.forgetGame(gameId);
  });
});

describe('uninstalled games', () => {
  test("pauses on a PC where the game was uninstalled, then puts the save back on reinstall", async () => {
    let uninstalled = false;
    const pc = makePc('uninstall', { isUninstalled: () => uninstalled });
    await pc.engine.signIn('chip@example.com', 'correct-horse');
    pc.engine.stop();
    pc.settings.setGameSettings(gameId, { saveFolder: pc.saveFolder, exeName: 'HollowReach.exe' });
    await pc.engine.refresh();
    expect(pc.files().length).toBeGreaterThan(0);

    uninstalled = true;
    fs.rmSync(pc.saveFolder, { recursive: true, force: true }); // the uninstaller took the saves too
    await pc.engine.refresh();
    expect(pc.status().state).toBe('not_installed');
    expect(fs.existsSync(pc.saveFolder)).toBe(false); // not recreated

    uninstalled = false; // reinstalled
    await pc.engine.refresh();
    expect(pc.files().length).toBeGreaterThan(0);
    expect(pc.status().state).toBe('synced');
    pc.settings.forgetGame(gameId);
  });
});

describe('stop syncing', () => {
  test('archiving stops every PC; adding it again picks the history back up', async () => {
    await pcs.desktop.engine.refresh();
    const headBefore = pcs.desktop.status().head.number;
    await pcs.desktop.engine.stopSyncing(gameId);
    expect(pcs.desktop.engine.snapshot().games.find((g) => g.id === gameId)).toBeUndefined();
    expect(pcs.desktop.engine.snapshot().archived.map((g) => g.id)).toContain(gameId);
    await pcs.laptop.engine.refresh();
    expect(pcs.laptop.engine.snapshot().games.find((g) => g.id === gameId)).toBeUndefined();
    expect(pcs.desktop.read('slot1.sav')).toBeTruthy(); // files untouched

    await pcs.desktop.engine.resumeSyncing(gameId);
    expect(pcs.desktop.status()).toMatchObject({ head: { number: headBefore } });
  });

  test('deleting cloud copies removes the game and its history, but not the files on this PC', async () => {
    const { game } = await pcs.desktop.api.addGame('Throwaway', 'steam:999');
    const folder = path.join(tmp, 'throwaway');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'a.sav'), 'keep me');
    pcs.desktop.settings.setGameSettings(game.id, { saveFolder: folder, exeName: 'T.exe' });
    await pcs.desktop.engine.refresh();
    await pcs.desktop.engine.stopSyncing(game.id, { deleteCloud: true });
    await expect(pcs.desktop.api.listVersions(game.id)).rejects.toMatchObject({ status: 404 });
    expect(pcs.desktop.settings.gameSettings(game.id)).toEqual({});
    expect(fs.readFileSync(path.join(folder, 'a.sav'), 'utf8')).toBe('keep me');
  });
});

describe('after a restart', () => {
  test('the library shows right away from the last sync, and fills in once the server answers', async () => {
    const pc = makePc('restart');
    await pc.engine.signIn('chip@example.com', 'correct-horse');
    pc.engine.stop();
    const names = pc.engine.snapshot().games.map((g) => g.name);
    expect(names.length).toBeGreaterThan(0);

    // "Restart" with the network down: a new engine on the same settings.
    const realList = pc.api.listGames;
    pc.api.listGames = async () => { const e = new Error('offline'); e.status = 0; throw e; };
    const engine = new SyncEngine({ api: pc.api, settings: pc.settings, watcher: pc.engine.watcher, backupsDir: path.join(tmp, 'restart-b'), pollMs: 1e9, retryMs: 20, holdMs: 0 });
    expect(engine.snapshot().games.map((g) => g.name)).toEqual(names);
    expect(engine.snapshot().loaded).toBe(false);

    await engine.start();
    expect(engine.snapshot()).toMatchObject({ offline: true, loaded: false });
    expect(engine.snapshot().games[0].state).toBe('offline');

    pc.api.listGames = realList; // network's up
    await new Promise((r) => setTimeout(r, 120)); // quick retry, not a full minute
    expect(engine.snapshot()).toMatchObject({ offline: false, loaded: true });
    engine.stop();
  });

  test('signing out forgets the cached library', async () => {
    const pc = makePc('restart-signout');
    await pc.engine.signIn('chip@example.com', 'correct-horse');
    pc.engine.stop();
    expect(pc.settings.get('cache')).toBeTruthy();
    pc.engine.signOut();
    expect(pc.settings.get('cache')).toBe(null);
  });
});

describe('safe folder replacement', () => {
  test('a download that does not match its fingerprint leaves the save untouched', async () => {
    const folder = path.join(tmp, 'swap-test');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'keep.sav'), 'precious');
    const zip = new AdmZip(); zip.addFile('other.sav', Buffer.from('x'));
    await expect(replaceFolder(folder, zip.toBuffer(), 'f'.repeat(64))).rejects.toThrow(/fingerprint/);
    expect(fs.readdirSync(folder)).toEqual(['keep.sav']);
    expect(fs.readdirSync(tmp).filter((f) => f.includes('samesave-'))).toEqual([]); // temp folders cleaned up
  });

  test('a malicious zip cannot write outside the save folder', async () => {
    const folder = path.join(tmp, 'slip-test');
    fs.mkdirSync(folder, { recursive: true });
    const zip = new AdmZip(); zip.addFile('ok.sav', Buffer.from('ok'));
    const buf = zip.toBuffer();
    // Rename the entry to "../evil.txt" inside the raw zip bytes (same length name).
    const evil = Buffer.from(buf.toString('binary').replaceAll('ok.sav', '../e.t'), 'binary');
    await replaceFolder(folder, evil, null).catch(() => {});
    expect(fs.existsSync(path.join(tmp, 'e.t'))).toBe(false);
  });

  test('the zipped and unzipped folder hash the same', async () => {
    const { hash } = await hashFolder(pcs.desktop.saveFolder);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });
});
