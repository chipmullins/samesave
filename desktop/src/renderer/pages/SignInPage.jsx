// First screen on a new computer. Signing in also registers this PC as a device.
import { useState } from 'react';
import Logo from '../components/Logo.jsx';

export default function SignInPage({ defaultApiUrl, onSignedIn }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [apiUrl, setApiUrl] = useState(defaultApiUrl || '');
  const [showServer, setShowServer] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      onSignedIn(await window.samesave.signIn(email, password, apiUrl));
    } catch (err) {
      // Electron prefixes errors from the background process; show just the message.
      setError(err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="signin">
      <form className="signin-card" onSubmit={submit} noValidate>
        <div className="brand"><Logo size={40} /><span>SameSave</span></div>
        <h1>Sign in</h1>
        <p className="muted">Your game saves, the same on every PC. This computer will be added to your account.</p>
        <label className="field">
          <span>Email</span>
          <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="field">
          <span>Password</span>
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {showServer ? (
          <label className="field">
            <span>Server address</span>
            <input type="url" value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} />
          </label>
        ) : (
          <button type="button" className="link-btn left" onClick={() => setShowServer(true)}>Change server address</button>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn btn-primary" type="submit" disabled={busy || !email || !password}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </main>
  );
}
