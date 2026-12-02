const { Router } = require('express');
const devices = require('../controllers/deviceController');
const { requireUser, requireAccountToken } = require('../middleware/auth');
const validate = require('../middleware/validate');
const schemas = require('../validators/schemas');

const router = Router();
router.use(requireUser); // every device route needs a signed-in user

router.get('/', devices.list);
router.post('/', requireAccountToken, validate(schemas.newDevice), devices.create);
router.post('/:deviceId/token', requireAccountToken, devices.token);
router.patch('/:deviceId', validate(schemas.renameDevice), devices.rename);
router.delete('/:deviceId', devices.remove);

module.exports = router;
