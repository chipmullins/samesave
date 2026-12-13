// Turns the engine's state into the colored pill from the mockup.
const LABELS = {
  synced: ['Synced', 'green'],
  playing: ['Playing now', 'amber'],
  playing_elsewhere: ['Playing elsewhere', 'amber'],
  uploading: ['Uploading', 'blue'],
  downloading: ['Downloading', 'blue'],
  conflict: ['Conflict', 'red'],
  not_set_up: ['Not set up', 'gray'],
  not_installed: ['Not installed', 'gray'],
  offline: ['Offline', 'gray'],
  waiting: ['Waiting to upload', 'amber'],
  checking: ['Checking', 'gray'],
  error: ['Problem', 'red'],
};

export function statusLabel(game) {
  if (game.playingOnName && game.state !== 'playing') return [`Playing on ${game.playingOnName}`, 'amber'];
  return LABELS[game.state] || [game.state, 'gray'];
}

export default function StatusChip({ game }) {
  const [label, color] = statusLabel(game);
  return (
    <span className={`chip chip-${color}`}>
      <span className="chip-dot" />{label}
    </span>
  );
}
