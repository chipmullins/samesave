// Uploading a save takes three calls from the desktop app:
//   1. POST /games/:id/uploads      -> get a signed upload link
//   2. PUT  <that link>             -> send the zip
//   3. POST /games/:id/versions     -> "save this as the next version on top of X"
// Step 3 is where conflicts are caught (see services/versionService.js).
const { SaveVersion, DeviceGameState } = require('../models');
const storage = require('../services/storageService');
const { commitVersion, setBase, publicVersion } = require('../services/versionService');
const { findGame } = require('./gameController');
const { HttpError } = require('../middleware/errors');

async function createUpload(req, res) {
  const game = await findGame(req.userId, req.params.gameId);
  const storageKey = storage.newKey(req.userId, game.id);
  const { url, expiresAt } = storage.uploadUrl(storageKey);
  res.status(201).json({ storageKey, uploadUrl: url, method: 'PUT', expiresAt });
}

async function create(req, res) {
  const result = await commitVersion({
    userId: req.userId,
    device: req.device,
    gameId: req.params.gameId,
    ...req.body,
  });
  res.status(result.created ? 201 : 200).json({ version: publicVersion(result.version), created: result.created });
}

async function list(req, res) {
  const game = await findGame(req.userId, req.params.gameId);
  const versions = await SaveVersion.findAll({
    where: { gameId: game.id },
    order: [['number', 'DESC']],
    limit: Math.min(Number(req.query.limit) || 50, 200),
  });
  res.json({ versions: versions.map((v) => ({ ...publicVersion(v), current: v.id === game.headVersionId })) });
}

async function download(req, res) {
  const game = await findGame(req.userId, req.params.gameId);
  const version = await SaveVersion.findOne({ where: { id: req.params.versionId, gameId: game.id } }).catch(() => null);
  if (!version) throw new HttpError(404, 'Version not found');
  const { url, expiresAt } = storage.downloadUrl(version.storageKey);
  res.json({ version: publicVersion(version), downloadUrl: url, expiresAt });
}

// After downloading and restoring a version, the device tells the server
// "my base is now this version". Used for "cloud is newer", for
// "keep the other device's save" in a conflict, and for Restore.
async function setDeviceBase(req, res) {
  const game = await findGame(req.userId, req.params.gameId);
  const version = await SaveVersion.findOne({ where: { id: req.body.versionId, gameId: game.id } });
  if (!version) throw new HttpError(404, 'Version not found');
  await setBase(req.device.id, game.id, version.id);
  const state = await DeviceGameState.findOne({ where: { deviceId: req.device.id, gameId: game.id } });
  res.json({ baseVersionId: state.baseVersionId });
}

module.exports = { createUpload, create, list, download, setDeviceBase };
