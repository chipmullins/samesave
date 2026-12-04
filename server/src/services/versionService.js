// The most important code in the app: saving a new version safely.
//
// The client says "I'm uploading on top of version X" (expectedParentId).
// Inside one database transaction we:
//   1. Lock the game's row. A second upload for the same game now waits
//      here until we finish, so two devices can never both win.
//   2. Compare the game's current head with expectedParentId. If another
//      device uploaded in the meantime, they differ and we refuse with 409.
//      The client then shows the conflict screen. Nothing is overwritten.
//   3. Otherwise save the new version, move the head to it, and record it
//      as this device's base.
const { sequelize, Game, SaveVersion, DeviceGameState, Lease } = require('../models');
const storage = require('./storageService');
const { HttpError } = require('../middleware/errors');

// Old versions are cleaned up automatically. A version is kept if it is one of
// the newest KEEP_COUNT, or newer than KEEP_DAYS, or the current version, or
// the version some PC last synced (its "base": deleting that would break the
// next launch check on that PC).
const KEEP_COUNT = 20;
const KEEP_DAYS = 30;

async function commitVersion(args) {
  let result;
  try {
    result = await commitVersionLocked(args);
  } catch (err) {
    // Refused (409/423/...): the zip the client uploaded will never be used.
    await storage.deleteObject(args.storageKey).catch(() => {});
    throw err;
  }
  if (!result.created) {
    // Same contents as the current version: the new upload isn't needed.
    if (result.version.storageKey !== args.storageKey) await storage.deleteObject(args.storageKey).catch(() => {});
  } else {
    await pruneVersions(args.gameId).catch(() => {}); // never fail a save over cleanup
  }
  return result;
}

async function pruneVersions(gameId, now = new Date()) {
  const game = await Game.findByPk(gameId);
  if (!game) return [];
  const versions = await SaveVersion.findAll({ where: { gameId }, order: [['number', 'DESC']] });
  const bases = await DeviceGameState.findAll({ where: { gameId } });
  const keep = new Set([game.headVersionId, ...bases.map((b) => b.baseVersionId)]);
  const cutoff = new Date(now.getTime() - KEEP_DAYS * 24 * 60 * 60 * 1000);
  const doomed = versions.filter((v, i) => i >= KEEP_COUNT && v.createdAt < cutoff && !keep.has(v.id));
  if (doomed.length === 0) return [];
  await SaveVersion.destroy({ where: { id: doomed.map((v) => v.id) } });
  for (const v of doomed) await storage.deleteObject(v.storageKey).catch(() => {});
  return doomed.map((v) => v.number);
}

async function commitVersionLocked({ userId, device, gameId, expectedParentId, contentHash, storageKey, resolvedConflict }) {
  // The zip must already be uploaded, inside this user's folder for this game.
  if (!storageKey.startsWith(`${userId}/${gameId}/`)) throw new HttpError(400, 'Storage key does not belong to this game');
  const sizeBytes = await storage.objectSize(storageKey);
  if (sizeBytes === null) throw new HttpError(400, 'Upload the file before saving the version');

  return sequelize.transaction(async (t) => {
    // Step 1: SELECT ... FOR UPDATE on the game row.
    const game = await Game.findOne({ where: { id: gameId, userId }, lock: t.LOCK.UPDATE, transaction: t });
    if (!game) throw new HttpError(404, 'Game not found');

    // Another device is playing right now: don't accept uploads from elsewhere.
    const lease = await Lease.findByPk(gameId, { transaction: t });
    if (lease && lease.deviceId !== device.id && lease.expiresAt > new Date()) {
      throw new HttpError(423, 'This game is being played on another device', { leaseDeviceId: lease.deviceId });
    }

    // Step 2: has the head moved since this device last synced?
    const head = game.headVersionId ? await SaveVersion.findByPk(game.headVersionId, { transaction: t }) : null;
    if ((game.headVersionId || null) !== (expectedParentId || null)) {
      throw new HttpError(409, 'Another device saved first', { head: head && publicVersion(head) });
    }

    // Same contents as the head: nothing new to store.
    if (head && head.contentHash === contentHash) {
      await setBase(device.id, gameId, head.id, t);
      return { version: head, created: false };
    }

    // Step 3: write the version and move the head.
    const version = await SaveVersion.create({
      gameId,
      deviceId: device.id,
      parentId: game.headVersionId,
      number: (head ? head.number : 0) + 1,
      contentHash,
      storageKey,
      sizeBytes,
      resolvedConflict: Boolean(resolvedConflict),
    }, { transaction: t });

    game.headVersionId = version.id;
    await game.save({ transaction: t });
    await setBase(device.id, gameId, version.id, t);
    return { version, created: true };
  });
}

function setBase(deviceId, gameId, baseVersionId, transaction) {
  return DeviceGameState.upsert({ deviceId, gameId, baseVersionId }, { transaction });
}

// The fields we send to clients (hides storage keys).
function publicVersion(v) {
  return {
    id: v.id,
    number: v.number,
    parentId: v.parentId,
    deviceId: v.deviceId,
    contentHash: v.contentHash,
    sizeBytes: Number(v.sizeBytes),
    resolvedConflict: v.resolvedConflict,
    createdAt: v.createdAt,
  };
}

module.exports = { commitVersion, pruneVersions, setBase, publicVersion, KEEP_COUNT, KEEP_DAYS };
