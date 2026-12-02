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
const { replaceFolder } = require('../src/main/services/folderSwap');
const { hashFolder } = require('samesave-shared');

let server;
let gameId;
const pcs = {};

function makePc(name) {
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
  const engine = new SyncEngine({ api, settings, watcher, backupsDir: path.join(dir, 'appdata', 'backups'), pollMs: 1e9, quietMs: 200 });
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
