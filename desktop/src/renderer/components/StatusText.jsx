// Turns the engine's state into a few colored words.
const LABELS = {
  synced: ['Synced', 'green'],
  playing: ['Playing now', 'blue'],
  playing_elsewhere: ['Playing elsewhere', 'blue'],
  uploading: ['Uploading', 'blue'],
  downloading: ['Downloading', 'blue'],
  conflict: ['Two saves, pick one', 'yellow'],
  not_set_up: ['Not set up', 'gray'],
  not_installed: ['Not installed', 'gray'],
  offline: ['Offline', 'gray'],
  waiting: ['Waiting to upload', 'yellow'],
  checking: ['Checking', 'gray'],
  error: ['Problem', 'red'],
};

export function statusLabel(game) {
  if (game.playingOnName && game.state !== 'playing') return [`Playing on ${game.playingOnName}`, 'blue'];
  return LABELS[game.state] || [game.state, 'gray'];
}

export default function StatusText({ game }) {
  const [label, color] = statusLabel(game);
  return <span className={`status tone-${color}`}>{label}</span>;
}
