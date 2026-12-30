const { Router } = require('express');
const apiRoutes = require('./api.routes');
const pagesRoutes = require('./pages.routes');

const router = Router();

router.use('/api', apiRoutes);
router.use('/', pagesRoutes);

module.exports = router;
