// First screen on a new computer: sign in, or create an account.
// Either way, this PC is then added to the account as a device.
import { useState } from 'react';
import Wordmark from '../components/Wordmark.jsx';

const clean = (err) => err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

const REASONS = {
  remote: 'This PC was signed out from another device. Sign in again to keep syncing.',
  expired: 'Your sign-in expired. Sign in again to keep syncing.',
};

export default function SignInPage({ defaultApiUrl, signedOutReason, onSignedIn }) {
  const [mode, setMode] = useState('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [apiUrl, setApiUrl] = useState(defaultApiUrl || '');
  const [showServer, setShowServer] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const creating = mode === 'signup';

  function switchMode() {
    setMode(creating ? 'signin' : 'signup');
    setError('');
    setConfirm('');
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    // Catch the easy mistakes here; the server checks again anyway.
    if (creating && password.length < 8) return setError('Use at least 8 characters for your password');
    if (creating && password !== confirm) return setError("Those passwords don't match");
    setBusy(true);
    try {
      const action = creating ? window.samesave.signUp : window.samesave.signIn;
      onSignedIn(await action(email, password, apiUrl));
    } catch (err) {
      setError(clean(err));
    } finally {
      setBusy(false);
    }
  }

  const canSubmit = email && password && (!creating || confirm);

  return (
    <div className="signin-shell">
      <div className="drag-strip" aria-hidden="true" />
      <main className="signin">
        <form className="signin-card" onSubmit={submit} noValidate>
          <div className="brand"><Wordmark size={40} textSize={22} /></div>
          <h1>{creating ? 'Create your account' : 'Sign in'}</h1>
          <p className="muted">
            {creating
              ? 'One account for all your PCs. This computer is added automatically.'
              : 'Your game saves, the same on every PC. This computer will be added to your account.'}
          </p>

          {REASONS[signedOutReason] && <p className="notice" role="status">{REASONS[signedOutReason]}</p>}

          <label className="field">
            <span>Email</span>
            <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="field">
            <span>Password</span>
            <input type="password" autoComplete={creating ? 'new-password' : 'current-password'}
              value={password} onChange={(e) => setPassword(e.target.value)} />
            {creating && <small className="muted">At least 8 characters</small>}
          </label>
          {creating && (
            <label className="field">
              <span>Confirm password</span>
              <input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </label>
          )}

          {showServer ? (
            <label className="field">
              <span>Server address</span>
              <input type="url" value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} />
            </label>
          ) : (
            <button type="button" className="link-btn left" onClick={() => setShowServer(true)}>Change server address</button>
          )}

          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="btn btn-primary" type="submit" disabled={busy || !canSubmit}>
            {busy ? (creating ? 'Creating account…' : 'Signing in…') : (creating ? 'Create account' : 'Sign in')}
          </button>

          <p className="switch muted">
            {creating ? 'Already have an account?' : 'New to SameSave?'}{' '}
            <button type="button" className="link-btn" onClick={switchMode}>
              {creating ? 'Sign in' : 'Create an account'}
            </button>
          </p>
        </form>
      </main>
    </div>
  );
}
