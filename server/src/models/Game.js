// A game the user syncs. manifestKey links it to an entry in the save-path
// database (null for games added by hand or with "learn" mode).
const { DataTypes } = require('sequelize');
const sequelize = require('../db');

const Game = sequelize.define('Game', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  name: { type: DataTypes.STRING, allowNull: false },
  manifestKey: { type: DataTypes.STRING },
  // The newest version, or null before the first upload. Uploads lock this
  // row, so only one device can move the head at a time.
  headVersionId: { type: DataTypes.UUID },
  // "Stop syncing, keep cloud copies": the game and its history stay, but no
  // PC syncs it until it's added back. Null = active.
  archivedAt: { type: DataTypes.DATE },
}, { tableName: 'games', underscored: true });

module.exports = Game;
