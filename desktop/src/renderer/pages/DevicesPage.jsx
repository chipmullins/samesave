// Every computer signed in to your account. "Sign out" on another PC revokes
// its access right away: the next time it checks in (within a minute if it's
// on), it's signed out. Its games and saves stay on that PC.
import { useState } from 'react';
import DeviceArt from '../components/DeviceArt.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import { timeAgo } from '../utils/format.js';

const PLATFORM = { windows: 'Windows', macos: 'macOS', linux: 'Linux / Steam Deck' };

export default function DevicesPage({ state }) {
  const [signingOut, setSigningOut] = useState(null); // the device being signed out

  return (
    <div className="page narrow">
      <header className="page-head">
        <div className="grow">
          <h1>Devices</h1>
          <span className="muted">Computers signed in to SameSave. Sign in on another PC to add it. Lost a PC or sold one? Sign it out here.</span>
        </div>
      </header>
      <ul className="device-list">
        {state.devices.map((d) => {
          const playing = state.games.find((g) => g.playingOnName === d.name);
          return (
            <li key={d.id} className="panel device-row">
              <DeviceArt platform={d.platform} status={playing ? 'playing' : d.online ? 'online' : 'offline'} />
              <span className="grow">
                <span className="display">{d.name}</span>
                <span className="muted">{PLATFORM[d.platform] || d.platform}, {d.isThis ? 'this PC' : `last seen ${timeAgo(d.lastSeenAt)}`}</span>
              </span>
              {playing
                ? <span className="status tone-blue">Playing {playing.name}</span>
                : <span className={`status tone-${d.online ? 'green' : 'gray'}`}>{d.online ? 'Online' : 'Offline'}</span>}
              {!d.isThis && (
                <button type="button" className="btn btn-secondary" aria-label={`Sign out ${d.name}`} onClick={() => setSigningOut(d)}>Sign out</button>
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
