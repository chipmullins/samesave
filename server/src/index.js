// Starts the server: connect to Postgres, then listen for requests.
const app = require('./app');
const config = require('./config');
const { sequelize } = require('./models');

(async () => {
  await sequelize.authenticate();
  app.listen(config.port, () => {
    console.log(`SameSave API running at ${config.publicUrl}/api`);
  });
})().catch((err) => {
  console.error('Could not start the server:', err.message);
  process.exit(1);
});
