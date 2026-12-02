const fs = require('fs');
const os = require('os');
const path = require('path');
const Startup = require('../src/main/services/startup');
const SettingsStore = require('../src/main/services/settingsStore');

let tmp;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'samesave-startup-')); });
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

// Stand-in for Electron's app object (Windows/Mac behavior).
function fakeApp({ packaged = true } = {}) {
  let login = { openAtLogin: false };
  return {
    isPackaged: packaged,
    calls: [],
    getLoginItemSettings: () => login,
    setLoginItemSettings(opts) { this.calls.push(opts); login = { openAtLogin: opts.openAtLogin }; },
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
  expect(app.getLoginItemSettings().openAtLogin).toBe(false);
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
