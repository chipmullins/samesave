// The panel on the right of the library: where the selected game's save
// lives on this PC, which program to watch, and its version history.
import { useEffect, useState } from 'react';
import GameCover from './GameCover.jsx';
import StatusText from './StatusText.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';
import Choice from './Choice.jsx';
import { cleanError, formatBytes, savedWhen } from '../utils/format.js';

export default function GameDetail({ game, inConflict, onResolveConflict }) {
  const [versions, setVersions] = useState(null); // null = loading
  const [error, setError] = useState('');
  const [restoring, setRestoring] = useState(null);
  const [stopping, setStopping] = useState(false);
  const [deleteCloud, setDeleteCloud] = useState(false);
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

  async function restore(v, kind = 'version') {
    setRestoring(v.id);
    setError('');
    try {
      if (kind === 'checkpoint') await window.samesave.restoreCheckpoint(game.id, v.id);
      else await window.samesave.restore(game.id, v.id);
    } catch (err) {
      setError(cleanError(err));
    } finally {
      setRestoring(null);
    }
  }

  const busy = game.syncing || game.state === 'playing';
  return (
    <section className="panel detail" aria-label="Game details">
      <GameCover name={game.name} gameKey={game.manifestKey} variant="detail" />
      <div className="detail-body">
        <div className="detail-head">
          <h2>{game.name}</h2>
          <StatusText game={game} />
          {game.message && game.state !== 'synced' && <p className={`detail-message ${game.state === 'error' ? 'is-error' : ''}`}>{game.message}</p>}
          {game.exeWarning && (
            <p className="notice" role="status">
              Your save keeps changing, but SameSave doesn't see {game.name} running. If you're playing it, check the
              <strong> Program</strong> setting below so SameSave knows when the game opens and closes.
            </p>
          )}
        </div>

        <div className="detail-actions">
          {!setUp && (
            <button type="button" className="btn btn-primary" onClick={() => window.samesave.chooseFolder(game.id)}>Choose save folder</button>
          )}
          {setUp && (inConflict
            ? <button type="button" className="btn btn-decide" onClick={() => onResolveConflict(game.id)}>Pick a save</button>
            : (
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => window.samesave.syncNow(game.id)}>
                {game.syncing ? 'Syncing…' : 'Sync now'}
              </button>
            ))}
          {setUp && <button type="button" className="btn btn-secondary" onClick={() => window.samesave.openFolder(game.id)}>Open folder</button>}
        </div>

        {setUp && (
          <div className="history">
            <h3>Version history</h3>
            {error && <p className="form-error" role="alert">{error}</p>}
            {!versions && !error && <p className="muted">Loading…</p>}
            {versions && versions.length === 0 && <p className="muted">No versions yet. One is uploaded the first time you close the game.</p>}
            {versions && versions.length > 0 && (
              <ol className="version-list">
                {versions.map((v) => (
                  <li key={v.id} className="version">
                    <span className="grow">
                      <span className="version-when">{savedWhen(v.createdAt)}</span>
                      <span className="muted small">Version {v.number}, {v.deviceName}, {formatBytes(v.sizeBytes)}</span>
                      {v.resolvedConflict && <span className="small tone-yellow">Kept in conflict</span>}
                    </span>
                    {v.current
                      ? <span className="version-now">Current</span>
                      : (
                        <button type="button" className="btn btn-quiet" disabled={busy || restoring !== null} onClick={() => restore(v)}>
                          {restoring === v.id ? 'Restoring…' : 'Restore'}
                        </button>
                      )}
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}

        {setUp && game.checkpoints && game.checkpoints.length > 0 && (
          <details className="checkpoints">
            <summary>
              Checkpoints on this PC
              <span className="muted when-closed">Show {game.checkpoints.length}</span>
              <span className="muted when-open">Hide</span>
            </summary>
            <p className="muted small">Copies saved while you played. Not uploaded unless you restore one.</p>
            <ol className="version-list">
              {game.checkpoints.map((c) => (
                <li key={c.id} className="version">
                  <span className="grow">
                    <span className="version-when">{savedWhen(c.createdAt)}</span>
                    <span className="muted small">{formatBytes(c.sizeBytes)}</span>
                  </span>
                  <button type="button" className="btn btn-quiet" disabled={busy || restoring !== null} onClick={() => restore(c, 'checkpoint')}>
                    {restoring === c.id ? 'Restoring…' : 'Restore'}
                  </button>
                </li>
              ))}
            </ol>
          </details>
        )}

        <dl className="facts">
          <dt>Save folder</dt>
          <dd>
            {game.saveFolder
              ? <button type="button" className="path" title="Open folder" onClick={() => window.samesave.openFolder(game.id)}>{game.saveFolder}</button>
              : <span className="muted">Not chosen yet</span>}
            <button type="button" className="text-btn" onClick={() => window.samesave.chooseFolder(game.id)}>{game.saveFolder ? 'Change' : 'Choose folder'}</button>
          </dd>
          <dt>Program</dt>
          <dd>
            <span className={game.exeName ? '' : 'muted'}>{game.exeName || 'Not chosen'}</span>
            <button type="button" className="text-btn" onClick={() => window.samesave.chooseExe(game.id)}>{game.exeName ? 'Change' : 'Choose'}</button>
          </dd>
          <dt>Size</dt><dd>{game.head ? formatBytes(game.head.sizeBytes) : 'Nothing saved yet'}</dd>
          <dt>Sync</dt><dd>{game.exeName ? 'On launch and exit' : 'In the background (choose the program to sync on exit)'}</dd>
        </dl>

        <button type="button" className="btn btn-quiet stop-btn" disabled={game.state === 'playing'} onClick={() => setStopping(true)}>Stop syncing…</button>
      </div>

      {stopping && (
        <ConfirmDialog
          title={`Stop syncing ${game.name}?`}
          confirmLabel={deleteCloud ? 'Delete cloud copies' : 'Stop syncing'}
          busyLabel="Working…"
          onConfirm={() => window.samesave.stopSyncing(game.id, deleteCloud)}
          onClose={() => { setStopping(false); setDeleteCloud(false); }}
        >
          <p className="muted">Your save files on your PCs stay exactly where they are. This stops SameSave syncing them, on every PC.</p>
          <div className="choices">
            <Choice group="stop" title="Keep cloud copies" checked={!deleteCloud} onPick={() => setDeleteCloud(false)}
              note="Moves it to Archived with its full history. Add it back any time and it picks up where it left off." />
            <Choice group="stop" title="Delete cloud copies" checked={deleteCloud} onPick={() => setDeleteCloud(true)}
              note="Permanently deletes every version stored on your server. Can't be undone." />
          </div>
        </ConfirmDialog>
      )}
    </section>
  );
}
