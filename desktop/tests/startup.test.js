const fs = require('fs');
const os = require('os');
const path = require('path');
const Startup = require('../src/main/services/startup');
const SettingsStore = require('../src/main/services/settingsStore');

let tmp;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'samesave-startup-')); });
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

// Stand-in for Electron's app object. Behaves like the real one on Windows:
// entries are stored by name, and "openAtLogin" only checks the DEFAULT name.
const DEFAULT = 'dev.samesave.app';
function fakeApp({ packaged = true } = {}) {
  const reg = {}; // name -> { enabled }
  return {
    isPackaged: packaged,
    calls: [],
    reg,
    getLoginItemSettings: () => ({
      openAtLogin: Boolean(reg[DEFAULT]),
      launchItems: Object.entries(reg).map(([name, v]) => ({ name, enabled: v.enabled })),
    }),
    setLoginItemSettings(opts) {
      this.calls.push(opts);
      const name = opts.name || DEFAULT;
      if (opts.openAtLogin) reg[name] = { enabled: opts.enabled !== false };
      else delete reg[name];
    },
  };
}

test('Windows: turned on the first time the installed app runs, starting hidden in the tray', () => {
  const app = fakeApp();
  const startup = new Startup({ app, settings: new SettingsStore({ dir: tmp }), platform: 'win32' });
  startup.applyDefault();
  expect(startup.isEnabled()).toBe(true);
  expect(app.calls.at(-1)).toMatchObject({ openAtLogin: true, args: ['--hidden'], name: 'SameSave' });
});

test("the user's choice sticks: switched off stays off on later launches", () => {
  const app = fakeApp();
  const settings = new SettingsStore({ dir: tmp });
  new Startup({ app, settings, platform: 'win32' }).applyDefault();
  new Startup({ app, settings, platform: 'win32' }).setEnabled(false);
  new Startup({ app, settings: new SettingsStore({ dir: tmp }), platform: 'win32' }).applyDefault(); // next launch
  expect(new Startup({ app, settings, platform: 'win32' }).isEnabled()).toBe(false);
});

test('never registers itself while developing', () => {
  const app = fakeApp({ packaged: false });
  new Startup({ app, settings: new SettingsStore({ dir: tmp }), platform: 'win32' }).applyDefault();
  expect(app.calls).toEqual([]);
});

test('Linux / Steam Deck: writes and removes an autostart entry for the AppImage', () => {
  const home = path.join(tmp, 'home');
  const startup = new Startup({
    app: fakeApp(), settings: new SettingsStore({ dir: tmp }), platform: 'linux', home,
    env: { APPIMAGE: '/home/deck/Applications/SameSave-0.1.0.AppImage' },
  });
  startup.applyDefault();
  const file = path.join(home, '.config', 'autostart', 'samesave.desktop');
  expect(fs.readFileSync(file, 'utf8')).toContain('Exec="/home/deck/Applications/SameSave-0.1.0.AppImage" --hidden');
  expect(startup.setEnabled(false)).toBe(false);
  expect(fs.existsSync(file)).toBe(false);
});

test('Windows: the toggle reads back ON after switching it on (the bug from Dec 1)', () => {
  const app = fakeApp();
  const startup = new Startup({ app, settings: new SettingsStore({ dir: tmp }), platform: 'win32' });
  expect(startup.setEnabled(true)).toBe(true);
  expect(app.reg.SameSave).toEqual({ enabled: true });
  expect(startup.setEnabled(false)).toBe(false);
  expect(app.reg.SameSave).toBeUndefined();
});

test('Windows: switched off in Task Manager shows as off, and turning it on re-enables it', () => {
  const app = fakeApp();
  app.reg.SameSave = { enabled: false };
  const startup = new Startup({ app, settings: new SettingsStore({ dir: tmp }), platform: 'win32' });
  expect(startup.isEnabled()).toBe(false);
  expect(startup.setEnabled(true)).toBe(true);
});

test('Windows: an entry from an older version is moved to the new name and stays on', () => {
  const app = fakeApp();
  app.reg[DEFAULT] = { enabled: true };
  const settings = new SettingsStore({ dir: tmp });
  settings.set({ startupDefaultApplied: true });
  const startup = new Startup({ app, settings, platform: 'win32' });
  startup.applyDefault();
  expect(app.reg[DEFAULT]).toBeUndefined();
  expect(startup.isEnabled()).toBe(true);
});

test('Mac: reads the login item back, and spots when macOS wants approval', () => {
  let state = { openAtLogin: false, status: 'not-registered' };
  const app = {
    isPackaged: true,
    getLoginItemSettings: () => state,
    setLoginItemSettings: (opts) => { state = opts.openAtLogin ? { openAtLogin: false, status: 'requires-approval' } : { openAtLogin: false, status: 'not-registered' }; },
  };
  const startup = new Startup({ app, settings: new SettingsStore({ dir: tmp }), platform: 'darwin' });
  expect(startup.setEnabled(true)).toBe(false); // not on until approved
  expect(startup.needsApproval()).toBe(true);
  state = { openAtLogin: true, status: 'enabled' }; // the user allowed it
  expect(startup.isEnabled()).toBe(true);
  expect(startup.needsApproval()).toBe(false);
});
