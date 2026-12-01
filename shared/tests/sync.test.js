const fs = require('fs');
const os = require('os');
const path = require('path');
const { hashFolder, folderHashOrNull, decideLaunch, decideExit, LAUNCH, EXIT, waitForQuiet } = require('../src');

describe('decideLaunch: the launch-check grid', () => {
  const cases = [
    // [local, base, head, expected, what it means]
    ['A', 'A', 'A', LAUNCH.IN_SYNC, 'nothing changed anywhere'],
    ['A', 'A', 'B', LAUNCH.DOWNLOAD, 'another device played'],
    ['B', 'A', 'A', LAUNCH.UPLOAD, 'this PC has unsynced changes'],
    ['B', 'A', 'C', LAUNCH.CONFLICT, 'both sides changed'],
    ['B', 'A', 'B', LAUNCH.ADOPT, 'both changed the same way'],
    [null, 'A', 'B', LAUNCH.DOWNLOAD, 'save folder missing'],
    [null, null, 'B', LAUNCH.DOWNLOAD, 'brand-new computer'],
    ['A', null, 'A', LAUNCH.ADOPT, 'fresh install, already identical'],
    ['A', null, 'B', LAUNCH.CONFLICT, 'never-synced local save vs cloud'],
    ['A', null, null, LAUNCH.UPLOAD, 'first upload'],
    [null, null, null, LAUNCH.NOTHING_YET, 'no save anywhere'],
  ];
  test.each(cases)('local=%s base=%s head=%s -> %s (%s)', (local, base, head, expected) => {
    expect(decideLaunch({ local, base, head })).toBe(expected);
  });
});

describe('decideExit', () => {
  test('uploads only when the save changed', () => {
    expect(decideExit({ local: 'B', base: 'A' })).toBe(EXIT.UPLOAD);
    expect(decideExit({ local: 'A', base: 'A' })).toBe(EXIT.NOTHING);
    expect(decideExit({ local: null, base: 'A' })).toBe(EXIT.NOTHING);
  });
});

describe('hashFolder', () => {
  let dir;
  const write = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  };
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'samesave-')); });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  test('same contents give the same hash, whatever the file times', async () => {
    write('slot1.sav', 'hello');
    write('meta/index.dat', 'world');
    const first = await hashFolder(dir);
    fs.utimesSync(path.join(dir, 'slot1.sav'), new Date(2000, 1, 1), new Date(2000, 1, 1));
    const second = await hashFolder(dir);
    expect(second.hash).toBe(first.hash);
    expect(first.files.map((f) => f.path)).toEqual(['meta/index.dat', 'slot1.sav']);
  });

  test('changing, adding or deleting any file changes the hash', async () => {
    write('slot1.sav', 'hello');
    const base = (await hashFolder(dir)).hash;
    write('slot1.sav', 'hellO');
    const edited = (await hashFolder(dir)).hash;
    write('extra.sav', '');
    const added = (await hashFolder(dir)).hash;
    fs.rmSync(path.join(dir, 'extra.sav'));
    expect(new Set([base, edited, added]).size).toBe(3);
    expect((await hashFolder(dir)).hash).toBe(edited);
  });

  test('an empty or missing folder means "no save"', async () => {
    expect(await folderHashOrNull(dir)).toBeNull();
    expect(await folderHashOrNull(path.join(dir, 'nope'))).toBeNull();
  });

  test('waitForQuiet waits until writes stop', async () => {
    write('slot1.sav', 'v1');
    setTimeout(() => write('slot1.sav', 'v2'), 150);
    const settled = await waitForQuiet(dir, { quietMs: 400, checkEveryMs: 50 });
    write('check.tmp', ''); fs.rmSync(path.join(dir, 'check.tmp'));
    expect(settled.hash).toBe((await hashFolder(dir)).hash);
  });
});
