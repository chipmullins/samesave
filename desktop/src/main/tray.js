// The icon by the clock (Windows) or in the menu bar (Mac). It's how you
// reach SameSave while the window is closed.
const path = require('path');
const { Tray, Menu, nativeImage, app } = require('electron');

let tray = null;

function createTray({ onOpen, onSyncAll, onInstallUpdate, onToggleLaunchAtLogin, onQuit }) {
  // Mac menu bars want a black "template" icon that adapts to light/dark mode.
  const file = process.platform === 'darwin' ? 'trayTemplate.png' : 'tray.png';
  const image = nativeImage.createFromPath(path.join(__dirname, 'assets', file));
  if (process.platform === 'darwin') image.setTemplateImage(true);

  tray = new Tray(image);
  tray.setToolTip('SameSave');
  tray.on('click', onOpen); // Windows: click the icon to open the window

  tray.update = ({ update, syncing }) => {
    const items = [
      { label: 'Open SameSave', click: onOpen },
      { label: syncing ? 'Syncing…' : 'Sync all now', enabled: !syncing, click: onSyncAll },
      { type: 'separator' },
    ];
    if (update && update.state === 'ready') {
      items.push({ label: `Restart to update (${update.version})`, click: onInstallUpdate }, { type: 'separator' });
    }
    items.push(
      {
        label: 'Start with my computer',
        type: 'checkbox',
        checked: app.getLoginItemSettings().openAtLogin,
        click: (item) => onToggleLaunchAtLogin(item.checked),
      },
      { label: 'Quit SameSave', click: onQuit },
    );
    tray.setContextMenu(Menu.buildFromTemplate(items));
  };
  tray.update({});
  return tray;
}

module.exports = { createTray };
