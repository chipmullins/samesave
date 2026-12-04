// The panel on the right of the library: details and version history for
// the selected game. History reloads whenever the selected game changes.
import { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { formatBytes, formatDateTime } from '../utils/format.js';
import StatusChip, { gameStatus } from './StatusChip.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import Icon from './Icon.jsx';

export default function GameDetail({ game, devices, onRemoved }) {
  const [versions, setVersions] = useState(null); // null = loading
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    let cancelled = false; // ignore a slow response if the user picked another game
    setVersions(null);
    setError('');
    api.listVersions(game.id)
      .then((res) => { if (!cancelled) setVersions(res.versions); })
      .catch((err) => { if (!cancelled) setError(err.message); });
    return () => { cancelled = true; };
  }, [game.id, game.head && game.head.id]);

  const deviceName = (id) => {
    const d = devices.find((x) => x.id === id);
    return d ? d.name : 'Removed device';
  };

  async function download(version) {
    try {
      const { downloadUrl } = await api.downloadVersion(game.id, version.id);
      window.location.assign(downloadUrl); // the browser downloads the zip
    } catch (err) {
      setError(err.message);
    }
  }

  async function remove() {
    try {
      await api.removeGame(game.id);
      setConfirming(false);
      onRemoved(game.id);
    } catch (err) {
      setConfirming(false);
      setError(err.message);
    }
  }

  return (
    <section className="panel detail" aria-label="Game details">
      <div className="detail-head">
        <span className="muted small">Selected game</span>
        <h2>{game.name}</h2>
        <StatusChip status={gameStatus(game, devices)} />
      </div>

      <dl className="facts">
        <dt>Size</dt><dd>{game.head ? formatBytes(game.head.sizeBytes) : '—'}</dd>
        <dt>Versions</dt><dd>{versions ? versions.length : '…'}</dd>
        <dt>Sync</dt><dd>On launch and exit</dd>
      </dl>

      <div className="history">
        <h3>Version history</h3>
        {error && <p className="form-error" role="alert">{error}</p>}
        {!versions && !error && <p className="muted small">Loading…</p>}
        {versions && versions.length === 0 && (
          <p className="muted small">No versions yet. The desktop app uploads one the first time you close the game.</p>
        )}
        {versions && versions.length > 0 && (
          <ol className="version-list">
            {versions.map((v) => (
              <li key={v.id} className={`version ${v.current ? 'is-current' : ''}`}>
                <span className="version-mark" aria-hidden="true" />
                <span className="grow">
                  <span className="version-title">
                    Version {v.number}
                    {v.resolvedConflict && <span className="tag">Kept in conflict</span>}
                  </span>
                  <span className="muted small version-meta">
                    <span>{deviceName(v.deviceId)}</span>
                    <span>{formatDateTime(v.createdAt)}</span>
                    <span>{formatBytes(v.sizeBytes)}</span>
                  </span>
                </span>
                {v.current && <span className="current-label">Current</span>}
                <button type="button" className="icon-btn" onClick={() => download(v)}
                  aria-label={`Download version ${v.number}`} title="Download zip">
                  <Icon name="download" size={16} />
                </button>
              </li>
            ))}
          </ol>
        )}
        <p className="muted small">Restoring an older version happens in the desktop app, so it can swap the save folder safely.</p>
      </div>

      <button type="button" className="btn btn-ghost btn-danger" onClick={() => setConfirming(true)}>
        <Icon name="trash" size={16} />Delete cloud copies
      </button>

      {confirming && (
        <ConfirmDialog
          title={`Delete ${game.name}'s cloud copies?`}
          body="This deletes every version stored on your server and stops syncing it on every PC. The save files on your computers are not touched. This can't be undone. (To stop syncing but keep the history, use Stop syncing in the desktop app.)"
          confirmLabel="Delete cloud copies"
          onConfirm={remove}
          onCancel={() => setConfirming(false)}
        />
      )}
    </section>
  );
}
