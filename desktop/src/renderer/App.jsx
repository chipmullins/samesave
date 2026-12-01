// The window's root. It doesn't fetch anything itself: the background process
// owns all the data and pushes a fresh snapshot whenever something changes.
// So this component just keeps the latest snapshot in state and draws it.
import { useEffect, useState } from 'react';
import SignInPage from './pages/SignInPage.jsx';
import GamesPage from './pages/GamesPage.jsx';

export default function App() {
  const [state, setState] = useState(null);

  useEffect(() => {
    window.samesave.getState().then(setState);
    return window.samesave.onState(setState); // returns the unsubscribe function
  }, []);

  if (!state) return null; // first paint takes a few milliseconds
  return state.signedIn ? <GamesPage state={state} /> : <SignInPage defaultApiUrl={state.apiUrl} onSignedIn={setState} />;
}
