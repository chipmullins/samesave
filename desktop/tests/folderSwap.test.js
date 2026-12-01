// Simulates Windows file locking. Linux doesn't lock folders the way Windows
// does, so we make fs.promises.rename fail the way Windows would.
const fs = require('fs');
const os = require('os');
const path = require('path');
const AdmZip = require('adm-zip');
const { hashFolder } = require('samesave-shared');
const { replaceFolder, FolderInUseError } = require('../src/main/services/folderSwap');

const realRename = fs.promises.rename.bind(fs.promises);
const fast = { attempts: 3, delayMs: 5 };
let tmp;
let saveFolder;
let zip;
let newHash;

function lockError() {
  const err = new Error('EPERM: operation not permitted');
  err.code = 'EPERM';
  return err;
}

beforeEach(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'samesave-swap-'));
  saveFolder = path.join(tmp, 'Saved Games', 'CrysisRemastered');
  fs.mkdirSync(path.join(saveFolder, 'SaveGames'), { recursive: true });
  fs.writeFileSync(path.join(saveFolder, 'SaveGames', 'slot1.sav'), 'old save');
  fs.writeFileSync(path.join(saveFolder, 'stray.tmp'), 'should disappear');

  const src = path.join(tmp, 'new');
  fs.mkdirSync(path.join(src, 'SaveGames'), { recursive: true });
  fs.mkdirSync(path.join(src, 'Profiles'), { recursive: true });
  fs.writeFileSync(path.join(src, 'SaveGames', 'slot1.sav'), 'new save');
  fs.writeFileSync(path.join(src, 'Profiles', 'p.xml'), '<p/>');
  newHash = (await hashFolder(src)).hash;
  const z = new AdmZip(); z.addLocalFolder(src); zip = z.toBuffer();
});

afterEach(() => {
  jest.restoreAllMocks();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const leftovers = () => fs.readdirSync(path.dirname(saveFolder)).filter((n) => n.includes('samesave-'));
const read = (rel) => fs.readFileSync(path.join(saveFolder, rel), 'utf8');

test('normal case: whole folder swapped, stray files gone, nothing left behind', async () => {
  await replaceFolder(saveFolder, zip, newHash, fast);
  expect(read('SaveGames/slot1.sav')).toBe('new save');
  expect(fs.existsSync(path.join(saveFolder, 'stray.tmp'))).toBe(false);
  expect(leftovers()).toEqual([]);
});

test('a brief lock (antivirus) is waited out', async () => {
  let failures = 2;
  jest.spyOn(fs.promises, 'rename').mockImplementation(async (from, to) => {
    if (from === saveFolder && failures-- > 0) throw lockError();
    return realRename(from, to);
  });
  await replaceFolder(saveFolder, zip, newHash, fast);
  expect(read('SaveGames/slot1.sav')).toBe('new save');
  expect(leftovers()).toEqual([]);
});

test('folder stays locked (File Explorer open): swaps the contents instead', async () => {
  jest.spyOn(fs.promises, 'rename').mockImplementation(async (from, to) => {
    if (from === saveFolder || to === saveFolder) throw lockError(); // the folder itself can't move
    return realRename(from, to);
  });
  await replaceFolder(saveFolder, zip, newHash, fast);
  expect(read('SaveGames/slot1.sav')).toBe('new save');
  expect(read('Profiles/p.xml')).toBe('<p/>');
  expect(fs.existsSync(path.join(saveFolder, 'stray.tmp'))).toBe(false);
  expect((await hashFolder(saveFolder)).hash).toBe(newHash);
  expect(leftovers()).toEqual([]);
});

test('a file in use (game still open): everything put back, clear message', async () => {
  const lockedFile = path.join(saveFolder, 'stray.tmp');
  jest.spyOn(fs.promises, 'rename').mockImplementation(async (from, to) => {
    if (from === saveFolder || to === saveFolder || from === lockedFile) throw lockError();
    return realRename(from, to);
  });
  const before = (await hashFolder(saveFolder)).hash;
  await expect(replaceFolder(saveFolder, zip, newHash, fast)).rejects.toBeInstanceOf(FolderInUseError);
  await expect(replaceFolder(saveFolder, zip, newHash, fast)).rejects.toThrow(/Close the game/);
  expect((await hashFolder(saveFolder)).hash).toBe(before); // exactly as it was
  expect(read('SaveGames/slot1.sav')).toBe('old save');
  // The temp download is cleaned up; the (now empty) holding folder may remain only if undo failed.
  expect(leftovers().filter((n) => n.includes('samesave-new-'))).toEqual([]);
});

test('cleans up temp folders left by an earlier crash (like the one from the EPERM bug)', async () => {
  const stale = path.join(path.dirname(saveFolder), '.CrysisRemastered.samesave-new-3130b156');
  fs.mkdirSync(stale);
  fs.writeFileSync(path.join(stale, 'x'), 'x');
  await replaceFolder(saveFolder, zip, newHash, fast);
  expect(fs.existsSync(stale)).toBe(false);
});
