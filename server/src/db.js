// One shared Sequelize connection for the whole app.
const { Sequelize } = require('sequelize');
const config = require('./config');

const sequelize = new Sequelize(config.databaseUrl, {
  dialect: 'postgres',
  logging: false, // set to console.log to see every SQL query Sequelize runs
});

module.exports = sequelize;
