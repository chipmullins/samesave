// Spots online-only games (MMOs) so they don't clutter "Detected games".
//
// MMOs keep your character and progress on the game company's servers, so
// there's nothing on your PC worth syncing. We ask Steam's store how each
// game is labeled:
//   - genre 29 "Massively Multiplayer", or category 20 "MMO"
//   - and NO category 2 "Single-player"
// Example: The Elder Scrolls Online -> online-only. Conan Exiles is also
// tagged Massively Multiplayer, but it has single-player (with local saves),
// so it stays.
//
// Answers are remembered for 30 days, so Steam is asked once per game, slowly
// (Steam limits how fast its store can be asked).
const fs = require('fs');
const path = require('path');

const STORE_URL = 'https://store.steampowered.com/api/appdetails';
const MONTH_MS = 30 * 24 * 60 * 60 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Pure rule, easy to test: is this store data an online-only game?
function isOnlineOnly(data) {
  if (!data) return false;
  const genres = (data.genres || []).map((g) => String(g.id));
  const categories = (data.categories || []).map((c) => Number(c.id));
  const massivelyMultiplayer = genres.includes('29') || categories.includes(20);
  const singlePlayer = categories.includes(2);
  return massivelyMultiplayer && !singlePlayer;
}

class OnlineGames {
  constructor({ dir, fetchImpl = (...a) => fetch(...a), delayMs = 400 }) {
    this.file = path.join(dir, 'steam-store-labels.json');
    this.fetch = fetchImpl;
    this.delayMs = delayMs;
    try { this.cache = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { this.cache = {}; }
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.cache));
  }

  known(appId) {
    const hit = this.cache[appId];
    return hit && Date.now() - hit.at < MONTH_MS ? hit : null;
  }

  // Returns { [appId]: true/false } for every id we have an answer for.
  // Stops quietly if Steam is unreachable or says "slow down"; the rest
  // get asked on the next scan.
  async classify(appIds) {
    const result = {};
    let asked = 0;
    for (const id of appIds) {
      const hit = this.known(id);
      if (hit) { result[id] = hit.onlineOnly; continue; }
      if (asked > 0) await sleep(this.delayMs);
      asked += 1;
      let body;
      try {
        // Give up after 10 s: a hanging request must not hold up the rest.
        const res = await this.fetch(`${STORE_URL}?appids=${id}&filters=genres,categories`, { signal: AbortSignal.timeout(10000) });
        if (res.status === 429 || res.status === 403) break; // rate-limited: try later
        if (!res.ok) continue;
        body = await res.json();
      } catch {
        break; // offline: try later
      }
      const entry = body && body[id];
      // success:false = not on the store anymore (or region-locked): treat as normal.
      const onlineOnly = Boolean(entry && entry.success && isOnlineOnly(entry.data));
      this.cache[id] = { onlineOnly, at: Date.now() };
      result[id] = onlineOnly;
    }
    if (asked > 0) this.save();
    return result;
  }
}

module.exports = { OnlineGames, isOnlineOnly };
