// A little monitor, or a handheld for Linux / Steam Deck. The screen lights up
// green when the computer is online, blue while a game is running, dark when off.
const SCREEN = { online: 'var(--green)', playing: 'var(--blue)', offline: 'var(--panel)' };

export default function DeviceArt({ platform, status }) {
  return (
    <svg className="device-art" width="72" height="56" viewBox="0 0 72 56" aria-hidden="true">
      {platform === 'linux' ? (
        <>
          <rect y="12" width="72" height="32" rx="12" fill="#5a4c48" />
          <rect x="16" y="17" width="40" height="22" fill={SCREEN[status]} />
        </>
      ) : (
        <>
          <rect width="72" height="46" rx="4" fill="#5a4c48" />
          <path d="M26 46h20v6h10v4H16v-4h10z" fill="#5a4c48" />
          <rect x="5" y="5" width="62" height="36" fill={SCREEN[status]} />
        </>
      )}
    </svg>
  );
}
