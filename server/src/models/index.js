// Loads every model and wires up how they relate to each other.
// Always import models from here (require('../models')), so the
// relationships are set up before anything uses them.
const sequelize = require('../db');
const User = require('./User');
const Device = require('./Device');
const Game = require('./Game');
const SaveVersion = require('./SaveVersion');
const DeviceGameState = require('./DeviceGameState');
const Lease = require('./Lease');

// onDelete CASCADE: deleting a user removes their devices, games and versions too.
User.hasMany(Device, { foreignKey: { name: 'userId', allowNull: false }, onDelete: 'CASCADE' });
Device.belongsTo(User, { foreignKey: 'userId' });

User.hasMany(Game, { foreignKey: { name: 'userId', allowNull: false }, onDelete: 'CASCADE' });
Game.belongsTo(User, { foreignKey: 'userId' });

Game.hasMany(SaveVersion, { as: 'versions', foreignKey: { name: 'gameId', allowNull: false }, onDelete: 'CASCADE' });
SaveVersion.belongsTo(Game, { foreignKey: 'gameId' });
// If a device is removed, its versions stay in history ("Removed device").
SaveVersion.belongsTo(Device, { foreignKey: { name: 'deviceId', allowNull: true }, onDelete: 'SET NULL' });
// constraints: false avoids a circular foreign key (games -> versions -> games).
Game.belongsTo(SaveVersion, { as: 'head', foreignKey: 'headVersionId', constraints: false });

DeviceGameState.belongsTo(Device, { foreignKey: 'deviceId', onDelete: 'CASCADE' });
DeviceGameState.belongsTo(Game, { foreignKey: 'gameId', onDelete: 'CASCADE' });

Lease.belongsTo(Game, { foreignKey: 'gameId', onDelete: 'CASCADE' });
Lease.belongsTo(Device, { foreignKey: 'deviceId', onDelete: 'CASCADE' });

module.exports = { sequelize, User, Device, Game, SaveVersion, DeviceGameState, Lease };
