// Public product catalog. No login required. Exposes in_stock, not exact quantities.
const express = require('express');
const { z } = require('zod');
const { query } = require('../config/db');
const { validate } = require('../middleware/validate');
const { HttpError } = require('../utils/httpError');

const router = express.Router();

const PRODUCT_COLUMNS = `
  p.id, p.sku, p.name, p.slug, p.description, p.price_paise,
  c.slug AS category, (COALESCE(i.quantity, 0) > 0) AS in_stock`;

const PRODUCT_JOINS = `
  LEFT JOIN categories c ON c.id = p.category_id
  LEFT JOIN inventory i ON i.product_id = p.id`;

router.get('/categories', async (req, res) => {
  const { rows } = await query('SELECT id, name, slug FROM categories ORDER BY name');
  res.json(rows);
});

const listQuery = z.object({
  category: z.string().max(100).optional(),
  q: z.string().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

router.get('/products', validate(listQuery, 'query'), async (req, res) => {
  const { category, q, page, limit } = req.validated.query;
  const { rows } = await query(
    `SELECT ${PRODUCT_COLUMNS}, COUNT(*) OVER() AS total
       FROM products p ${PRODUCT_JOINS}
      WHERE p.is_active
        AND ($1::text IS NULL OR c.slug = $1)
        AND ($2::text IS NULL OR p.name ILIKE '%' || $2 || '%')
      ORDER BY p.id DESC
      LIMIT $3 OFFSET $4`,
    [category ?? null, q ?? null, limit, (page - 1) * limit]
  );

  res.json({
    page,
    limit,
    total: rows[0] ? Number(rows[0].total) : 0,
    items: rows.map(({ total, ...product }) => product),
  });
});

router.get('/products/:slug', async (req, res) => {
  const {
    rows: [product],
  } = await query(
    `SELECT ${PRODUCT_COLUMNS} FROM products p ${PRODUCT_JOINS}
      WHERE p.slug = $1 AND p.is_active`,
    [req.params.slug]
  );
  if (!product) {
    throw new HttpError(404, 'Product not found');
  }
  res.json(product);
});

module.exports = router;
