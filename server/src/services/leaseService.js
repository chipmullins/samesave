// Leases stop the same game being played on two devices at once.
// The desktop app takes a lease when the game starts, renews it every
// ~30 seconds while playing, and releases it after the final upload.
// If the app crashes, the lease simply expires.
const { sequelize, Game, Lease, Device } = require('../models');
const config = require('../config');
const { HttpError } = require('../middleware/errors');

function expiry() {
  return new Date(Date.now() + config.leaseSeconds * 1000);
}

async function acquire({ userId, device, gameId, force }) {
  return sequelize.transaction(async (t) => {
    // Lock the game so two devices grabbing the lease at once can't both get it.
    const game = await Game.findOne({ where: { id: gameId, userId }, lock: t.LOCK.UPDATE, transaction: t });
    if (!game) throw new HttpError(404, 'Game not found');

    const lease = await Lease.findByPk(gameId, { transaction: t });
    const heldByOther = lease && lease.deviceId !== device.id && lease.expiresAt > new Date();
    // force = the user clicked "Continue anyway" on the "playing on Laptop" warning.
    if (heldByOther && !force) {
      const holder = await Device.findByPk(lease.deviceId, { transaction: t });
      throw new HttpError(409, `Playing on ${holder ? holder.name : 'another device'}`, {
        deviceId: lease.deviceId,
        deviceName: holder && holder.name,
        since: lease.updatedAt,
        expiresAt: lease.expiresAt,
      });
    }
    const [saved] = await Lease.upsert({ gameId, deviceId: device.id, expiresAt: expiry() }, { transaction: t });
    return saved;
  });
}

async function heartbeat({ device, gameId }) {
  const lease = await Lease.findByPk(gameId);
  if (!lease || lease.deviceId !== device.id) throw new HttpError(409, 'You no longer hold this lease');
  lease.expiresAt = expiry();
  await lease.save();
  return lease;
}

async function release({ device, gameId }) {
  await Lease.destroy({ where: { gameId, deviceId: device.id } });
}

module.exports = { acquire, heartbeat, release };
