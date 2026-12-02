const path = require('path');
const { plan } = require('../src/main/services/uninstaller');

const base = { productName: 'SameSave', userData: '/home/chip/.config/SameSave', removeData: false };

test('Windows runs the installed uninstaller silently, and passes the delete flag only when asked', () => {
  const execPath = path.join('C:', 'Users', 'chip', 'AppData', 'Local', 'Programs', 'samesave', 'SameSave.exe');
  const keep = plan({ ...base, platform: 'win32', execPath });
  expect(keep).toEqual([{ kind: 'run', file: path.join(path.dirname(execPath), 'Uninstall SameSave.exe'), args: ['/S'] }]);
  const wipe = plan({ ...base, platform: 'win32', execPath, removeData: true });
  expect(wipe[0].args).toEqual(['/S', '--delete-app-data']);
});

test('Linux deletes the AppImage, and settings only when asked', () => {
  expect(plan({ ...base, platform: 'linux', execPath: '/tmp/x', appImage: '/home/chip/Apps/SameSave.AppImage' }))
    .toEqual([{ kind: 'delete', target: '/home/chip/Apps/SameSave.AppImage' }]);
  expect(plan({ ...base, platform: 'linux', execPath: '/tmp/x', appImage: '/a.AppImage', removeData: true }).map((s) => s.target))
    .toEqual(['/home/chip/.config/SameSave', '/a.AppImage']);
});

test('Mac moves the .app bundle to the Trash', () => {
  const steps = plan({ ...base, platform: 'darwin', execPath: '/Applications/SameSave.app/Contents/MacOS/SameSave' });
  expect(steps).toEqual([{ kind: 'trash', target: '/Applications/SameSave.app' }]);
});

test('never plans to touch anything outside the app and its own settings', () => {
  const steps = plan({ ...base, platform: 'linux', execPath: '/tmp/x', appImage: '/a.AppImage', removeData: true });
  for (const s of steps) expect(['/a.AppImage', base.userData]).toContain(s.target);
});
