// Fills the dev database with a demo account so the dashboard has something
// to show. Safe to run again: it deletes and recreates the demo account only.
//   npm run db:seed    then sign in as demo@samesave.dev / samesave-demo
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const { sequelize, User, Device, Game, SaveVersion, DeviceGameState, Lease } = require('../models');
const storage = require('../services/storageService');

const EMAIL = 'demo@samesave.dev';
const PASSWORD = 'samesave-demo';
const ago = (minutes) => new Date(Date.now() - minutes * 60 * 1000);

// [game name, [[device, minutes ago, size in KB], ... oldest first], lease holder]
const LIBRARY = [
  ['Hollow Reach', [['Desktop', 4320, 3020], ['Laptop', 1500, 3100], ['Laptop', 1380, 3150], ['Desktop', 12, 3175]]],
  ['Starfall Tactics', [['Desktop', 7200, 12100], ['Desktop', 2880, 12400], ['Laptop', 180, 12700]], 'Laptop'],
  ['Ember Road', [['Desktop', 1440, 830], ['Laptop', 200, 840]]],
  ['Cinder Vale', [['Desktop', 10080, 49000], ['Desktop', 60, 49200]]],
  ['Night Harbor', [['Laptop', 2880, 1600], ['Laptop', 1440, 1650]]],
  ['Ironwake', [['Steam Deck', 4320, 6300]]],
  ['Duskline', []],
];

(async () => {
  await sequelize.sync();
  await User.destroy({ where: { email: EMAIL } }); // cascades to everything it owns

  const user = await User.create({ email: EMAIL, passwordHash: await bcrypt.hash(PASSWORD, 12) });
  const devices = {};
  for (const [name, platform, seen] of [['Desktop', 'windows', 1], ['Laptop', 'windows', 2], ['Steam Deck', 'linux', 2880]]) {
    devices[name] = await Device.create({ userId: user.id, name, platform, lastSeenAt: ago(seen) });
  }

  for (const [name, history, leaseHolder] of LIBRARY) {
    const game = await Game.create({ userId: user.id, name });
    let parent = null;
    for (const [i, [deviceName, minutesAgo, kb]] of history.entries()) {
      const key = storage.newKey(user.id, game.id);
      await storage.writeObject(key, crypto.randomBytes(kb * 1024)); // stand-in for a real zip
      const version = await SaveVersion.create({
        gameId: game.id, deviceId: devices[deviceName].id, parentId: parent && parent.id, number: i + 1,
        contentHash: crypto.randomBytes(32).toString('hex'), storageKey: key, sizeBytes: kb * 1024,
      });
      // Backdate it so the history looks lived-in.
      await sequelize.query('UPDATE save_versions SET created_at = :at WHERE id = :id', { replacements: { at: ago(minutesAgo), id: version.id } });
      await DeviceGameState.upsert({ deviceId: devices[deviceName].id, gameId: game.id, baseVersionId: version.id });
      parent = version;
    }
    if (parent) await game.update({ headVersionId: parent.id });
    if (leaseHolder) await Lease.create({ gameId: game.id, deviceId: devices[leaseHolder].id, expiresAt: ago(-60) });
  }

  console.log(`Demo data ready. Sign in as ${EMAIL} / ${PASSWORD}`);
  await sequelize.close();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
