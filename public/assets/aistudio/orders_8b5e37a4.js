// Customer-facing checkout and order history. Requires a customer login.
const express = require('express');
const { z } = require('zod');
const { query } = require('../config/db');
const { validate } = require('../middleware/validate');
const { requireCustomer } = require('../middleware/auth');
const { HttpError } = require('../utils/httpError');
const { createOrder, markPaid } = require('../services/orders');
const { verifyPaymentSignature } = require('../services/razorpay');

const router = express.Router();
router.use(requireCustomer);

const addressSchema = z.object({
  name: z.string().trim().min(1).max(100),
  phone: z.string().trim().regex(/^\+?\d{10,15}$/, 'Invalid phone number'),
  line1: z.string().trim().min(3).max(200),
  line2: z.string().trim().max(200).optional(),
  city: z.string().trim().min(1).max(100),
  state: z.string().trim().min(2).max(100),
  pincode: z.string().trim().regex(/^\d{6}$/, 'Pincode must be 6 digits'),
});

const checkoutBody = z.object({
  items: z
    .array(
      z.object({
        productId: z.number().int().positive(),
        quantity: z.number().int().min(1).max(99),
      })
    )
    .min(1)
    .max(50),
  shippingAddress: addressSchema,
});

// Place an order. Returns what the website needs to open Razorpay Checkout.
router.post('/', validate(checkoutBody), async (req, res) => {
  const { items, shippingAddress } = req.validated.body;
  const result = await createOrder({
    customerId: Number(req.auth.sub),
    items,
    shippingAddress,
  });

  res.status(201).json({
    ...result,
    currency: 'INR',
    keyId: process.env.RAZORPAY_KEY_ID,
  });
});

const verifyBody = z.object({
  razorpay_order_id: z.string().min(1),
  razorpay_payment_id: z.string().min(1),
  razorpay_signature: z.string().min(1),
});

// Called by the website after Razorpay Checkout succeeds. The webhook is the source of truth; this just gives an instant response.
router.post('/verify-payment', validate(verifyBody), async (req, res) => {
  const body = req.validated.body;

  if (
    !verifyPaymentSignature({
      orderId: body.razorpay_order_id,
      paymentId: body.razorpay_payment_id,
      signature: body.razorpay_signature,
    })
  ) {
    throw new HttpError(400, 'Invalid payment signature');
  }

  const {
    rows: [owned],
  } = await query('SELECT customer_id FROM orders WHERE razorpay_order_id = $1', [
    body.razorpay_order_id,
  ]);
  if (!owned || owned.customer_id !== Number(req.auth.sub)) {
    throw new HttpError(404, 'Order not found');
  }

  const order = await markPaid({
    razorpayOrderId: body.razorpay_order_id,
    paymentId: body.razorpay_payment_id,
    status: 'captured',
  });
  res.json({ orderNumber: order.order_number, status: order.status });
});

// Order history for the logged-in customer.
router.get('/', async (req, res) => {
  const { rows } = await query(
    `SELECT order_number, status, total_paise, created_at
       FROM orders WHERE customer_id = $1 ORDER BY created_at DESC`,
    [Number(req.auth.sub)]
  );
  res.json(rows);
});

// One order with its items.
router.get('/:orderNumber', async (req, res) => {
  const {
    rows: [order],
  } = await query(
    `SELECT order_number, status, subtotal_paise, total_paise, shipping_address, created_at
       FROM orders WHERE order_number = $1 AND customer_id = $2`,
    [req.params.orderNumber, Number(req.auth.sub)]
  );
  if (!order) {
    throw new HttpError(404, 'Order not found');
  }

  const { rows: items } = await query(
    `SELECT sku, name, unit_price_paise, quantity, line_total_paise
       FROM order_items WHERE order_id = (SELECT id FROM orders WHERE order_number = $1)`,
    [req.params.orderNumber]
  );
  res.json({ ...order, items });
});

module.exports = router;
