const express = require('express');
const storage = require('../controllers/storageController');
const config = require('../config');

const router = express.Router();

// express.raw reads the uploaded zip as a Buffer (no JSON parsing).
router.put('/object', express.raw({ type: () => true, limit: config.maxUploadBytes }), storage.put);
router.get('/object', storage.get);

module.exports = router;
