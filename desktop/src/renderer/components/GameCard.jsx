// One tile in the library grid. Clicking selects it.
import GameCover from './GameCover.jsx';
import StatusText from './StatusText.jsx';
import { savedWhen } from '../utils/format.js';

function metaLine(game) {
  if (!game.saveFolder) return 'Choose a save folder to start syncing';
  if (game.head) return `${savedWhen(game.head.createdAt)}, ${game.headDeviceName || 'another device'}`;
  return 'No save uploaded yet';
}

export default function GameCard({ game, selected, onSelect }) {
  return (
    <button type="button" className={`game-card ${selected ? 'is-selected' : ''}`} aria-pressed={selected} onClick={onSelect}>
      <span className="cover-frame"><GameCover name={game.name} gameKey={game.manifestKey} /></span>
      <span className="game-body">
        <span className="game-name display">{game.name}</span>
        <StatusText game={game} />
        <span className="muted small">{metaLine(game)}</span>
      </span>
    </button>
  );
}
