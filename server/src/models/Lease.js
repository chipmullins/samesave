// "Desktop is playing this game right now." At most one row per game.
// It expires on its own if the device stops sending heartbeats (crash, power cut).
const { DataTypes } = require('sequelize');
const sequelize = require('../db');

const Lease = sequelize.define('Lease', {
  gameId: { type: DataTypes.UUID, primaryKey: true },
  deviceId: { type: DataTypes.UUID, allowNull: false },
  expiresAt: { type: DataTypes.DATE, allowNull: false },
}, { tableName: 'leases', underscored: true });

module.exports = Lease;
