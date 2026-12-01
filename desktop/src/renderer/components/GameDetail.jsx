// The panel on the right of the library: where the selected game's save
// lives on this PC, which program to watch, and its version history.
import { useEffect, useState } from 'react';
import StatusChip from './StatusChip.jsx';
import Icon from './Icon.jsx';
import { cleanError, formatBytes, formatDateTime } from '../utils/format.js';

export default function GameDetail({ game }) {
  const [versions, setVersions] = useState(null); // null = loading
  const [error, setError] = useState('');
  const [restoring, setRestoring] = useState(null);
  const setUp = Boolean(game.saveFolder);
  const headId = game.head && game.head.id;

  // Load history when the selected game changes, or a new version arrives.
  useEffect(() => {
    let cancelled = false; // ignore a slow answer if another game got selected
    setError('');
    if (!setUp) { setVersions([]); return undefined; }
    setVersions(null);
    window.samesave.versions(game.id)
      .then((v) => { if (!cancelled) setVersions(v); })
      .catch((err) => { if (!cancelled) setError(cleanError(err)); });
    return () => { cancelled = true; };
  }, [game.id, headId, setUp]);

  async function restore(v) {
    setRestoring(v.id);
    setError('');
    try {
      await window.samesave.restore(game.id, v.id);
    } catch (err) {
      setError(cleanError(err));
    } finally {
      setRestoring(null);
    }
  }

  const busy = game.syncing || game.state === 'playing';
  return (
    <section className="panel detail" aria-label="Game details">
      <div className="detail-head">
        <span className="muted small">Selected game</span>
        <h2>{game.name}</h2>
        <StatusChip game={game} />
        {game.message && game.state !== 'synced' && <p className={`detail-message ${game.state === 'error' ? 'is-error' : ''}`}>{game.message}</p>}
      </div>

      <dl className="facts">
        <dt>Save folder</dt>
        <dd>
          {game.saveFolder
            ? <button type="button" className="path" title="Open folder" onClick={() => window.samesave.openFolder(game.id)}>{game.saveFolder}</button>
            : <span className="muted">Not chosen yet</span>}
          <button type="button" className="link-btn" onClick={() => window.samesave.chooseFolder(game.id)}>{game.saveFolder ? 'Change' : 'Choose folder'}</button>
        </dd>
        <dt>Program</dt>
        <dd>
          {game.exeName ? <code>{game.exeName}</code> : <span className="muted">Not chosen</span>}
          <button type="button" className="link-btn" onClick={() => window.samesave.chooseExe(game.id)}>{game.exeName ? 'Change' : 'Choose'}</button>
        </dd>
        <dt>Size</dt><dd>{game.head ? formatBytes(game.head.sizeBytes) : '—'}</dd>
        <dt>Sync</dt><dd>{game.exeName ? 'On launch and exit' : 'In the background (choose the program to sync on exit)'}</dd>
      </dl>

      {setUp && (
        <div className="history">
          <h3>Version history</h3>
          {error && <p className="form-error" role="alert">{error}</p>}
          {!versions && !error && <p className="muted small">Loading…</p>}
          {versions && versions.length === 0 && <p className="muted small">No versions yet. One is uploaded the first time you close the game.</p>}
          {versions && versions.length > 0 && (
            <ol className="version-list">
              {versions.map((v) => (
                <li key={v.id} className={`version ${v.current ? 'is-current' : ''}`}>
                  <span className="version-mark" aria-hidden="true" />
                  <span className="grow">
                    <span className="version-title">Version {v.number}{v.resolvedConflict && <span className="tag">Kept in conflict</span>}</span>
                    <span className="muted small version-meta">
                      <span>{v.deviceName}</span><span>{formatDateTime(v.createdAt)}</span><span>{formatBytes(v.sizeBytes)}</span>
                    </span>
                  </span>
                  {v.current
                    ? <span className="current-label">Current</span>
                    : (
                      <button type="button" className="btn btn-ghost btn-small" disabled={busy || restoring !== null} onClick={() => restore(v)}>
                        {restoring === v.id ? 'Restoring…' : 'Restore'}
                      </button>
                    )}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      <div className="detail-actions">
        {setUp ? (
          <>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => window.samesave.syncNow(game.id)}>
              <Icon name="sync" size={16} />{game.syncing ? 'Syncing…' : 'Sync now'}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => window.samesave.openFolder(game.id)}>
              <Icon name="folder" size={16} />Open folder
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-primary" onClick={() => window.samesave.chooseFolder(game.id)}>
            <Icon name="folder" size={16} />Choose save folder
          </button>
        )}
      </div>
    </section>
  );
}
