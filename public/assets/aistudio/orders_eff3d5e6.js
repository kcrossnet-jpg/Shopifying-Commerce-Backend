const express = require('express');
const { z } = require('zod');
const { query } = require('../../config/db');
const { validate } = require('../../middleware/validate');
const { HttpError, parseId } = require('../../utils/httpError');
const { setStatus } = require('../../services/orders');

const router = express.Router();

const listQuery = z.object({
  status: z
    .enum(['pending_payment', 'paid', 'shipped', 'delivered', 'cancelled'])
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

router.get('/', validate(listQuery, 'query'), async (req, res) => {
  const { status, page, limit } = req.validated.query;
  const { rows } = await query(
    `SELECT o.id, o.order_number, o.status, o.total_paise, o.created_at,
            c.name AS customer_name, c.email AS customer_email,
            COUNT(*) OVER() AS total
       FROM orders o JOIN customers c ON c.id = o.customer_id
      WHERE ($1::text IS NULL OR o.status = $1)
      ORDER BY o.created_at DESC
      LIMIT $2 OFFSET $3`,
    [status ?? null, limit, (page - 1) * limit]
  );
  res.json({
    page,
    limit,
    total: rows[0] ? Number(rows[0].total) : 0,
    items: rows.map(({ total, ...o }) => o),
  });
});

router.get('/:id', async (req, res) => {
  const id = parseId(req.params.id);
  const {
    rows: [order],
  } = await query(
    `SELECT o.*, c.name AS customer_name, c.email AS customer_email, c.phone AS customer_phone
       FROM orders o JOIN customers c ON c.id = o.customer_id
      WHERE o.id = $1`,
    [id]
  );
  if (!order) {
    throw new HttpError(404, 'Order not found');
  }

  const { rows: items } = await query(
    `SELECT product_id, sku, name, unit_price_paise, quantity, line_total_paise
       FROM order_items WHERE order_id = $1`,
    [id]
  );
  const { rows: payments } = await query(
    `SELECT provider, provider_payment_id, amount_paise, status, created_at
       FROM payments WHERE order_id = $1 ORDER BY created_at`,
    [id]
  );

  res.json({ ...order, items, payments });
});

const statusBody = z.object({
  status: z.enum(['shipped', 'delivered', 'cancelled']),
});

// Ship, deliver, or cancel an order. Cancelling restores stock.
// Refunds for paid orders are not automatic; issue them in the Razorpay dashboard.
router.patch('/:id/status', validate(statusBody), async (req, res) => {
  const id = parseId(req.params.id);
  const updated = await setStatus(id, req.validated.body.status);

  res.json({
    ...updated,
    refundRequired: updated.status === 'cancelled' && updated.previousStatus === 'paid',
  });
});

module.exports = router;
