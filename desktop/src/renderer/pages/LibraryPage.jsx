// The main screen: header with search and "Add games", a yellow banner when a conflict needs a decision, the game grid, and the
// detail panel for the selected game.
import { useMemo, useState } from 'react';
import GameCard from '../components/GameCard.jsx';
import GameDetail from '../components/GameDetail.jsx';
import Icon from '../components/Icon.jsx';
import UpdateBanner from '../components/UpdateBanner.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import { savedWhen, timeAgo } from '../utils/format.js';

export default function LibraryPage({ state, onNavigate, onResolveConflict }) {
  const [selectedId, setSelectedId] = useState(null);
  const [search, setSearch] = useState('');
  const [deleting, setDeleting] = useState(null); // an archived game whose cloud copies are being deleted
  const archived = state.archived || [];

  const games = useMemo(
    () => [...state.games].sort((a, b) => a.name.localeCompare(b.name)),
    [state.games],
  );
  const visible = search.trim()
    ? games.filter((g) => g.name.toLowerCase().includes(search.trim().toLowerCase()))
    : games;
  const selected = games.find((g) => g.id === selectedId) || visible[0] || games[0];
  const lastSync = games.map((g) => g.head && g.head.createdAt).filter(Boolean).sort().pop();
  const conflict = state.conflicts[0];

  return (
    <div className="page library-page">
      <UpdateBanner update={state.update} />

      <header className="page-head">
        <div className="grow">
          <h1>Library</h1>
          <span className="muted">
            {games.length} {games.length === 1 ? 'game' : 'games'}
            {lastSync && `, last sync ${timeAgo(lastSync)}`}
          </span>
        </div>
        <div className="toolbar">
          <label className="search">
            <Icon name="search" size={16} />
            <span className="sr-only">Search games</span>
            <input type="search" placeholder="Search games" value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
          <button type="button" className="btn btn-primary" onClick={() => onNavigate('detected')}>Add games</button>
        </div>
      </header>

      {conflict && (
        <div className="banner banner-conflict" role="status">
          <span className="grow">
            <span className="display">{conflict.gameName} has two different saves</span>
            <span>This PC and {conflict.cloud.deviceName} both changed it. Nothing has been overwritten.</span>
          </span>
          <button type="button" className="btn" onClick={() => onResolveConflict(conflict.gameId)}>Pick a save</button>
        </div>
      )}

      {state.offline && (
        <p className="notice" role="status">
          Can't reach your server right now{games.length ? ', so this is your library from the last sync' : ''}. SameSave keeps trying and
          catches up on its own. Right after starting your PC this usually takes a few seconds.
        </p>
      )}

      {games.length === 0 && !state.loaded ? (
        <div className="panel empty">
          <h2>{state.offline ? 'Waiting for your server' : 'Connecting to your server…'}</h2>
          <p className="muted">Your games will show up as soon as SameSave reaches it.</p>
        </div>
      ) : games.length === 0 ? (
        <div className="panel empty">
          <h2>No games yet</h2>
          <p className="muted">SameSave found games on this PC for you. Open Detected games to add them in one click.</p>
          <button type="button" className="btn btn-primary" onClick={() => onNavigate('detected')}>See detected games</button>
        </div>
      ) : (
        <div className="library">
          {/* +1 for the "Add games" tile */}
          <div className="game-grid" style={{ '--tiles': games.length + 1 }}>
            {visible.map((g) => (
              <GameCard key={g.id} game={g} selected={selected && selected.id === g.id} onSelect={() => setSelectedId(g.id)} />
            ))}
            {visible.length === 0 && <p className="muted">No games match “{search}”.</p>}
            {!search.trim() && (
              <button type="button" className="add-tile display" onClick={() => onNavigate('detected')}>
                <Icon name="plus" size={30} strokeWidth={3.6} />
                Add games
              </button>
            )}
          </div>
          {selected && (
            <GameDetail key={selected.id} game={selected}
              inConflict={state.conflicts.some((c) => c.gameId === selected.id)} onResolveConflict={onResolveConflict} />
          )}
        </div>
      )}

      {archived.length > 0 && (
        <details className="archived">
          <summary><h2>Archived ({archived.length})</h2><Icon name="chevron" /></summary>
          <p className="muted">Not syncing on any PC. Their cloud history is kept, so syncing again picks up where you left off.</p>
          <ul className="archived-list">
            {archived.map((g) => (
              <li key={g.id} className="panel archived-row">
                <span className="grow">
                  <span className="game-name display">{g.name}</span>
                  <span className="muted small">{g.head ? `Newest: version ${g.head.number}, ${savedWhen(g.head.createdAt)}` : 'No versions saved'}</span>
                </span>
                <button type="button" className="btn btn-quiet" onClick={() => setDeleting(g)}>Delete cloud copies</button>
                <button type="button" className="btn btn-secondary" onClick={() => window.samesave.resumeSyncing(g.id)}>Sync again</button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {deleting && (
        <ConfirmDialog
          title={`Delete ${deleting.name}'s cloud copies?`}
          confirmLabel="Delete cloud copies"
          busyLabel="Deleting…"
          onConfirm={() => window.samesave.stopSyncing(deleting.id, true)}
          onClose={() => setDeleting(null)}
        >
          <p className="muted">Permanently deletes every version stored on your server. The save files on your PCs aren't touched. This can't be undone.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
