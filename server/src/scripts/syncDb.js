// Creates or updates the tables to match the models.
// Fine while developing; before real users, switch to sequelize-cli migrations
// so schema changes are written down and repeatable.
const { sequelize } = require('../models');

(async () => {
  await sequelize.sync({ alter: true });
  console.log('Database tables are up to date.');
  await sequelize.close();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
