// A small "are you sure?" dialog. Runs onConfirm and shows its error, if any,
// instead of closing. Pass children for extra content (like a checkbox).
import { useEffect, useRef, useState } from 'react';

const clean = (err) => err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

export default function ConfirmDialog({ title, confirmLabel, busyLabel = 'Working…', onConfirm, onClose, children }) {
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);

  async function confirm() {
    setBusy(true);
    setError('');
    try {
      await onConfirm();
      onClose();
    } catch (err) {
      setError(clean(err));
      setBusy(false);
    }
  }

  return (
    <dialog ref={ref} className="dialog dialog-small" aria-labelledby="confirm-title"
      onCancel={(e) => { e.preventDefault(); if (!busy) onClose(); }}>
      <h2 id="confirm-title">{title}</h2>
      {children}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions end">
        <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className="btn btn-primary" onClick={confirm} disabled={busy}>{busy ? busyLabel : confirmLabel}</button>
      </div>
    </dialog>
  );
}
