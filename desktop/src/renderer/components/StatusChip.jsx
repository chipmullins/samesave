// Turns the engine's state name into a colored label.
const LABELS = {
  synced: ['Synced', 'green'],
  playing: ['Playing now', 'amber'],
  playing_elsewhere: ['Playing elsewhere', 'amber'],
  uploading: ['Uploading', 'blue'],
  downloading: ['Downloading', 'blue'],
  conflict: ['Conflict', 'red'],
  not_set_up: ['Not set up', 'gray'],
  checking: ['Checking', 'gray'],
  error: ['Problem', 'red'],
};

export default function StatusChip({ state }) {
  const [label, color] = LABELS[state] || [state, 'gray'];
  return (
    <span className={`chip chip-${color}`}>
      <span className="chip-dot" />{label}
    </span>
  );
}
