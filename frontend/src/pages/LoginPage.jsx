// Sign in, or create an account. One form, two modes.
import { useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import Logo from '../components/Logo.jsx';
import '../styles/login.css';

export default function LoginPage() {
  const { signIn, signUp } = useAuth();
  const [mode, setMode] = useState('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const isSignUp = mode === 'signup';

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await (isSignUp ? signUp(email, password) : signIn(email, password));
      // App.jsx sees the signed-in user and sends us to the library.
    } catch (err) {
      const fieldMessage = err.details && err.details[0] && err.details[0].message;
      setError(fieldMessage || err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <div className="login-card">
        <div className="login-brand">
          <Logo size={44} />
          <span>SameSave</span>
        </div>
        <h1>{isSignUp ? 'Create your account' : 'Welcome back'}</h1>
        <p className="muted">Your game saves, the same on every PC.</p>

        <form onSubmit={handleSubmit} noValidate>
          <label className="field">
            <span>Email</span>
            <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </label>
          <label className="field">
            <span>Password</span>
            <input
              type="password"
              autoComplete={isSignUp ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            {isSignUp && <small className="muted">At least 8 characters</small>}
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
            {busy ? 'One moment…' : isSignUp ? 'Create account' : 'Sign in'}
          </button>
        </form>

        <p className="login-switch">
          {isSignUp ? 'Already have an account?' : 'New to SameSave?'}{' '}
          <button type="button" className="link-btn" onClick={() => { setMode(isSignUp ? 'signin' : 'signup'); setError(''); }}>
            {isSignUp ? 'Sign in' : 'Create an account'}
          </button>
        </p>
      </div>
    </main>
  );
}
