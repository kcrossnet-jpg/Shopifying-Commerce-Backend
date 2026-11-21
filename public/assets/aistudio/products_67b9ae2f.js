const express = require('express');
const { z } = require('zod');
const { query, withTransaction } = require('../../config/db');
const { validate } = require('../../middleware/validate');
const { HttpError, parseId } = require('../../utils/httpError');

const router = express.Router();

const slug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9-]+$/, 'Use lowercase letters, numbers and hyphens only')
  .max(200);

const productBody = z.object({
  sku: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(200),
  slug,
  description: z.string().max(5000).default(''),
  pricePaise: z.number().int().min(0),
  categoryId: z.number().int().positive().nullable().optional(),
  isActive: z.boolean().default(true),
  initialStock: z.number().int().min(0).default(0),
  reorderLevel: z.number().int().min(0).default(5),
});

const productPatch = productBody
  .omit({ initialStock: true, reorderLevel: true })
  .partial();

const PATCHABLE_COLUMNS = {
  sku: 'sku',
  name: 'name',
  slug: 'slug',
  description: 'description',
  pricePaise: 'price_paise',
  categoryId: 'category_id',
  isActive: 'is_active',
};

// ----- Products -----

router.get('/products', async (req, res) => {
  const { rows } = await query(
    `SELECT p.*, c.name AS category_name, COALESCE(i.quantity, 0) AS stock,
            COALESCE(i.reorder_level, 0) AS reorder_level
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN inventory i ON i.product_id = p.id
      ORDER BY p.id DESC`
  );
  res.json(rows);
});

router.post('/products', validate(productBody), async (req, res) => {
  const b = req.validated.body;

  const product = await withTransaction(async (client) => {
    const {
      rows: [p],
    } = await client.query(
      `INSERT INTO products (sku, name, slug, description, price_paise, category_id, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [b.sku, b.name, b.slug, b.description, b.pricePaise, b.categoryId ?? null, b.isActive]
    );
    await client.query(
      `INSERT INTO inventory (product_id, quantity, reorder_level) VALUES ($1, $2, $3)`,
      [p.id, b.initialStock, b.reorderLevel]
    );
    if (b.initialStock > 0) {
      await client.query(
        `INSERT INTO inventory_movements (product_id, change, reason) VALUES ($1, $2, 'initial')`,
        [p.id, b.initialStock]
      );
    }
    return p;
  });

  res.status(201).json(product);
});

router.patch('/products/:id', validate(productPatch), async (req, res) => {
  const id = parseId(req.params.id);
  const body = req.validated.body;

  const sets = [];
  const values = [];
  for (const [key, column] of Object.entries(PATCHABLE_COLUMNS)) {
    if (body[key] !== undefined) {
      values.push(body[key]);
      sets.push(`${column} = $${values.length}`);
    }
  }
  if (!sets.length) {
    throw new HttpError(400, 'Nothing to update');
  }

  values.push(id);
  const {
    rows: [product],
  } = await query(
    `UPDATE products SET ${sets.join(', ')}, updated_at = now()
      WHERE id = $${values.length} RETURNING *`,
    values
  );
  if (!product) {
    throw new HttpError(404, 'Product not found');
  }
  res.json(product);
});

// Soft delete: hides the product from the website but keeps order history intact.
router.delete('/products/:id', async (req, res) => {
  const id = parseId(req.params.id);
  const { rowCount } = await query(
    `UPDATE products SET is_active = false, updated_at = now() WHERE id = $1`,
    [id]
  );
  if (!rowCount) {
    throw new HttpError(404, 'Product not found');
  }
  res.status(204).end();
});

// ----- Categories -----

router.get('/categories', async (req, res) => {
  const { rows } = await query('SELECT id, name, slug FROM categories ORDER BY name');
  res.json(rows);
});

const categoryBody = z.object({
  name: z.string().trim().min(1).max(100),
  slug,
});

router.post('/categories', validate(categoryBody), async (req, res) => {
  const { name, slug: categorySlug } = req.validated.body;
  const {
    rows: [category],
  } = await query(
    'INSERT INTO categories (name, slug) VALUES ($1, $2) RETURNING id, name, slug',
    [name, categorySlug]
  );
  res.status(201).json(category);
});

module.exports = router;
