// "Which save do you want to keep?" Two cards, pick one, confirm. Nothing happens until the user confirms, and the losing save is
// never deleted (it stays in history and in a local backup).
import { useEffect, useRef, useState } from 'react';
import { formatBytes, savedWhen } from '../utils/format.js';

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
    { id: 'local', title: 'This PC', sub: 'Your current save here', when: conflict.local.modifiedAt, size: conflict.local.sizeBytes, newer: localNewer },
    { id: 'cloud', title: conflict.cloud.deviceName, sub: `Version ${conflict.cloud.number} on your server`, when: conflict.cloud.createdAt, size: conflict.cloud.sizeBytes, newer: !localNewer },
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
      <h2 id="conflict-title">Which {conflict.gameName} save do you want to keep?</h2>
      <p className="muted">Both changed since the last sync. The one you don't pick stays in history, so you can switch back any time.</p>

      <div className="sides" role="radiogroup" aria-label="Save to keep">
        {sides.map((s) => (
          <button key={s.id} type="button" role="radio" aria-checked={pick === s.id}
            className={`side ${pick === s.id ? 'is-picked' : ''}`} onClick={() => setPick(s.id)}>
            <span className="display">{s.title}</span>
            <span>{s.sub}</span>
            <span className="display side-when">{s.when ? savedWhen(s.when) : 'Time unknown'}</span>
            <span>{formatBytes(s.size)}{s.newer && ', the newer one'}</span>
          </button>
        ))}
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-foot">
        <span className="status tone-green">Nothing gets deleted.</span>
        <button type="button" className="btn btn-quiet" onClick={onLater} disabled={busy}>Decide later</button>
        <button type="button" className="btn btn-primary" onClick={confirm} disabled={!chosen || busy}>
          {busy ? 'Working…' : chosen ? `Keep ${chosen.id === 'local' ? "this PC's" : `${chosen.title}'s`} save` : 'Pick a save'}
        </button>
      </div>
    </dialog>
  );
}
