// "This device last synced this game at version X" (its "base").
// Comparing a device's base with the game's head is how conflicts are found.
const { DataTypes } = require('sequelize');
const sequelize = require('../db');

const DeviceGameState = sequelize.define('DeviceGameState', {
  deviceId: { type: DataTypes.UUID, primaryKey: true },
  gameId: { type: DataTypes.UUID, primaryKey: true },
  baseVersionId: { type: DataTypes.UUID },
}, { tableName: 'device_game_states', underscored: true });

module.exports = DeviceGameState;
