// The bridge between the window (React) and the background process.
// The page calls window.samesave.something(); preload forwards it here;
// these handlers do the real work and return plain data.
//
// Everything coming from the page is checked first. If the page were ever
// tricked into running bad code, it still can't do more than these allow.
const path = require('path');
const { ipcMain, dialog, shell } = require('electron');

function registerIpc({ engine, settings, api, updater, detection, startup, uninstaller, getWindow, getState }) {
  const gameIds = () => new Set(engine.games.map((g) => g.id));
  const requireGame = (gameId) => {
    if (typeof gameId !== 'string' || !gameIds().has(gameId)) throw new Error('Unknown game');
    return gameId;
  };

  ipcMain.handle('state:get', () => getState());

  // Sign in and create-account share the same checks.
  const authHandler = (action) => async (_e, { email, password, apiUrl }) => {
    if (typeof email !== 'string' || typeof password !== 'string') throw new Error('Enter your email and password');
    if (apiUrl) {
      let url;
      try { url = new URL(apiUrl); } catch { throw new Error('That server address is not valid'); }
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Server address must start with http:// or https://');
      settings.set({ apiUrl: url.origin });
    }
    try {
      await engine[action](email.trim().toLowerCase(), password);
    } catch (err) {
      // The server explains bad input in a details list; show the first reason.
      const reason = err.details && err.details[0] && err.details[0].message;
      throw new Error(reason || err.message);
    }
    return getState();
  };
  ipcMain.handle('auth:signIn', authHandler('signIn'));
  ipcMain.handle('auth:signUp', authHandler('signUp'));

  ipcMain.handle('auth:signOut', () => { engine.signOut(); return getState(); });

  ipcMain.handle('game:chooseFolder', async (_e, gameId) => {
    requireGame(gameId);
    const result = await dialog.showOpenDialog(getWindow(), {
      title: 'Choose the save folder',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || !result.filePaths[0]) return getState();
    settings.setGameSettings(gameId, { saveFolder: result.filePaths[0] });
    engine.syncNow(gameId);
    return getState();
  });

  ipcMain.handle('game:chooseExe', async (_e, gameId) => {
    requireGame(gameId);
    const result = await dialog.showOpenDialog(getWindow(), {
      title: "Choose the game's program",
      properties: ['openFile'],
      filters: process.platform === 'win32' ? [{ name: 'Programs', extensions: ['exe'] }] : [],
    });
    if (result.canceled || !result.filePaths[0]) return getState();
    // Only the file name matters: that's what shows up in the process list.
    settings.setGameSettings(gameId, { exeName: path.basename(result.filePaths[0]) });
    engine.rewatch();
    return getState();
  });

  ipcMain.handle('game:openFolder', (_e, gameId) => {
    const { saveFolder } = settings.gameSettings(requireGame(gameId));
    if (saveFolder) shell.openPath(saveFolder);
  });

  ipcMain.handle('game:syncNow', async (_e, gameId) => { await engine.syncNow(requireGame(gameId)); return getState(); });
  ipcMain.handle('games:syncAll', async () => { await engine.refresh(); return getState(); });

  ipcMain.handle('game:versions', async (_e, gameId) => {
    const { versions } = await api.listVersions(requireGame(gameId));
    return versions.map((v) => ({ ...v, deviceName: engine.deviceName(v.deviceId) }));
  });

  ipcMain.handle('game:restore', async (_e, { gameId, versionId }) => {
    await engine.restoreVersion(requireGame(gameId), String(versionId));
    return getState();
  });

  ipcMain.handle('conflict:resolve', async (_e, { gameId, keep }) => {
    if (!['local', 'cloud'].includes(keep)) throw new Error('Choose which save to keep');
    await engine.resolveConflict(requireGame(gameId), keep);
    return getState();
  });

  // ----- detection -----
  ipcMain.handle('detect:scan', async () => { await detection.scan(); return getState(); });

  ipcMain.handle('detect:add', async (_e, keys) => {
    if (!Array.isArray(keys) || keys.some((k) => typeof k !== 'string')) throw new Error('Nothing to add');
    await detection.addGames(keys);
    return getState();
  });

  ipcMain.handle('detect:hide', (_e, { key, hidden }) => {
    if (typeof key !== 'string') throw new Error('Unknown game');
    detection.setHidden(key, Boolean(hidden));
    return getState();
  });

  ipcMain.handle('learn:start', async (_e, gameName) => {
    const result = await dialog.showOpenDialog(getWindow(), {
      title: 'Choose the game you want SameSave to learn',
      properties: ['openFile'],
      filters: process.platform === 'win32' ? [{ name: 'Programs', extensions: ['exe'] }] : [],
    });
    if (result.canceled || !result.filePaths[0]) return getState();
    detection.startLearning(result.filePaths[0], typeof gameName === 'string' ? gameName.slice(0, 120) : undefined);
    return getState();
  });

  ipcMain.handle('learn:confirm', async (_e, { folder, name }) => {
    await detection.confirmLearned(String(folder), typeof name === 'string' ? name.trim().slice(0, 120) : undefined);
    return getState();
  });

  ipcMain.handle('learn:cancel', () => { detection.cancelLearning(); return getState(); });

  // ----- settings -----
  ipcMain.handle('settings:get', () => ({
    launchAtLogin: startup.isEnabled(),
    startupNeedsApproval: startup.needsApproval(),
    apiUrl: settings.get('apiUrl'),
    deviceId: settings.get('deviceId'),
  }));
  ipcMain.handle('settings:launchAtLogin', (_e, on) => ({
    launchAtLogin: startup.setEnabled(Boolean(on)),
    startupNeedsApproval: startup.needsApproval(),
  }));
  ipcMain.handle('update:check', () => { updater.check(); return getState(); });

  ipcMain.handle('update:install', () => { updater.install(); return getState(); });

  // ----- stop syncing / archive / checkpoints -----
  ipcMain.handle('game:stopSyncing', async (_e, { gameId, deleteCloud }) => {
    await engine.stopSyncing(gameId, { deleteCloud: Boolean(deleteCloud) });
    return getState();
  });
  ipcMain.handle('game:resume', async (_e, gameId) => {
    if (!engine.archived.some((g) => g.id === gameId)) throw new Error('Unknown game');
    await engine.resumeSyncing(gameId);
    return getState();
  });
  ipcMain.handle('checkpoint:restore', async (_e, { gameId, checkpointId }) => {
    await engine.restoreCheckpoint(gameId, checkpointId);
    return getState();
  });

  // ----- devices -----
  // Signs a PC out of the account (another one, or this one).
  ipcMain.handle('device:remove', async (_e, deviceId) => {
    if (typeof deviceId !== 'string' || !engine.devices.some((d) => d.id === deviceId)) throw new Error('Unknown device');
    await engine.removeDevice(deviceId);
    return getState();
  });

  // ----- uninstall -----
  ipcMain.handle('app:uninstall', (_e, options) => uninstaller.run({ removeData: Boolean(options && options.removeData) }));
}

module.exports = { registerIpc };
