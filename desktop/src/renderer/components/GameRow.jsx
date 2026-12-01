// One game: status, where its save folder is, which program to watch,
// and (expandable) its version history with Restore buttons.
import { useState } from 'react';
import StatusChip from './StatusChip.jsx';
import Icon from './Icon.jsx';
import { formatBytes, formatDateTime, initials, tileColor } from '../utils/format.js';

export default function GameRow({ game }) {
  const [open, setOpen] = useState(false);
  const [versions, setVersions] = useState(null);
  const [error, setError] = useState('');
  const [busyVersion, setBusyVersion] = useState(null);

  async function toggleHistory() {
    const next = !open;
    setOpen(next);
    if (next) {
      setVersions(null);
      try { setVersions(await window.samesave.versions(game.id)); } catch (err) { setError(err.message); }
    }
  }

  async function restore(v) {
    setBusyVersion(v.id);
    setError('');
    try {
      await window.samesave.restore(game.id, v.id);
      setVersions(await window.samesave.versions(game.id));
    } catch (err) {
      setError(err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    } finally {
      setBusyVersion(null);
    }
  }

  const setUp = Boolean(game.saveFolder);
  return (
    <li className="game">
      <div className="game-main">
        <span className="tile" style={{ background: tileColor(game.name) }}>{initials(game.name)}</span>
        <div className="game-info">
          <div className="game-title">
            <span className="game-name">{game.name}</span>
            <StatusChip state={game.state} />
          </div>
          {game.message && <span className="muted small">{game.message}</span>}
        </div>
        <div className="game-actions">
          <button type="button" className="btn btn-ghost btn-small" disabled={!setUp || game.syncing || game.state === 'playing'}
            onClick={() => window.samesave.syncNow(game.id)}>
            <Icon name="sync" />{game.syncing ? 'Syncing…' : 'Sync now'}
          </button>
          <button type="button" className="icon-btn" aria-expanded={open} aria-label={`Version history for ${game.name}`}
            onClick={toggleHistory} disabled={!setUp}>
            <Icon name="history" />
          </button>
        </div>
      </div>

      <dl className="setup">
        <dt><Icon name="folder" />Save folder</dt>
        <dd>
          {game.saveFolder
            ? <button type="button" className="path" onClick={() => window.samesave.openFolder(game.id)} title="Open folder">{game.saveFolder}</button>
            : <span className="muted">Not chosen yet</span>}
          <button type="button" className="link-btn" onClick={() => window.samesave.chooseFolder(game.id)}>
            {game.saveFolder ? 'Change' : 'Choose folder'}
          </button>
        </dd>
        <dt><Icon name="program" />Game program</dt>
        <dd>
          {game.exeName ? <code>{game.exeName}</code> : <span className="muted">Not chosen (needed to upload when you close the game)</span>}
          <button type="button" className="link-btn" onClick={() => window.samesave.chooseExe(game.id)}>
            {game.exeName ? 'Change' : 'Choose program'}
          </button>
        </dd>
      </dl>

      {open && (
        <div className="history">
          {error && <p className="form-error" role="alert">{error}</p>}
          {!versions && !error && <p className="muted small">Loading…</p>}
          {versions && versions.length === 0 && <p className="muted small">No versions yet.</p>}
          {versions && versions.length > 0 && (
            <ol>
              {versions.map((v) => (
                <li key={v.id} className={v.current ? 'is-current' : ''}>
                  <span className="mark" aria-hidden="true" />
                  <span className="grow">
                    <span className="v-title">Version {v.number}{v.resolvedConflict && <span className="tag">Kept in conflict</span>}</span>
                    <span className="muted small">{v.deviceName} · {formatDateTime(v.createdAt)} · {formatBytes(v.sizeBytes)}</span>
                  </span>
                  {v.current
                    ? <span className="current">Current</span>
                    : (
                      <button type="button" className="btn btn-ghost btn-small" disabled={busyVersion !== null || game.state === 'playing'}
                        onClick={() => restore(v)}>
                        {busyVersion === v.id ? 'Restoring…' : 'Restore'}
                      </button>
                    )}
                </li>
              ))}
            </ol>
          )}
          <p className="muted small">Restoring backs up your current save first, then makes the old version the newest on every PC.</p>
        </div>
      )}
    </li>
  );
}
