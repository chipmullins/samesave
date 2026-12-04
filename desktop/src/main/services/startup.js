// "Start SameSave with my computer": on by default, then the user's choice.
//
// Background sync only helps if SameSave is running before you play, so the
// first time the installed app runs it turns this on (starting quietly in the
// tray). After that it never changes it again: if you switch it off, it stays off.
//
// Windows and Mac: Electron's built-in login-item setting. On Windows we name
// the registry entry "SameSave" so the uninstaller knows exactly what to remove
// (build/installer.nsh).
// Linux / Steam Deck: Electron doesn't support that, so we add a standard
// autostart entry (~/.config/autostart/samesave.desktop) that runs the AppImage.
const fs = require('fs');
const os = require('os');
const path = require('path');

const WIN_NAME = 'SameSave'; // the registry entry's name; build/installer.nsh removes it on uninstall

class Startup {
  constructor({ app, settings, platform = process.platform, home = os.homedir(), env = process.env }) {
    this.app = app;
    this.settings = settings;
    this.platform = platform;
    this.home = home;
    this.env = env;
  }

  get linuxFile() {
    const config = this.env.XDG_CONFIG_HOME || path.join(this.home, '.config');
    return path.join(config, 'autostart', 'samesave.desktop');
  }

  isEnabled() {
    if (this.platform === 'linux') return fs.existsSync(this.linuxFile);
    if (this.platform === 'win32') {
      // Electron's "openAtLogin" only looks at the entry under its default
      // name, not ours, so read the full list of startup entries instead.
      // "enabled" is false if it was switched off in Task Manager > Startup apps.
      const { launchItems = [] } = this.app.getLoginItemSettings({ args: ['--hidden'] });
      return launchItems.some((item) => item.name === WIN_NAME && item.enabled !== false);
    }
    return this.app.getLoginItemSettings().openAtLogin;
  }

  // macOS can hold a new login item until you allow it in System Settings >
  // General > Login Items. The Settings page shows a hint when that's the case.
  needsApproval() {
    if (this.platform !== 'darwin') return false;
    return this.app.getLoginItemSettings().status === 'requires-approval';
  }

  setEnabled(on) {
    if (this.platform === 'linux') {
      // Only an installed AppImage has a stable path to launch.
      const exe = this.env.APPIMAGE;
      if (on && exe) {
        fs.mkdirSync(path.dirname(this.linuxFile), { recursive: true });
        fs.writeFileSync(this.linuxFile, [
          '[Desktop Entry]',
          'Type=Application',
          'Name=SameSave',
          'Comment=Keeps your game saves in sync',
          `Exec="${exe}" --hidden`,
          'X-GNOME-Autostart-enabled=true',
          '',
        ].join('\n'));
      } else if (!on) {
        fs.rmSync(this.linuxFile, { force: true });
      }
    } else {
      const opts = { openAtLogin: Boolean(on), openAsHidden: true, args: ['--hidden'] };
      if (this.platform === 'win32') {
        opts.name = WIN_NAME;
        opts.enabled = Boolean(on); // also re-enables it if Task Manager had it switched off
      }
      this.app.setLoginItemSettings(opts);
    }
    return this.isEnabled();
  }

  // Called at every launch; acts only the very first time.
  applyDefault() {
    if (!this.app.isPackaged) return; // while developing it would register the dev build
    this.migrateWindowsName();
    if (this.settings.get('startupDefaultApplied')) return;
    this.setEnabled(true);
    this.settings.set({ startupDefaultApplied: true });
  }
}

// Earlier versions let Electron pick the registry entry's name. Move that
// entry to the "SameSave" name once, keeping it on.
Startup.prototype.migrateWindowsName = function migrateWindowsName() {
  if (this.platform !== 'win32' || this.settings.get('startupNameMigrated')) return;
  const old = this.app.getLoginItemSettings({ args: ['--hidden'] });
  if (old.openAtLogin && !this.isEnabled()) {
    this.app.setLoginItemSettings({ openAtLogin: false, args: ['--hidden'] });
    this.setEnabled(true);
  }
  this.settings.set({ startupNameMigrated: true });
};

module.exports = Startup;
