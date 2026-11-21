const crypto = require('crypto');
const { withTransaction } = require('../config/db');
const { HttpError } = require('../utils/httpError');
const { createRazorpayOrder } = require('./razorpay');

const ALLOWED_TRANSITIONS = {
  pending_payment: ['cancelled'],
  paid: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
};

function newOrderNumber() {
  const stamp = Date.now().toString(36).toUpperCase();
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `ORD-${stamp}-${rand}`;
}

/**
 * Creates an order from cart items. Prices are read from the database
 * (never trusted from the client). Stock is reserved in the same transaction;
 * if anything fails, including the Razorpay call, everything is rolled back.
 */
async function createOrder({ customerId, items, shippingAddress }) {
  // Merge duplicate product lines, e.g. the same product listed twice.
  const qtyByProduct = new Map();
  for (const item of items) {
    qtyByProduct.set(item.productId, (qtyByProduct.get(item.productId) || 0) + item.quantity);
  }
  const productIds = [...qtyByProduct.keys()].sort((a, b) => a - b);
  const orderNumber = newOrderNumber();

  return withTransaction(async (client) => {
    // Lock inventory rows in a fixed order to avoid deadlocks between concurrent checkouts.
    const { rows: products } = await client.query(
      `SELECT p.id, p.sku, p.name, p.price_paise, p.is_active, i.quantity
         FROM products p
         JOIN inventory i ON i.product_id = p.id
        WHERE p.id = ANY($1::int[])
        ORDER BY p.id
          FOR UPDATE OF i`,
      [productIds]
    );

    if (products.length !== productIds.length) {
      throw new HttpError(400, 'One or more products were not found');
    }

    const unavailable = products.filter((p) => !p.is_active).map((p) => p.sku);
    if (unavailable.length) {
      throw new HttpError(400, 'Some products are no longer available', unavailable);
    }

    const shortages = products
      .filter((p) => p.quantity < qtyByProduct.get(p.id))
      .map((p) => ({ sku: p.sku, available: p.quantity, requested: qtyByProduct.get(p.id) }));
    if (shortages.length) {
      throw new HttpError(409, 'Not enough stock for some items', shortages);
    }

    const lines = products.map((p) => {
      const quantity = qtyByProduct.get(p.id);
      return {
        productId: p.id,
        sku: p.sku,
        name: p.name,
        unitPrice: p.price_paise,
        quantity,
        lineTotal: p.price_paise * quantity,
      };
    });
    const totalPaise = lines.reduce((sum, l) => sum + l.lineTotal, 0);

    // Reserve stock.
    for (const line of lines) {
      await client.query(
        `UPDATE inventory SET quantity = quantity - $2, updated_at = now() WHERE product_id = $1`,
        [line.productId, line.quantity]
      );
      await client.query(
        `INSERT INTO inventory_movements (product_id, change, reason, reference)
         VALUES ($1, $2, 'sale', $3)`,
        [line.productId, -line.quantity, orderNumber]
      );
    }

    // Create the payment order with Razorpay (amount in paise).
    const rzpOrder = await createRazorpayOrder({ amountPaise: totalPaise, receipt: orderNumber });

    const {
      rows: [order],
    } = await client.query(
      `INSERT INTO orders
         (order_number, customer_id, subtotal_paise, total_paise, shipping_address, razorpay_order_id)
       VALUES ($1, $2, $3, $3, $4, $5)
       RETURNING *`,
      [orderNumber, customerId, totalPaise, JSON.stringify(shippingAddress), rzpOrder.id]
    );

    for (const line of lines) {
      await client.query(
        `INSERT INTO order_items
           (order_id, product_id, sku, name, unit_price_paise, quantity, line_total_paise)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [order.id, line.productId, line.sku, line.name, line.unitPrice, line.quantity, line.lineTotal]
      );
    }

    return {
      orderNumber,
      amountPaise: totalPaise,
      razorpayOrderId: rzpOrder.id,
    };
  });
}

/**
 * Marks an order as paid after a successful payment. Safe to call more than
 * once for the same payment (webhook and browser verification can both arrive).
 */
async function markPaid({ razorpayOrderId, paymentId, amountPaise, status = 'captured', raw }) {
  return withTransaction(async (client) => {
    const {
      rows: [order],
    } = await client.query(
      `SELECT id, status, total_paise, order_number FROM orders
        WHERE razorpay_order_id = $1 FOR UPDATE`,
      [razorpayOrderId]
    );
    if (!order) {
      throw new HttpError(404, 'Unknown order');
    }

    const amountMismatch = amountPaise != null && amountPaise !== order.total_paise;

    await client.query(
      `INSERT INTO payments (order_id, provider_payment_id, amount_paise, status, raw)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (provider_payment_id) DO NOTHING`,
      [
        order.id,
        paymentId,
        amountPaise ?? order.total_paise,
        amountMismatch ? 'amount_mismatch' : status,
        raw ? JSON.stringify(raw) : null,
      ]
    );

    if (order.status === 'cancelled') {
      // Stock was already released when the order was cancelled. This needs a manual refund.
      console.warn(`Payment ${paymentId} captured for cancelled order ${order.order_number}; refund required`);
    } else if (!amountMismatch && order.status === 'pending_payment') {
      await client.query(
        `UPDATE orders SET status = 'paid', updated_at = now() WHERE id = $1`,
        [order.id]
      );
    } else if (amountMismatch) {
      console.error(`Amount mismatch on order ${order.order_number}; not marked paid`);
    }

    const {
      rows: [updated],
    } = await client.query(`SELECT * FROM orders WHERE id = $1`, [order.id]);
    return updated;
  });
}

/** Restores stock for every item in an order. Must run inside a transaction. */
async function restoreStock(client, orderId, orderNumber) {
  const { rows: items } = await client.query(
    `SELECT product_id, quantity FROM order_items
      WHERE order_id = $1 AND product_id IS NOT NULL`,
    [orderId]
  );
  for (const item of items) {
    await client.query(
      `UPDATE inventory SET quantity = quantity + $2, updated_at = now() WHERE product_id = $1`,
      [item.product_id, item.quantity]
    );
    await client.query(
      `INSERT INTO inventory_movements (product_id, change, reason, reference)
       VALUES ($1, $2, 'order_cancelled', $3)`,
      [item.product_id, item.quantity, orderNumber]
    );
  }
}

/** Moves an order to a new status, enforcing allowed transitions. */
async function setStatus(orderId, nextStatus) {
  return withTransaction(async (client) => {
    const {
      rows: [order],
    } = await client.query(
      `SELECT id, status, order_number FROM orders WHERE id = $1 FOR UPDATE`,
      [orderId]
    );
    if (!order) {
      throw new HttpError(404, 'Order not found');
    }
    if (!ALLOWED_TRANSITIONS[order.status].includes(nextStatus)) {
      throw new HttpError(409, `Cannot change status from ${order.status} to ${nextStatus}`);
    }

    if (nextStatus === 'cancelled') {
      await restoreStock(client, order.id, order.order_number);
    }

    const {
      rows: [updated],
    } = await client.query(
      `UPDATE orders SET status = $2, updated_at = now() WHERE id = $1 RETURNING *`,
      [order.id, nextStatus]
    );
    return { ...updated, previousStatus: order.status };
  });
}

module.exports = { createOrder, markPaid, setStatus };
