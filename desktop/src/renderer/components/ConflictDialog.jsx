// "Which save do you want to keep?" Matches the mockup: two cards, pick one,
// confirm. Nothing happens until the user confirms, and the losing save is
// never deleted (it stays in history and in a local backup).
import { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import { formatBytes, formatDateTime } from '../utils/format.js';

export default function ConflictDialog({ conflict, onLater }) {
  const ref = useRef(null);
  const [pick, setPick] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);

  const localNewer = conflict.local.modifiedAt && new Date(conflict.local.modifiedAt) > new Date(conflict.cloud.createdAt);
  const sides = [
    { id: 'local', title: 'This PC', sub: 'Your current save', when: conflict.local.modifiedAt, size: conflict.local.sizeBytes, newer: localNewer },
    { id: 'cloud', title: conflict.cloud.deviceName, sub: `Cloud version ${conflict.cloud.number}`, when: conflict.cloud.createdAt, size: conflict.cloud.sizeBytes, newer: !localNewer },
  ];
  const chosen = sides.find((s) => s.id === pick);

  async function confirm() {
    setBusy(true);
    setError('');
    try {
      await window.samesave.resolveConflict(conflict.gameId, pick);
    } catch (err) {
      setError(err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
      setBusy(false);
    }
  }

  return (
    <dialog ref={ref} className="dialog conflict" onCancel={(e) => { e.preventDefault(); onLater(); }}
      aria-labelledby="conflict-title">
      <span className="chip chip-red"><span className="chip-dot" />Conflict</span>
      <h2 id="conflict-title">Which {conflict.gameName} save do you want to keep?</h2>
      <p className="muted">Both changed since the last sync. The one you don't pick stays in history, so you can switch back any time.</p>

      <div className="sides" role="radiogroup" aria-label="Save to keep">
        {sides.map((s) => (
          <button key={s.id} type="button" role="radio" aria-checked={pick === s.id}
            className={`side ${pick === s.id ? 'is-picked' : ''}`} onClick={() => setPick(s.id)}>
            <span className="side-head">
              <span className="side-icon"><Icon name={s.id === 'local' ? 'monitor' : 'cloud'} size={20} /></span>
              <span className="grow">
                <span className="side-title">{s.title}</span>
                <span className="muted small">{s.sub}</span>
              </span>
              <span className="radio" aria-hidden="true" />
            </span>
            <span className="facts">
              <span><span className="muted small">Saved</span>{s.when ? formatDateTime(s.when) : 'Unknown'}</span>
              <span><span className="muted small">Size</span>{formatBytes(s.size)}</span>
            </span>
            {s.newer && <span className="newer"><Icon name="history" />Newer save</span>}
          </button>
        ))}
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-foot">
        <span className="muted small safe"><Icon name="shield" />Nothing gets deleted.</span>
        <div className="dialog-actions">
          <button type="button" className="btn btn-ghost" onClick={onLater} disabled={busy}>Decide later</button>
          <button type="button" className="btn btn-primary" onClick={confirm} disabled={!chosen || busy}>
            {busy ? 'Working…' : chosen ? `Keep ${chosen.id === 'local' ? "this PC's" : `${chosen.title}'s`} save` : 'Pick a save'}
          </button>
        </div>
      </div>
    </dialog>
  );
}
