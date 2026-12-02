// Sign up and sign in. Passwords are hashed with bcrypt and never stored as typed.
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const config = require('../config');
const { User } = require('../models');
const { HttpError } = require('../middleware/errors');

function tokenFor(user) {
  // "sub" (subject) is the standard JWT field for "who this token belongs to".
  return jwt.sign({ sub: user.id }, config.jwtSecret, { expiresIn: '30d' });
}

// A token for one PC. It doesn't expire on a timer: a tray app that signed
// you out every 30 days would be annoying, and this one can be revoked any
// time by removing the device.
function deviceTokenFor(userId, deviceId) {
  return jwt.sign({ sub: userId, did: deviceId }, config.jwtSecret);
}

async function register(req, res) {
  const { email, password } = req.body;
  const existing = await User.findOne({ where: { email } });
  if (existing) throw new HttpError(409, 'An account with that email already exists');
  const user = await User.create({ email, passwordHash: await bcrypt.hash(password, 12) });
  res.status(201).json({ token: tokenFor(user), user: { id: user.id, email: user.email } });
}

async function login(req, res) {
  const { email, password } = req.body;
  const user = await User.findOne({ where: { email } });
  // Same message either way, so nobody can test which emails have accounts.
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    throw new HttpError(401, 'Wrong email or password');
  }
  res.json({ token: tokenFor(user), user: { id: user.id, email: user.email } });
}

module.exports = { register, login, deviceTokenFor };
