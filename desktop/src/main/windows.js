// The app window. Closing it DESTROYS it (not just hides it), so while you
// play, SameSave is only the small background process plus the tray icon.
// That's the trick that keeps Electron's memory use low.
const path = require('path');
const { BrowserWindow, shell } = require('electron');

let win = null;

function createWindow(page = null) {
  win = new BrowserWindow({
    width: 1180, // wide enough for the game grid and the details panel side by side
    height: 780,
    minWidth: 720,
    minHeight: 520,
    show: false, // shown once the page has drawn, so there's no white flash
    backgroundColor: '#1c1716',
    title: 'SameSave',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    autoHideMenuBar: true,
    // Borderless: no separate title bar. The app's own dark top bar takes its
    // place. Windows/Linux draw their min/max/close buttons over it in our
    // colors; Mac shows its usual traffic lights, nudged to line up.
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin'
      ? { trafficLightPosition: { x: 16, y: 13 } }
      : { titleBarOverlay: { color: '#1c1716', symbolColor: '#cdbfbb', height: 40 } }),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'index.js'),
      // Security: the page can't touch Node.js or the file system directly.
      // It can only call the few functions preload/index.js exposes.
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.loadFile(path.join(__dirname, '..', '..', 'dist', 'renderer', 'index.html'), page ? { hash: page } : undefined);
  win.once('ready-to-show', () => win.show());

  // Never navigate the app window away from the app. Real web links open
  // in the user's normal browser instead.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });

  win.on('closed', () => { win = null; });
  return win;
}

// page: optionally open a specific page, e.g. 'detected' from a notification.
function showWindow(page = null) {
  const opening = !win;
  if (opening) createWindow(typeof page === 'string' ? page : null);
  else {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    if (typeof page === 'string') win.webContents.send('navigate', page);
  }
  for (const fn of showListeners) fn({ opening });
}

const showListeners = [];
function onShowWindow(fn) { showListeners.push(fn); }

function getWindow() { return win; }

// Sends data to the page if the window is open (it often isn't).
function sendToWindow(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

module.exports = { showWindow, getWindow, sendToWindow, onShowWindow };
