// Account, server, startup and updates.
import { useEffect, useState } from 'react';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import Choice from '../components/Choice.jsx';

const UPDATE_TEXT = {
  dev: 'Updates are switched off while developing. They work in the installed app.',
  idle: 'Checks automatically at startup and every 4 hours.',
  checking: 'Checking for updates…',
  up_to_date: "You're on the latest version.",
  error: "Couldn't check for updates right now. It will try again later.",
};

export default function SettingsPage({ state }) {
  const [settings, setSettings] = useState(null);
  const [uninstalling, setUninstalling] = useState(false);
  const [removeData, setRemoveData] = useState(false);

  useEffect(() => { window.samesave.getSettings().then(setSettings); }, []);

  async function toggleStartup(e) {
    const result = await window.samesave.setLaunchAtLogin(e.target.checked);
    setSettings((s) => ({ ...s, ...result }));
  }

  const update = state.update || { state: 'idle' };
  let updateText = UPDATE_TEXT[update.state] || '';
  if (update.state === 'downloading') updateText = `Downloading version ${update.version} (${update.percent || 0}%)…`;
  if (update.state === 'ready') updateText = `Version ${update.version} is ready to install.`;

  return (
    <div className="page narrow settings">
      <header className="page-head"><div><h1>Settings</h1></div></header>

      <section className="panel settings-group">
        <h2>Account</h2>
        <div className="setting-row">
          <span className="grow"><span>Signed in as</span><span className="muted">{state.email}</span></span>
          <button type="button" className="btn btn-secondary" onClick={() => window.samesave.signOut()}>Sign out</button>
        </div>
        <div className="setting-row">
          <span className="grow">
            <span>Server</span>
            <span className="muted">{state.apiUrl}</span>
          </span>
          {state.offline
            ? <span className="status tone-red">Can't reach it</span>
            : <span className="status tone-green">Connected</span>}
        </div>
      </section>

      <section className="panel settings-group">
        <h2>Startup</h2>
        <label className="setting-row">
          <span className="grow">
            <span>Start SameSave with my computer</span>
            <span className="muted">Starts quietly in the tray, so saves are always current before you play.</span>
          </span>
          <input type="checkbox" className="toggle" checked={Boolean(settings && settings.launchAtLogin)} onChange={toggleStartup} disabled={!settings} />
        </label>
        {settings && settings.startupNeedsApproval && (
          <p className="notice">macOS needs your OK first: open System Settings &gt; General &gt; Login Items and switch on SameSave.</p>
        )}
      </section>

      <section className="panel settings-group">
        <h2>Updates</h2>
        <div className="setting-row">
          <span className="grow"><span>SameSave {state.appVersion}</span><span className="muted">{updateText}</span></span>
          {update.state === 'ready'
            ? <button type="button" className="btn btn-primary" onClick={() => window.samesave.installUpdate()}>Restart to update</button>
            : <button type="button" className="btn btn-secondary" disabled={update.state === 'dev' || update.state === 'checking'} onClick={() => window.samesave.checkForUpdates()}>Check now</button>}
        </div>
      </section>

      <section className="panel settings-group">
        <h2>Uninstall</h2>
        <div className="setting-row">
          <span className="grow">
            <span>Remove SameSave from this PC</span>
            <span className="muted">Your game saves stay where they are, and everything in the cloud stays in your account.</span>
          </span>
          <button type="button" className="btn btn-secondary" onClick={() => setUninstalling(true)}>Uninstall…</button>
        </div>
      </section>

      {uninstalling && (
        <ConfirmDialog
          title="Uninstall SameSave?"
          confirmLabel="Uninstall"
          busyLabel="Uninstalling…"
          onConfirm={() => window.samesave.uninstall(removeData)}
          onClose={() => { setUninstalling(false); setRemoveData(false); }}
        >
          <p className="muted">
            Your game saves on this PC and every version in the cloud are kept. The app is removed, it stops starting
            with your computer, and this PC is removed from your account.
          </p>
          <div className="choices">
            <Choice group="uninstall" title="Keep settings and local backups" checked={!removeData} onPick={() => setRemoveData(false)}
              note="Best if you might reinstall. Local backups are extra safety copies of your saves." />
            <Choice group="uninstall" title="Delete them too" checked={removeData} onPick={() => setRemoveData(true)}
              note="Removes SameSave's settings and those extra copies from this PC." />
          </div>
        </ConfirmDialog>
      )}

      <p className="muted small">Save locations come from the Ludusavi Manifest, built from PCGamingWiki (CC BY-NC-SA 3.0). Cover art is read from your own Steam library on this PC.</p>
    </div>
  );
}
