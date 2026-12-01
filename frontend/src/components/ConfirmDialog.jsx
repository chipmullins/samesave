// A yes/no box for actions that can't be undone. Uses the browser's
// built-in <dialog>, which traps focus and closes on Escape for free.
import { useEffect, useRef, useState } from 'react';

export default function ConfirmDialog({ title, body, confirmLabel, onConfirm, onCancel }) {
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  async function confirm() {
    setBusy(true);
    await onConfirm();
  }

  return (
    <dialog ref={ref} className="dialog" onCancel={(e) => { e.preventDefault(); onCancel(); }}>
      <h2>{title}</h2>
      <p className="muted">{body}</p>
      <div className="dialog-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="button" className="btn btn-danger-solid" onClick={confirm} disabled={busy}>
          {busy ? 'Removing…' : confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
