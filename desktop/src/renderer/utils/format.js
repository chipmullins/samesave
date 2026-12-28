export function formatBytes(bytes) {
  if (bytes == null) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

export function initials(name) {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, '').split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  return words.length === 1 ? words[0].slice(0, 2).toUpperCase() : (words[0][0] + words[1][0]).toUpperCase();
}

// Colors for games without cover art. The name picks one, so a game always looks the same.
const COVER_COLORS = [
  { sky: '#4a2a86', sun: '#ffb25c', far: '#6b3fae', near: '#1d0f3a' },
  { sky: '#c2501d', sun: '#ffc057', far: '#93300f', near: '#35100b' },
  { sky: '#1a7a67', sun: '#ffe08a', far: '#0e5f5a', near: '#06302e' },
  { sky: '#174c86', sun: '#8ccbe0', far: '#2a6fa6', near: '#0a2442' },
  { sky: '#5b3a44', sun: '#f0a98a', far: '#8c4a4f', near: '#2a161c' },
  { sky: '#22384c', sun: '#e8edf0', far: '#3b5870', near: '#0d1a26' },
];
export function coverStyle(name, sceneCount) {
  let n = 0;
  for (const ch of name) n = (n * 31 + ch.codePointAt(0)) >>> 0;
  return { ...COVER_COLORS[n % COVER_COLORS.length], scene: Math.floor(n / COVER_COLORS.length) % sceneCount };
}

// When a save was made, the way you'd say it: "Last night, 10:23 PM",
// "Today, 3:10 PM", "Tue, 11:47 PM", "Dec 15, 8:08 PM".
export function savedWhen(d, now = new Date()) {
  const date = new Date(d);
  const midnight = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate());
  const daysAgo = Math.round((midnight(now) - midnight(date)) / 86400000);
  const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  let day;
  if (daysAgo === 0) day = 'Today';
  else if (daysAgo === 1) day = date.getHours() >= 18 ? 'Last night' : 'Yesterday';
  else if (daysAgo > 1 && daysAgo < 7) day = date.toLocaleDateString(undefined, { weekday: 'short' });
  else day = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(date.getFullYear() !== now.getFullYear() && { year: 'numeric' }) });
  return `${day}, ${time}`;
}

export function timeAgo(d) {
  if (!d) return 'never';
  const s = Math.round((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const days = Math.round(h / 24);
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

// Errors from the background process arrive with a technical prefix.
export function cleanError(err) {
  return String(err && err.message ? err.message : err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}
