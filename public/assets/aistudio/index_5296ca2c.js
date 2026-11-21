// All routes under /api/admin. server.js applies requireAdmin before this router.
const express = require('express');
const productsRouter = require('./products');
const inventoryRouter = require('./inventory');
const ordersRouter = require('./orders');
const customersRouter = require('./customers');

const router = express.Router();

router.use(productsRouter);
router.use('/inventory', inventoryRouter);
router.use('/orders', ordersRouter);
router.use('/customers', customersRouter);

module.exports = router;
