// requireUser: the request must carry a valid token
//   (header "Authorization: Bearer <token>"). Sets req.userId.
//
// There are two kinds of token:
//   - Account token { sub }: what signing in gives you. The website uses it,
//     and the desktop app uses it once, to register its PC.
//   - Device token { sub, did }: what the desktop app keeps. It belongs to ONE
//     PC, so removing that PC (from any other device or the website) makes the
//     token stop working on its very next request. That's "sign out remotely".
//     Sets req.tokenDeviceId.
// requireDevice: the request must also say which of the user's devices is
//   calling (header "X-Device-Id"). Sets req.device. Sync actions need this,
//   because "who uploaded" and "what was this device's base" depend on it.
const jwt = require('jsonwebtoken');
const config = require('../config');
const { Device } = require('../models');
const { HttpError } = require('./errors');

const SIGNED_OUT = 'This device was signed out';

async function requireUser(req, res, next) {
  const header = req.get('authorization') || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) throw new HttpError(401, 'Sign in first');
  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret);
  } catch {
    throw new HttpError(401, 'Session expired, sign in again');
  }
  req.userId = payload.sub;
  if (payload.did) {
    // A device token is only good while its device still exists.
    const device = await Device.findOne({ where: { id: payload.did, userId: payload.sub } }).catch(() => null);
    if (!device) throw new HttpError(401, SIGNED_OUT);
    req.tokenDeviceId = device.id;
  }
  next();
}

// Only an account token may register a PC or hand out a device token.
// (A device token is limited to the PC it belongs to.)
function requireAccountToken(req, res, next) {
  if (req.tokenDeviceId) throw new HttpError(403, 'Sign in again to do this');
  next();
}

async function requireDevice(req, res, next) {
  const deviceId = req.get('x-device-id');
  if (!deviceId) throw new HttpError(400, 'X-Device-Id header is required');
  // A device token can only act as its own device.
  if (req.tokenDeviceId && req.tokenDeviceId !== deviceId) throw new HttpError(403, 'Unknown device');
  // Checking userId too stops someone from acting as another user's device.
  const device = await Device.findOne({ where: { id: deviceId, userId: req.userId } }).catch(() => null);
  if (!device) throw new HttpError(403, 'Unknown device');
  device.lastSeenAt = new Date();
  await device.save();
  req.device = device;
  next();
}

module.exports = { requireUser, requireDevice, requireAccountToken, SIGNED_OUT };
