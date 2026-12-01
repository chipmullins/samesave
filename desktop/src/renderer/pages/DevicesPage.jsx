// Every computer signed in to your account.
import Icon from '../components/Icon.jsx';
import { timeAgo } from '../utils/format.js';

const PLATFORM = { windows: 'Windows', macos: 'macOS', linux: 'Linux / Steam Deck' };

export default function DevicesPage({ state }) {
  return (
    <div className="page narrow">
      <header className="page-head">
        <div>
          <h1>Devices</h1>
          <span className="muted">Computers signed in to SameSave. Sign in on another PC to add it; rename or remove devices on the website.</span>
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
            </li>
          );
        })}
      </ul>
    </div>
  );
}
