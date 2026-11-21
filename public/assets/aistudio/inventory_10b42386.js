const express = require('express');
const { z } = require('zod');
const { query, withTransaction } = require('../../config/db');
const { validate } = require('../../middleware/validate');
const { HttpError, parseId } = require('../../utils/httpError');

const router = express.Router();

// List stock levels. Pass ?lowStock=true to see only items at or below their reorder level.
router.get('/', async (req, res) => {
  const lowOnly = req.query.lowStock === 'true';
  const { rows } = await query(
    `SELECT p.id AS product_id, p.sku, p.name, i.quantity, i.reorder_level,
            (i.quantity <= i.reorder_level) AS low_stock, i.updated_at
       FROM inventory i
       JOIN products p ON p.id = i.product_id
      WHERE NOT $1::boolean OR i.quantity <= i.reorder_level
      ORDER BY i.quantity ASC, p.id`,
    [lowOnly]
  );
  res.json(rows);
});

const adjustBody = z.object({
  change: z
    .number()
    .int()
    .refine((n) => n !== 0, 'Change must not be zero'),
  reason: z.string().trim().min(1).max(200),
});

// Manual stock adjustment (restock, damage, count correction). Logged in movements.
router.post('/:productId/adjust', validate(adjustBody), async (req, res) => {
  const productId = parseId(req.params.productId);
  const { change, reason } = req.validated.body;

  const inv = await withTransaction(async (client) => {
    const {
      rows: [row],
    } = await client.query(
      `UPDATE inventory SET quantity = quantity + $2, updated_at = now()
        WHERE product_id = $1 AND quantity + $2 >= 0
        RETURNING quantity, reorder_level`,
      [productId, change]
    );
    if (!row) {
      throw new HttpError(409, 'Adjustment would make stock negative, or product has no inventory record');
    }
    await client.query(
      `INSERT INTO inventory_movements (product_id, change, reason) VALUES ($1, $2, $3)`,
      [productId, change, reason]
    );
    return row;
  });

  res.json({ productId, quantity: inv.quantity, reorderLevel: inv.reorder_level });
});

const reorderBody = z.object({ reorderLevel: z.number().int().min(0) });

router.patch('/:productId', validate(reorderBody), async (req, res) => {
  const productId = parseId(req.params.productId);
  const {
    rows: [row],
  } = await query(
    `UPDATE inventory SET reorder_level = $2, updated_at = now()
      WHERE product_id = $1 RETURNING product_id, quantity, reorder_level`,
    [productId, req.validated.body.reorderLevel]
  );
  if (!row) {
    throw new HttpError(404, 'Inventory record not found');
  }
  res.json(row);
});

// Stock movement history for one product.
router.get('/:productId/movements', async (req, res) => {
  const productId = parseId(req.params.productId);
  const { rows } = await query(
    `SELECT id, change, reason, reference, created_at
       FROM inventory_movements WHERE product_id = $1
      ORDER BY created_at DESC, id DESC LIMIT 200`,
    [productId]
  );
  res.json(rows);
});

module.exports = router;
