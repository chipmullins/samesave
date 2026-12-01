// A game's picture: its real cover from Steam's cache when there is one,
// otherwise a colored tile with its initials (like the mockup).
import { useState } from 'react';
import { initials, tileColor } from '../utils/format.js';

function steamAppId(key) {
  const m = /^steam:(\d+)$/.exec(key || '');
  return m ? m[1] : null;
}

export default function GameCover({ name, gameKey, variant = 'banner' }) {
  const appId = steamAppId(gameKey);
  const [failed, setFailed] = useState(false);
  const showImage = appId && !failed;

  return (
    <span className={`cover cover-${variant}`} style={{ background: tileColor(name) }}>
      {showImage ? (
        <img src={`samesave-art://cover/${appId}`} alt="" onError={() => setFailed(true)} draggable="false" />
      ) : (
        <>
          {variant === 'banner' && (
            <svg viewBox="0 0 200 110" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
              <path d="M0 110 L55 52 L85 80 L130 30 L200 96 L200 110 Z" fill="#000" opacity="0.22" />
              <path d="M0 110 L40 78 L70 96 L120 64 L200 110 Z" fill="#000" opacity="0.25" />
              <circle cx="160" cy="28" r="10" fill="#fff" opacity="0.16" />
            </svg>
          )}
          <span className="cover-initials">{initials(name)}</span>
        </>
      )}
    </span>
  );
}
