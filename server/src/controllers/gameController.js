// The user's synced games. "Sync status" for a game is worked out by the
// desktop app (it's the one that can see the local files); the server just
// says what the newest version is and what this device's base is.
const { Game, SaveVersion, DeviceGameState, Lease } = require('../models');
const { publicVersion } = require('../services/versionService');
const { HttpError } = require('../middleware/errors');

async function findGame(userId, gameId) {
  const game = await Game.findOne({ where: { id: gameId, userId } }).catch(() => null);
  if (!game) throw new HttpError(404, 'Game not found');
  return game;
}

async function list(req, res) {
  const games = await Game.findAll({
    where: { userId: req.userId },
    include: [{ model: SaveVersion, as: 'head' }],
    order: [['name', 'ASC']],
  });
  const leases = await Lease.findAll({ where: { gameId: games.map((g) => g.id) } });
  const now = new Date();
  res.json({
    games: games.map((g) => {
      const lease = leases.find((l) => l.gameId === g.id && l.expiresAt > now);
      return {
        id: g.id,
        name: g.name,
        manifestKey: g.manifestKey,
        head: g.head ? publicVersion(g.head) : null,
        playingOn: lease ? lease.deviceId : null,
      };
    }),
  });
}

async function create(req, res) {
  const game = await Game.create({ ...req.body, userId: req.userId });
  res.status(201).json({ game: { id: game.id, name: game.name, manifestKey: game.manifestKey, head: null } });
}

async function remove(req, res) {
  const game = await findGame(req.userId, req.params.gameId);
  await game.destroy();
  res.status(204).end();
}

// Everything the desktop app needs for its launch check, in one call:
// the newest version and this device's base.
async function syncState(req, res) {
  const game = await findGame(req.userId, req.params.gameId);
  const head = game.headVersionId ? await SaveVersion.findByPk(game.headVersionId) : null;
  const state = await DeviceGameState.findOne({ where: { deviceId: req.device.id, gameId: game.id } });
  const base = state && state.baseVersionId ? await SaveVersion.findByPk(state.baseVersionId) : null;
  res.json({ head: head && publicVersion(head), base: base && publicVersion(base) });
}

module.exports = { list, create, remove, syncState, findGame };
