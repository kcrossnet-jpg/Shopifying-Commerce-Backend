const express = require('express');
const { z } = require('zod');
const { query } = require('../../config/db');
const { validate } = require('../../middleware/validate');
const { parseId, HttpError } = require('../../utils/httpError');

const router = express.Router();

const listQuery = z.object({
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

router.get('/', validate(listQuery, 'query'), async (req, res) => {
  const { q, page, limit } = req.validated.query;
  const { rows } = await query(
    `SELECT c.id, c.name, c.email, c.phone, c.created_at,
            COUNT(o.id) AS order_count, COUNT(*) OVER() AS total
       FROM customers c
       LEFT JOIN orders o ON o.customer_id = c.id
      WHERE ($1::text IS NULL OR c.email ILIKE '%' || $1 || '%' OR c.name ILIKE '%' || $1 || '%')
      GROUP BY c.id
      ORDER BY c.created_at DESC
      LIMIT $2 OFFSET $3`,
    [q ?? null, limit, (page - 1) * limit]
  );
  res.json({
    page,
    limit,
    total: rows[0] ? Number(rows[0].total) : 0,
    items: rows.map(({ total, ...c }) => ({ ...c, order_count: Number(c.order_count) })),
  });
});

router.get('/:id', async (req, res) => {
  const id = parseId(req.params.id);
  const {
    rows: [customer],
  } = await query(
    'SELECT id, name, email, phone, created_at FROM customers WHERE id = $1',
    [id]
  );
  if (!customer) {
    throw new HttpError(404, 'Customer not found');
  }
  const { rows: orders } = await query(
    `SELECT order_number, status, total_paise, created_at
       FROM orders WHERE customer_id = $1 ORDER BY created_at DESC`,
    [id]
  );
  res.json({ ...customer, orders });
});

module.exports = router;
