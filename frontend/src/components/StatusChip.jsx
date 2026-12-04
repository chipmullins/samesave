// The colored pill on each game: Synced, Playing on Laptop, No saves yet.
export function gameStatus(game, devices) {
  if (game.archived) return { kind: 'empty', label: 'Archived: not syncing' };
  if (game.playingOn) {
    const device = devices.find((d) => d.id === game.playingOn);
    return { kind: 'playing', label: `Playing on ${device ? device.name : 'another device'}` };
  }
  if (!game.head) return { kind: 'empty', label: 'No saves yet' };
  return { kind: 'synced', label: 'Synced' };
}

export default function StatusChip({ status }) {
  return (
    <span className={`chip chip-${status.kind}`}>
      <span className="chip-dot" />
      {status.label}
    </span>
  );
}
