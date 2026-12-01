// Left sidebar, as in the mockup: logo, pages, your devices, account.
import Wordmark from './Wordmark.jsx';
import Icon from './Icon.jsx';

const PAGES = [
  { id: 'library', label: 'Library', icon: 'library' },
  { id: 'detected', label: 'Detected games', icon: 'detect' },
  { id: 'devices', label: 'Devices', icon: 'monitor' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];

export default function Sidebar({ page, onNavigate, state, detectedCount }) {
  return (
    <aside className="sidebar">
      <div className="sidebar-brand"><Wordmark /></div>

      <nav aria-label="Main" className="nav">
        {PAGES.map((p) => (
          <button key={p.id} type="button" className={`nav-link ${page === p.id ? 'is-on' : ''}`}
            aria-current={page === p.id ? 'page' : undefined} onClick={() => onNavigate(p.id)}>
            <Icon name={p.icon} />
            <span className="grow-inline">{p.label}</span>
            {p.id === 'detected' && detectedCount > 0 && <span className="badge">{detectedCount}</span>}
          </button>
        ))}
      </nav>

      <div className="sidebar-section">
        <span className="sidebar-label">Your devices</span>
        {state.devices.length === 0 && <span className="sidebar-empty">None yet</span>}
        {state.devices.map((d) => {
          const playing = state.games.find((g) => g.playingOnName === d.name);
          return (
            <div key={d.id} className="sidebar-device">
              <span className={`dot ${playing ? 'dot-playing' : d.online ? 'dot-online' : 'dot-offline'}`} />
              <span className="device-name-small">{d.name}</span>
              <span className={`small ${playing ? 'amber' : 'muted'}`}>{d.isThis ? 'This PC' : playing ? 'Playing' : d.online ? 'Online' : 'Offline'}</span>
            </div>
          );
        })}
      </div>

      <div className="sidebar-footer">
        {state.offline
          ? <span className="chip chip-red"><span className="chip-dot" />Offline</span>
          : <span className="muted small truncate" title={state.email}>{state.email}</span>}
        <button type="button" className="icon-btn" aria-label="Sign out" title="Sign out" onClick={() => window.samesave.signOut()}>
          <Icon name="logout" size={16} />
        </button>
      </div>
    </aside>
  );
}
