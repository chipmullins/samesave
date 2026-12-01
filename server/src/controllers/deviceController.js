// Each computer registers itself once and keeps the returned id.
// It sends that id in the X-Device-Id header from then on.
const { Device } = require('../models');
const { HttpError } = require('../middleware/errors');

function show(device) {
  return { id: device.id, name: device.name, platform: device.platform, lastSeenAt: device.lastSeenAt };
}

async function list(req, res) {
  const devices = await Device.findAll({ where: { userId: req.userId }, order: [['createdAt', 'ASC']] });
  res.json({ devices: devices.map(show) });
}

async function create(req, res) {
  const device = await Device.create({ ...req.body, userId: req.userId, lastSeenAt: new Date() });
  res.status(201).json({ device: show(device) });
}

async function rename(req, res) {
  const device = await Device.findOne({ where: { id: req.params.deviceId, userId: req.userId } });
  if (!device) throw new HttpError(404, 'Device not found');
  device.name = req.body.name;
  await device.save();
  res.json({ device: show(device) });
}

async function remove(req, res) {
  const count = await Device.destroy({ where: { id: req.params.deviceId, userId: req.userId } });
  if (!count) throw new HttpError(404, 'Device not found');
  res.status(204).end();
}

module.exports = { list, create, rename, remove };
