// Every computer signed in to this account. Rename or remove them here.
import { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { api } from '../api/client.js';
import { isOnline, timeAgo } from '../utils/format.js';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import Icon from '../components/Icon.jsx';

const PLATFORM = { windows: 'Windows', macos: 'macOS', linux: 'Linux / Steam Deck' };

function DeviceRow({ device, onChanged, onRemove }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(device.name);
  const [error, setError] = useState('');

  async function save(e) {
    e.preventDefault();
    try {
      await api.renameDevice(device.id, name);
      setEditing(false);
      setError('');
      onChanged();
    } catch (err) {
      setError(err.message);
    }
  }

  const online = isOnline(device);
  return (
    <li className="panel device-row">
      <span className="device-icon"><Icon name="devices" size={22} /></span>
      <div className="grow">
        {editing ? (
          <form className="rename" onSubmit={save}>
            <label className="sr-only" htmlFor={`name-${device.id}`}>Device name</label>
            <input id={`name-${device.id}`} autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
            <button className="btn btn-primary btn-small" type="submit" disabled={!name.trim()}>Save</button>
            <button className="btn btn-ghost btn-small" type="button" onClick={() => { setEditing(false); setName(device.name); }}>Cancel</button>
          </form>
        ) : (
          <span className="device-name">{device.name}</span>
        )}
        <span className="muted small">{PLATFORM[device.platform]} · last seen {timeAgo(device.lastSeenAt)}</span>
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
      <span className={`chip ${online ? 'chip-synced' : 'chip-empty'}`}><span className="chip-dot" />{online ? 'Online' : 'Offline'}</span>
      {!editing && (
        <div className="row-actions">
          <button type="button" className="icon-btn" onClick={() => setEditing(true)} aria-label={`Rename ${device.name}`} title="Rename">
            <Icon name="edit" size={16} />
          </button>
          <button type="button" className="icon-btn" onClick={() => onRemove(device)} aria-label={`Remove ${device.name}`} title="Remove">
            <Icon name="trash" size={16} />
          </button>
        </div>
      )}
    </li>
  );
}

export default function DevicesPage() {
  const { devices, reloadDevices } = useOutletContext();
  const [removing, setRemoving] = useState(null);
  const [error, setError] = useState('');

  async function remove() {
    try {
      await api.removeDevice(removing.id);
      setRemoving(null);
      reloadDevices();
    } catch (err) {
      setRemoving(null);
      setError(err.message);
    }
  }

  return (
    <div className="page narrow">
      <header className="page-head">
        <div>
          <h1>Devices</h1>
          <span className="muted">Computers signed in to SameSave. Sign in on the desktop app to add one.</span>
        </div>
      </header>
      {error && <p className="form-error" role="alert">{error}</p>}
      {devices.length === 0 ? (
        <div className="panel empty">
          <h2>No devices yet</h2>
          <p className="muted">Install the desktop app on each PC you play on. It registers itself when you sign in.</p>
        </div>
      ) : (
        <ul className="device-list">
          {devices.map((d) => (
            <DeviceRow key={d.id} device={d} onChanged={reloadDevices} onRemove={setRemoving} />
          ))}
        </ul>
      )}
      {removing && (
        <ConfirmDialog
          title={`Sign out ${removing.name}?`}
          body="It's signed out the next time it checks in (within a minute if it's on) and stops syncing until someone signs in on it again. Its saves stay on that computer, and versions it uploaded stay in history."
          confirmLabel="Sign out device"
          onConfirm={remove}
          onCancel={() => setRemoving(null)}
        />
      )}
    </div>
  );
}
