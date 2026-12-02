// Every computer signed in to your account. "Sign out" on another PC revokes
// its access right away: the next time it checks in (within a minute if it's
// on), it's signed out. Its games and saves stay on that PC.
import { useState } from 'react';
import Icon from '../components/Icon.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import { timeAgo } from '../utils/format.js';

const PLATFORM = { windows: 'Windows', macos: 'macOS', linux: 'Linux / Steam Deck' };

export default function DevicesPage({ state }) {
  const [signingOut, setSigningOut] = useState(null); // the device being signed out

  return (
    <div className="page narrow">
      <header className="page-head">
        <div>
          <h1>Devices</h1>
          <span className="muted">Computers signed in to SameSave. Sign in on another PC to add it. Lost a PC or sold one? Sign it out here.</span>
        </div>
      </header>
      <ul className="device-list">
        {state.devices.map((d) => {
          const playing = state.games.find((g) => g.playingOnName === d.name);
          return (
            <li key={d.id} className="panel device-row">
              <span className="device-icon"><Icon name="monitor" size={22} /></span>
              <span className="grow">
                <span className="device-title">{d.name}{d.isThis && <span className="tag tag-red">This PC</span>}</span>
                <span className="muted small">{PLATFORM[d.platform] || d.platform} · last seen {d.isThis ? 'now' : timeAgo(d.lastSeenAt)}</span>
              </span>
              {playing
                ? <span className="chip chip-amber"><span className="chip-dot" />Playing {playing.name}</span>
                : <span className={`chip ${d.online ? 'chip-green' : 'chip-gray'}`}><span className="chip-dot" />{d.online ? 'Online' : 'Offline'}</span>}
              {!d.isThis && (
                <button type="button" className="btn btn-ghost btn-small" onClick={() => setSigningOut(d)}>Sign out</button>
              )}
            </li>
          );
        })}
      </ul>

      {signingOut && (
        <ConfirmDialog
          title={`Sign out ${signingOut.name}?`}
          confirmLabel="Sign out"
          busyLabel="Signing out…"
          onConfirm={() => window.samesave.removeDevice(signingOut.id)}
          onClose={() => setSigningOut(null)}
        >
          <p className="muted">
            {signingOut.name} stops syncing and goes back to the sign-in screen the next time it checks in.
            Its games and saves stay on that PC, and every version it uploaded stays in your history.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}
