// The main screen: every synced game, with details for the selected one.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { api } from '../api/client.js';
import { timeAgo } from '../utils/format.js';
import GameCard from '../components/GameCard.jsx';
import GameDetail from '../components/GameDetail.jsx';
import Icon from '../components/Icon.jsx';

export default function LibraryPage() {
  const { devices } = useOutletContext();
  const [games, setGames] = useState(null); // null = still loading
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [addError, setAddError] = useState('');
  const detailRef = useRef(null);

  // On narrow screens the details sit below the grid, so bring them into view.
  function selectGame(id) {
    setSelectedId(id);
    if (window.matchMedia('(max-width: 860px)').matches) {
      requestAnimationFrame(() => detailRef.current && detailRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
  }

  async function load() {
    try {
      const { games: list } = await api.listGames();
      setGames(list);
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }

  // Load once, then refresh every 30 seconds so "Playing on…" stays current.
  useEffect(() => {
    load();
    const timer = setInterval(load, 30000);
    return () => clearInterval(timer);
  }, []);

  const visible = useMemo(() => {
    if (!games) return [];
    const q = search.trim().toLowerCase();
    return q ? games.filter((g) => g.name.toLowerCase().includes(q)) : games;
  }, [games, search]);

  // Keep a valid selection: default to the first game.
  const selected = games && (games.find((g) => g.id === selectedId) || games[0]);

  const lastSync = games && games
    .map((g) => g.head && g.head.createdAt)
    .filter(Boolean)
    .sort()
    .pop();

  async function addGame(e) {
    e.preventDefault();
    setAddError('');
    try {
      const { game } = await api.addGame(newName);
      setGames((list) => [...list, game].sort((a, b) => a.name.localeCompare(b.name)));
      setSelectedId(game.id);
      setNewName('');
      setAdding(false);
    } catch (err) {
      setAddError(err.message);
    }
  }

  function handleRemoved(id) {
    setGames((list) => list.filter((g) => g.id !== id));
    setSelectedId(null);
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Library</h1>
          <span className="muted">
            {games ? `${games.length} ${games.length === 1 ? 'game' : 'games'}` : 'Loading…'}
            {lastSync && ` · last sync ${timeAgo(lastSync)}`}
          </span>
        </div>
        <div className="toolbar">
          <label className="search">
            <Icon name="search" size={16} />
            <span className="sr-only">Search games</span>
            <input type="search" placeholder="Search games" value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
          <button type="button" className="btn btn-primary" onClick={() => setAdding((v) => !v)} aria-expanded={adding}>
            <Icon name="plus" size={16} strokeWidth={2.4} />Add game
          </button>
        </div>
      </header>

      {adding && (
        <form className="panel add-form" onSubmit={addGame}>
          <label className="field grow">
            <span>Game name</span>
            <input autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Hollow Reach" />
          </label>
          <button className="btn btn-primary" type="submit" disabled={!newName.trim()}>Add</button>
          <button className="btn btn-ghost" type="button" onClick={() => { setAdding(false); setAddError(''); }}>Cancel</button>
          <p className="muted small full">Games are found automatically by the desktop app. Adding one here reserves it in your library.</p>
          {addError && <p className="form-error full" role="alert">{addError}</p>}
        </form>
      )}

      {error && <p className="form-error" role="alert">{error}</p>}

      {games && games.length === 0 && (
        <div className="panel empty">
          <h2>No games yet</h2>
          <p className="muted">Install the SameSave desktop app on your PC and it will find your games and their save folders. You can also add one by hand.</p>
        </div>
      )}

      {games && games.length > 0 && (
        <div className="library">
          <div className="game-grid">
            {visible.map((g) => (
              <GameCard key={g.id} game={g} devices={devices}
                selected={selected && selected.id === g.id} onSelect={() => selectGame(g.id)} />
            ))}
            {visible.length === 0 && <p className="muted">No games match “{search}”.</p>}
          </div>
          {selected && (
            <div ref={detailRef} className="detail-wrap">
              <GameDetail key={selected.id} game={selected} devices={devices} onRemoved={handleRemoved} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
