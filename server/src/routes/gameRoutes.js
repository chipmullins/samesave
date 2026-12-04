// Games, and everything that hangs off a game: versions, uploads, leases.
// Routes that act as a particular computer also run requireDevice.
const { Router } = require('express');
const games = require('../controllers/gameController');
const versions = require('../controllers/versionController');
const leases = require('../controllers/leaseController');
const { requireUser, requireDevice } = require('../middleware/auth');
const validate = require('../middleware/validate');
const schemas = require('../validators/schemas');

const router = Router();
router.use(requireUser);

// Library (used by the web dashboard too, so no device needed)
router.get('/', games.list);
router.post('/', validate(schemas.newGame), games.create);
router.patch('/:gameId', validate(schemas.updateGame), games.update);
router.delete('/:gameId', games.remove);
router.get('/:gameId/versions', versions.list);
router.get('/:gameId/versions/:versionId/download', versions.download);

// Sync (desktop app only)
router.get('/:gameId/sync-state', requireDevice, games.syncState);
router.post('/:gameId/uploads', requireDevice, versions.createUpload);
router.post('/:gameId/versions', requireDevice, validate(schemas.newVersion), versions.create);
router.put('/:gameId/base', requireDevice, validate(schemas.setBase), versions.setDeviceBase);

// "Playing on this device" lease
router.post('/:gameId/lease', requireDevice, validate(schemas.lease), leases.acquire);
router.put('/:gameId/lease', requireDevice, leases.heartbeat);
router.delete('/:gameId/lease', requireDevice, leases.release);

module.exports = router;
