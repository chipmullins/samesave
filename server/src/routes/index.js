// Every URL the API answers, in one place.
const { Router } = require('express');

const router = Router();

router.get('/health', (req, res) => res.json({ ok: true }));
router.use('/auth', require('./authRoutes'));
router.use('/devices', require('./deviceRoutes'));
router.use('/games', require('./gameRoutes'));

module.exports = router;
