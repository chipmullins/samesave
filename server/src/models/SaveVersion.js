// One snapshot of a game's whole save folder, stored as a zip.
// Versions form a chain like git commits: each points at its parent.
const { DataTypes } = require('sequelize');
const sequelize = require('../db');

const SaveVersion = sequelize.define('SaveVersion', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  number: { type: DataTypes.INTEGER, allowNull: false }, // shown as "Version 42"
  parentId: { type: DataTypes.UUID }, // the version this one was based on
  deviceId: { type: DataTypes.UUID, allowNull: true }, // who uploaded it (null once that device is removed)
  contentHash: { type: DataTypes.STRING(64), allowNull: false }, // sha256 of the folder contents
  storageKey: { type: DataTypes.STRING, allowNull: false }, // where the zip lives
  sizeBytes: { type: DataTypes.BIGINT, allowNull: false },
  // True when uploaded to settle a conflict, so history can say "kept this PC's save".
  resolvedConflict: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
}, {
  tableName: 'save_versions',
  underscored: true,
  updatedAt: false, // versions never change after they're written
  indexes: [{ unique: true, fields: ['game_id', 'number'] }],
});

module.exports = SaveVersion;
