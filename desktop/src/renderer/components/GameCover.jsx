// A game's picture: its real cover from Steam's cache when there is one,
// otherwise a flat little scene in the game's own colors, with its initials.
// variant: 'tile' (library grid), 'detail' (details panel) or 'thumb' (lists).
import { useState } from 'react';
import { coverStyle, initials } from '../utils/format.js';

function steamAppId(key) {
  const m = /^steam:(\d+)$/.exec(key || '');
  return m ? m[1] : null;
}

// Each scene is [far shape, near shape], drawn on a 220 x 115 canvas.
const SCENES = [
  // mountains
  ['M0 115 V84 L48 40 L82 72 L128 24 L176 70 L220 44 V115Z', 'M0 115 V104 L52 78 L104 100 L160 74 L220 98 V115Z'],
  // city
  ['M0 115 V62 H24 V44 H48 V70 H74 V30 H98 V80 H126 V50 H152 V72 H178 V36 H202 V64 H220 V115Z', 'M0 115 V94 H38 V80 H66 V98 H112 V84 H146 V100 H186 V86 H220 V115Z'],
  // hills
  ['M0 74 Q56 38 116 70 T220 56 V115 H0Z', 'M0 98 Q78 74 220 96 V115 H0Z'],
  // slope
  ['M0 115 L220 18 V115Z', 'M0 115 L220 76 V115Z'],
];

export default function GameCover({ name, gameKey, variant = 'tile' }) {
  const appId = steamAppId(gameKey);
  const [failed, setFailed] = useState(false);

  if (appId && !failed) {
    return (
      <span className={`cover cover-${variant}`} style={{ background: '#453a37' }}>
        <img src={`samesave-art://cover/${appId}`} alt="" onError={() => setFailed(true)} draggable="false" />
      </span>
    );
  }

  const { sky, sun, far, near, scene } = coverStyle(name, SCENES.length);
  const [farShape, nearShape] = SCENES[scene];
  return (
    <span className={`cover cover-${variant}`} style={{ background: sky }} aria-hidden="true">
      <svg viewBox="0 0 220 115" preserveAspectRatio="xMidYMax slice">
        <circle cx="150" cy="42" r="24" fill={sun} />
        <path d={farShape} fill={far} />
        <path d={nearShape} fill={near} />
      </svg>
      <span className="cover-initials display">{initials(name)}</span>
    </span>
  );
}
