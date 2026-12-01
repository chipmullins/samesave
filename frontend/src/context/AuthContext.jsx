// Keeps track of who is signed in and shares it with every component.
// Any component can call useAuth() to get { user, signIn, signUp, signOut }.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, getToken, setToken, setUnauthorizedHandler } from '../api/client.js';

const AuthContext = createContext(null);
const USER_KEY = 'samesave.user';

function loadUser() {
  try {
    const saved = localStorage.getItem(USER_KEY);
    return saved && getToken() ? JSON.parse(saved) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(loadUser);

  const save = useCallback(({ token, user: u }) => {
    setToken(token);
    try { localStorage.setItem(USER_KEY, JSON.stringify(u)); } catch { /* ignore */ }
    setUser(u);
  }, []);

  const signOut = useCallback(() => {
    setToken(null);
    try { localStorage.removeItem(USER_KEY); } catch { /* ignore */ }
    setUser(null);
  }, []);

  // If the server ever says our token is no good, sign out.
  useEffect(() => setUnauthorizedHandler(signOut), [signOut]);

  const value = useMemo(() => ({
    user,
    signIn: async (email, password) => save(await api.login(email, password)),
    signUp: async (email, password) => save(await api.register(email, password)),
    signOut,
  }), [user, save, signOut]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
