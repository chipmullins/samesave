// Builds the Express app without starting it, so tests can use it directly.
const express = require('express');
const cors = require('cors');
const apiRoutes = require('./routes');
const storageRoutes = require('./routes/storageRoutes');
const { notFound, errorHandler } = require('./middleware/errors');

const app = express();

app.use(cors());
// Storage comes before the JSON parser: uploads are raw zip bytes.
app.use('/storage', storageRoutes);
app.use(express.json({ limit: '100kb' }));
app.use('/api', apiRoutes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
