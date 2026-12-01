// A computer (or Steam Deck) the user has signed in on.
const { DataTypes } = require('sequelize');
const sequelize = require('../db');

const Device = sequelize.define('Device', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  name: { type: DataTypes.STRING, allowNull: false },
  platform: { type: DataTypes.ENUM('windows', 'macos', 'linux'), allowNull: false },
  lastSeenAt: { type: DataTypes.DATE },
}, { tableName: 'devices', underscored: true });

module.exports = Device;
