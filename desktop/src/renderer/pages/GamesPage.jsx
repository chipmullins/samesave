// The main window: every game in your SameSave library, with this PC's
// sync status for each. Pops the conflict dialog when one needs a decision.
import { useState } from 'react';
import Logo from '../components/Logo.jsx';
import Icon from '../components/Icon.jsx';
import GameRow from '../components/GameRow.jsx';
import ConflictDialog from '../components/ConflictDialog.jsx';
import UpdateBanner from '../components/UpdateBanner.jsx';
import DetectedGames from './DetectedGames.jsx';

export default function GamesPage({ state }) {
  const [laterIds, setLaterIds] = useState([]); // conflicts the user put off this session
  const [tab, setTab] = useState('games');
  const detection = state.detection || { results: [] };
  const readyCount = detection.results.filter((r) => r.status === 'ready' && !r.setUpHere).length;
  const conflict = state.conflicts.find((c) => !laterIds.includes(c.gameId));
  const notSetUp = state.games.filter((g) => !g.saveFolder).length;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><Logo size={26} /><span>SameSave</span></div>
        <div className="topbar-right">
          {state.offline
            ? <span className="chip chip-red"><span className="chip-dot" />Offline</span>
            : <span className="muted small">{state.email}</span>}
          <button type="button" className="btn btn-ghost btn-small" onClick={() => window.samesave.syncAll()} disabled={state.busy && state.games.some((g) => g.syncing)}>
            <Icon name="sync" />Sync all
          </button>
          <button type="button" className="icon-btn" aria-label="Sign out" title="Sign out" onClick={() => window.samesave.signOut()}>
            <Icon name="logout" />
          </button>
        </div>
      </header>

      <nav className="tabs" aria-label="Sections">
        <button type="button" className={`tab ${tab === 'games' ? 'is-on' : ''}`} aria-current={tab === 'games' ? 'page' : undefined} onClick={() => setTab('games')}>
          Your games
        </button>
        <button type="button" className={`tab ${tab === 'detected' ? 'is-on' : ''}`} aria-current={tab === 'detected' ? 'page' : undefined} onClick={() => setTab('detected')}>
          Detected games{readyCount > 0 && <span className="badge">{readyCount}</span>}
        </button>
      </nav>

      <main className="main">
        <UpdateBanner update={state.update} />

        {tab === 'detected' ? <DetectedGames detection={detection} /> : (<>
        <div className="page-head">
          <h1>Your games</h1>
          <span className="muted">
            {state.games.length} {state.games.length === 1 ? 'game' : 'games'}
            {notSetUp > 0 && ` · ${notSetUp} need a save folder on this PC`}
          </span>
        </div>

        {state.games.length === 0 ? (
          <div className="empty">
            <h2>No games yet</h2>
            <p className="muted">Open <button type="button" className="link-btn" onClick={() => setTab('detected')}>Detected games</button> to add the games installed on this PC in one click.</p>
          </div>
        ) : (
          <ul className="games">
            {state.games.map((g) => <GameRow key={g.id} game={g} />)}
          </ul>
        )}
        </>)}
      </main>

      <footer className="foot muted small">
        SameSave {state.appVersion}
        {state.update && state.update.state === 'downloading' && ` · downloading update ${state.update.percent || 0}%`}
        {' · '}closing this window keeps SameSave syncing from the tray
      </footer>

      {conflict && (
        <ConflictDialog key={conflict.gameId} conflict={conflict}
          onLater={() => setLaterIds((ids) => [...ids, conflict.gameId])} />
      )}
    </div>
  );
}
