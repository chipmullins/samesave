// One game tile in the library grid. Clicking selects it.
import { initials, tileColor, timeAgo } from '../utils/format.js';
import StatusChip, { gameStatus } from './StatusChip.jsx';

export default function GameCard({ game, devices, selected, onSelect }) {
  const status = gameStatus(game, devices);
  const savedOn = game.head && devices.find((d) => d.id === game.head.deviceId);
  const meta = game.head
    ? `${timeAgo(game.head.createdAt)} · ${savedOn ? savedOn.name : 'removed device'}`
    : 'Waiting for the first upload';

  return (
    <button type="button" className={`game-card ${selected ? 'is-selected' : ''}`} aria-pressed={selected} onClick={onSelect}>
      <span className="game-art" style={{ background: tileColor(game.name) }}>
        <svg viewBox="0 0 200 110" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
          <path d="M0 110 L55 52 L85 80 L130 30 L200 96 L200 110 Z" fill="#000" opacity="0.22" />
          <path d="M0 110 L40 78 L70 96 L120 64 L200 110 Z" fill="#000" opacity="0.25" />
          <circle cx="160" cy="28" r="10" fill="#fff" opacity="0.16" />
        </svg>
        <span className="game-initials">{initials(game.name)}</span>
      </span>
      <span className="game-body">
        <span className="game-name">{game.name}</span>
        <StatusChip status={status} />
        <span className="muted small">{meta}</span>
      </span>
    </button>
  );
}
