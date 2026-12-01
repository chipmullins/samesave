// requireUser: the request must carry a valid login token
//   (header "Authorization: Bearer <token>"). Sets req.userId.
// requireDevice: the request must also say which of the user's devices is
//   calling (header "X-Device-Id"). Sets req.device. Sync actions need this,
//   because "who uploaded" and "what was this device's base" depend on it.
const jwt = require('jsonwebtoken');
const config = require('../config');
const { Device } = require('../models');
const { HttpError } = require('./errors');

function requireUser(req, res, next) {
  const header = req.get('authorization') || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) throw new HttpError(401, 'Sign in first');
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    req.userId = payload.sub;
  } catch {
    throw new HttpError(401, 'Session expired, sign in again');
  }
  next();
}

async function requireDevice(req, res, next) {
  const deviceId = req.get('x-device-id');
  if (!deviceId) throw new HttpError(400, 'X-Device-Id header is required');
  // Checking userId too stops someone from acting as another user's device.
  const device = await Device.findOne({ where: { id: deviceId, userId: req.userId } }).catch(() => null);
  if (!device) throw new HttpError(403, 'Unknown device');
  device.lastSeenAt = new Date();
  await device.save();
  req.device = device;
  next();
}

module.exports = { requireUser, requireDevice };
