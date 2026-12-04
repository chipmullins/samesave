// "Found N games on this PC": the one-click add screen from the mockup.
import { useState } from 'react';
import Icon from '../components/Icon.jsx';
import LearnCard from '../components/LearnCard.jsx';
import GameCover from '../components/GameCover.jsx';
import { formatBytes } from '../utils/format.js';

const STORE = { steam: 'Steam', epic: 'Epic', gog: 'GOG' };
const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'ready', label: 'Ready to add' },
  { id: 'steam_cloud', label: 'Already on Steam Cloud' },
  { id: 'hand', label: 'Needs a hand' },
  { id: 'online_only', label: 'Online games' },
  { id: 'hidden', label: 'Hidden' },
];
const NEEDS_HAND = ['unknown', 'no_save_yet', 'in_install_dir', 'too_big'];
const clean = (err) => err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

function statusFor(r) {
  if (r.setUpHere) return { kind: 'done', text: 'Syncing on this PC' };
  switch (r.status) {
    case 'ready': return { kind: 'ready', text: r.inLibrary ? 'In your library: set it up here' : null };
    case 'installing': return { kind: 'hand', text: 'Still installing. Shows up as ready when it finishes' };
    case 'steam_cloud': return { kind: 'steam', text: 'Steam Cloud already syncs this' };
    case 'no_save_yet': return { kind: 'hand', text: 'No save yet. Play once, then rescan' };
    case 'unknown': return { kind: 'hand', text: 'Save location unknown' };
    case 'in_install_dir': return { kind: 'hand', text: 'Saves inside the game folder' };
    case 'too_big': return { kind: 'hand', text: `Save folder is ${formatBytes(r.sizeBytes)}, too big to sync` };
    case 'online_only': return { kind: 'online', text: "Online game: progress is saved on the game's servers" };
    default: return { kind: 'hand', text: r.status };
  }
}

export default function DetectedGames({ detection }) {
  const [filter, setFilter] = useState('all');
  const [adding, setAdding] = useState([]); // keys being added right now
  const [error, setError] = useState('');
  const results = detection.results;

  // Hidden games only show under "Hidden". Online-only games stay out of
  // "All" so they don't clutter it; they have their own filter.
  const matches = (r, f) => {
    if (f === 'hidden') return r.hidden;
    if (r.hidden) return false;
    if (f === 'all') return r.status !== 'online_only';
    return f === 'hand' ? NEEDS_HAND.includes(r.status) : r.status === f;
  };
  const visible = results.filter((r) => matches(r, filter));
  const readyKeys = results.filter((r) => r.status === 'ready' && !r.setUpHere && !r.hidden).map((r) => r.key);
  const shown = results.filter((r) => matches(r, 'all')).length;

  async function add(keys) {
    setError('');
    setAdding((a) => [...a, ...keys]);
    try {
      await window.samesave.addDetected(keys);
    } catch (err) {
      setError(clean(err));
    } finally {
      setAdding((a) => a.filter((k) => !keys.includes(k)));
    }
  }

  return (
    <div className="detected">
      <div className="page-head row">
        <div>
          <h1>{detection.scannedAt ? `Found ${shown} ${shown === 1 ? 'game' : 'games'} on this PC` : 'Looking for games…'}</h1>
          <span className="muted">Scanned your Steam, Epic and GOG libraries{detection.scanning && '. Scanning now…'}</span>
        </div>
        <div className="row-actions">
          <button type="button" className="btn btn-ghost" onClick={() => window.samesave.scanForGames()} disabled={detection.scanning}>
            <Icon name="sync" />{detection.scanning ? 'Scanning…' : 'Rescan'}
          </button>
          <button type="button" className="btn btn-primary" disabled={readyKeys.length === 0 || adding.length > 0} onClick={() => add(readyKeys)}>
            {readyKeys.length ? `Add all ${readyKeys.length} ready` : 'All ready games added'}
          </button>
        </div>
      </div>

      {detection.error && <p className="form-error" role="alert">{detection.error}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}

      <div className="filters" role="group" aria-label="Filter">
        {FILTERS.filter((f) => !['online_only', 'hidden'].includes(f.id) || results.some((r) => matches(r, f.id))).map((f) => (
          <button key={f.id} type="button" aria-pressed={filter === f.id} className={`pill ${filter === f.id ? 'is-on' : ''}`} onClick={() => setFilter(f.id)}>
            {f.label}<span className="count">{results.filter((r) => matches(r, f.id)).length}</span>
          </button>
        ))}
      </div>

      {detection.scannedAt && visible.length === 0 && <p className="muted">Nothing here.</p>}

      <ul className="found">
        {visible.map((r) => {
          const s = statusFor(r);
          const busy = adding.includes(r.key);
          return (
            <li key={r.key} className="found-row">
              <GameCover name={r.name} gameKey={r.key} variant="thumb" />
              <span className="found-info">
                <span className="found-title">
                  <span className="game-name">{r.name}</span>
                  <span className="store">{STORE[r.store] || r.store}</span>
                </span>
                <span className="mono small">{r.saveFolder || r.installDir}</span>
                {r.otherLocations > 0 && <span className="muted small">Also saves in {r.otherLocations} other place{r.otherLocations > 1 ? 's' : ''}; using the most recent</span>}
              </span>
              <span className="found-size muted small">{r.saveFolder && r.sizeBytes != null ? formatBytes(r.sizeBytes) : ''}</span>
              <span className="found-action">
                {s.kind === 'done' && <span className="chip chip-green"><span className="chip-dot" />{s.text}</span>}
                {s.kind === 'ready' && (
                  <>
                    {s.text && <span className="muted small">{s.text}</span>}
                    <button type="button" className="btn btn-primary btn-small" disabled={busy} onClick={() => add([r.key])}>
                      {busy ? 'Adding…' : r.inLibrary ? 'Set up' : 'Add'}
                    </button>
                  </>
                )}
                {s.kind === 'steam' && (
                  <span className="stack-right">
                    <span className="steam-note">{s.text}</span>
                    {r.saveFolder && <button type="button" className="link-btn quiet" disabled={busy} onClick={() => add([r.key])}>Add anyway</button>}
                  </span>
                )}
                {s.kind === 'hand' && <span className="hand-note">{s.text}</span>}
                {s.kind === 'online' && <span className="online-note">{s.text}</span>}
                {!r.setUpHere && (
                  <button type="button" className="link-btn quiet" onClick={() => window.samesave.hideDetected(r.key, !r.hidden)}
                    aria-label={`${r.hidden ? 'Show' : 'Hide'} ${r.name}`}>
                    {r.hidden ? 'Show' : 'Hide'}
                  </button>
                )}
              </span>
            </li>
          );
        })}
      </ul>

      <LearnCard learn={detection.learn} />

      <p className="muted small attribution">
        Save locations come from the Ludusavi Manifest, built from PCGamingWiki, used under CC BY-NC-SA 3.0.
      </p>
    </div>
  );
}
