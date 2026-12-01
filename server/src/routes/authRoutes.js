const { Router } = require('express');
const auth = require('../controllers/authController');
const validate = require('../middleware/validate');
const schemas = require('../validators/schemas');

const router = Router();

router.post('/register', validate(schemas.credentials), auth.register);
router.post('/login', validate(schemas.credentials), auth.login);

module.exports = router;
