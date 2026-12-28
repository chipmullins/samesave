// Left sidebar: logo, pages, your devices, account.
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
            <span className="grow">{p.label}</span>
            {p.id === 'detected' && detectedCount > 0 && <span className="nav-count">{detectedCount}</span>}
          </button>
        ))}
      </nav>

      <div className="sidebar-devices">
        <span className="muted small">Your devices</span>
        {state.devices.length === 0 && <span className="muted">None yet</span>}
        {state.devices.map((d) => {
          const playing = state.games.find((g) => g.playingOnName === d.name);
          return (
            <div key={d.id} className="sidebar-device">
              <span className="truncate" title={d.name}>{d.name}</span>
              <span className={`small tone-${playing ? 'blue' : d.isThis || d.online ? 'green' : 'gray'}`}>{playing ? 'Playing' : d.isThis ? 'This PC' : d.online ? 'Online' : 'Offline'}</span>
            </div>
          );
        })}
      </div>

      <div className="account">
        <span className="grow">
          {state.offline
            ? <span className="small tone-red">Can't reach server</span>
            : <span className="small muted">Signed in as</span>}
          <span className="truncate" title={state.email}>{state.email}</span>
        </span>
        <button type="button" className="icon-btn" aria-label="Sign out" title="Sign out" onClick={() => window.samesave.signOut()}>
          <Icon name="logout" />
        </button>
      </div>
    </aside>
  );
}
