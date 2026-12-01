// One tile in the library grid. Clicking selects it.
import GameCover from './GameCover.jsx';
import StatusChip from './StatusChip.jsx';
import { timeAgo } from '../utils/format.js';

function metaLine(game) {
  if (!game.saveFolder) return 'Choose a save folder to start syncing';
  if (game.head) return `${timeAgo(game.head.createdAt)} · ${game.headDeviceName || 'another device'}`;
  return 'No save uploaded yet';
}

export default function GameCard({ game, selected, onSelect }) {
  return (
    <button type="button" className={`game-card ${selected ? 'is-selected' : ''}`} aria-pressed={selected} onClick={onSelect}>
      <GameCover name={game.name} gameKey={game.manifestKey} />
      <span className="game-body">
        <span className="game-name">{game.name}</span>
        <StatusChip game={game} />
        <span className="muted small">{metaLine(game)}</span>
      </span>
    </button>
  );
}
