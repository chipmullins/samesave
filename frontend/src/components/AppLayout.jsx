// The frame around every signed-in page: sidebar on the left, page on the right.
// It loads the device list once and shares it with pages through <Outlet context>.
import { useCallback, useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { isOnline } from '../utils/format.js';
import Logo from './Logo.jsx';
import Icon from './Icon.jsx';

export default function AppLayout() {
  const { user, signOut } = useAuth();
  const [devices, setDevices] = useState([]);

  const reloadDevices = useCallback(async () => {
    try {
      const { devices: list } = await api.listDevices();
      setDevices(list);
    } catch { /* the sidebar just stays empty; pages show their own errors */ }
  }, []);

  useEffect(() => { reloadDevices(); }, [reloadDevices]);

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <Logo size={30} />
          <span>SameSave</span>
        </div>

        <nav aria-label="Main" className="nav">
          <NavLink to="/" end className="nav-link"><Icon name="library" />Library</NavLink>
          <NavLink to="/devices" className="nav-link"><Icon name="devices" />Devices</NavLink>
        </nav>

        <div className="sidebar-section">
          <span className="sidebar-label">Your devices</span>
          {devices.length === 0 && <span className="sidebar-empty">None yet</span>}
          {devices.map((d) => (
            <div key={d.id} className="sidebar-device">
              <span className={`dot ${isOnline(d) ? 'dot-online' : 'dot-offline'}`} />
              <span className="grow">{d.name}</span>
              <span className="muted small">{isOnline(d) ? 'Online' : 'Offline'}</span>
            </div>
          ))}
        </div>

        <div className="sidebar-footer">
          <span className="muted small truncate" title={user.email}>{user.email}</span>
          <button type="button" className="icon-btn" onClick={signOut} aria-label="Sign out" title="Sign out">
            <Icon name="logout" />
          </button>
        </div>
      </aside>

      <main className="content">
        <Outlet context={{ devices, reloadDevices }} />
      </main>
    </div>
  );
}
