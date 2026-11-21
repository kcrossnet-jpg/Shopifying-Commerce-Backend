// Razorpay webhooks. Mounted BEFORE express.json() so the raw body is available for signature checks.
const express = require('express');
const { verifyWebhookSignature } = require('../services/razorpay');
const { markPaid } = require('../services/orders');

const router = express.Router();

router.post(
  '/razorpay',
  express.raw({ type: 'application/json', limit: '512kb' }),
  async (req, res) => {
    const signature = req.get('X-Razorpay-Signature');
    if (!verifyWebhookSignature(req.body, signature)) {
      return res.status(400).json({ error: 'Invalid signature' });
    }

    const event = JSON.parse(req.body.toString('utf8'));

    if (event.event === 'payment.captured' || event.event === 'order.paid') {
      const payment = event.payload.payment.entity;
      await markPaid({
        razorpayOrderId: payment.order_id,
        paymentId: payment.id,
        amountPaise: payment.amount,
        status: payment.status,
        raw: event,
      });
    }

    // Always answer 200 for valid events we don't handle, so Razorpay doesn't retry them.
    res.json({ received: true });
  }
);

module.exports = router;
