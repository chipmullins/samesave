const leases = require('../services/leaseService');

async function acquire(req, res) {
  const lease = await leases.acquire({
    userId: req.userId,
    device: req.device,
    gameId: req.params.gameId,
    force: req.body.force,
  });
  res.json({ lease: { gameId: lease.gameId, deviceId: lease.deviceId, expiresAt: lease.expiresAt } });
}

async function heartbeat(req, res) {
  const lease = await leases.heartbeat({ device: req.device, gameId: req.params.gameId });
  res.json({ lease: { gameId: lease.gameId, deviceId: lease.deviceId, expiresAt: lease.expiresAt } });
}

async function release(req, res) {
  await leases.release({ device: req.device, gameId: req.params.gameId });
  res.status(204).end();
}

module.exports = { acquire, heartbeat, release };
