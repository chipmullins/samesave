// "Uninstall SameSave" from inside the app.
//
// What it does, in this order:
//   1. Refuses while a game is running or a save is syncing (same rule as updates).
//   2. Removes this PC from your account, so it disappears from Devices
//      everywhere and its sign-in stops working. If the server can't be
//      reached it carries on: you can remove the PC from another device later.
//   3. Turns off "start with my computer".
//   4. Hands off to the platform's own way of removing an app, then quits.
//
// What it NEVER touches: your game saves (they live in the games' own
// folders) and anything in the cloud. Settings and local backups (SameSave's
// safety copies of saves) are kept unless you tick the box, so a reinstall
// picks up where you left off.
//
// Per platform:
//   Windows: runs the uninstaller the installer put next to SameSave.exe,
//            silently (/S), because you already confirmed in the app.
//   Linux:   AppImages have no uninstaller: delete the AppImage file itself.
//   Mac:     moves SameSave.app to the Trash.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

// Works out what uninstalling would do, without doing it (easy to test).
function plan({ platform, execPath, appImage, userData, productName, removeData }) {
  const steps = [];
  if (platform === 'win32') {
    const exe = path.join(path.dirname(execPath), `Uninstall ${productName}.exe`);
    // electron-builder's uninstaller deletes %APPDATA%\SameSave when given this flag.
    const args = ['/S'];
    if (removeData) args.push('--delete-app-data');
    steps.push({ kind: 'run', file: exe, args });
  } else if (platform === 'darwin') {
    if (removeData) steps.push({ kind: 'delete', target: userData });
    // .../SameSave.app/Contents/MacOS/SameSave -> .../SameSave.app
    steps.push({ kind: 'trash', target: path.resolve(execPath, '..', '..', '..') });
  } else {
    if (removeData) steps.push({ kind: 'delete', target: userData });
    if (appImage) steps.push({ kind: 'delete', target: appImage });
  }
  return steps;
}

class Uninstaller {
  constructor({ app, shell, engine, startup, platform = process.platform, env = process.env }) {
    this.app = app;
    this.shell = shell;
    this.engine = engine;
    this.startup = startup;
    this.platform = platform;
    this.env = env;
  }

  async run({ removeData = false } = {}) {
    if (!this.app.isPackaged) throw new Error('Uninstall works in the installed app, not while developing.');
    if (this.engine.isBusy()) throw new Error("A game is running or a save is syncing. Try again when it's finished.");

    const steps = plan({
      platform: this.platform,
      execPath: process.execPath,
      appImage: this.env.APPIMAGE,
      userData: this.app.getPath('userData'),
      productName: this.app.getName(),
      removeData,
    });
    const run = steps.find((s) => s.kind === 'run');
    if (run && !fs.existsSync(run.file)) {
      throw new Error('Couldn\'t find the uninstaller. Remove SameSave from Settings > Apps instead.');
    }

    // Take this PC off the account (best effort).
    let removedFromAccount = false;
    const deviceId = this.engine.settings.get('deviceId');
    if (deviceId && this.engine.isSignedIn()) {
      removedFromAccount = await this.engine.removeDevice(deviceId).then(() => true, () => false);
    }
    try { this.startup.setEnabled(false); } catch { /* not fatal */ }

    for (const step of steps) {
      if (step.kind === 'delete') fs.rmSync(step.target, { recursive: true, force: true });
      if (step.kind === 'trash') await this.shell.trashItem(step.target);
      if (step.kind === 'run') {
        // Detached, so it keeps going after SameSave quits (it can't remove
        // files that are still running).
        spawn(step.file, step.args, { detached: true, stdio: 'ignore' }).unref();
      }
    }
    setTimeout(() => this.app.exit(0), 300);
    return { removedFromAccount };
  }
}

module.exports = { Uninstaller, plan };
