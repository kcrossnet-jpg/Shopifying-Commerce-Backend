const crypto = require('crypto');
const { HttpError } = require('../utils/httpError');

const RAZORPAY_API = 'https://api.razorpay.com/v1';

function safeEqual(a, b) {
  const ba = Buffer.from(a || '');
  const bb = Buffer.from(b || '');
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

/** Creates a Razorpay order. amountPaise is the amount in paise (INR x 100). */
async function createRazorpayOrder({ amountPaise, receipt }) {
  const auth = Buffer.from(
    `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`
  ).toString('base64');

  let res;
  try {
    res = await fetch(`${RAZORPAY_API}/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Basic ${auth}`,
      },
      body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt }),
    });
  } catch (err) {
    console.error('Razorpay request failed:', err.message);
    throw new HttpError(502, 'Payment provider is unavailable, please try again');
  }

  if (!res.ok) {
    console.error('Razorpay order creation failed:', res.status, await res.text());
    throw new HttpError(502, 'Payment provider is unavailable, please try again');
  }
  return res.json();
}

/** Verifies the signature Razorpay Checkout returns to the browser after payment. */
function verifyPaymentSignature({ orderId, paymentId, signature }) {
  const expected = crypto
    .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
  return safeEqual(expected, signature);
}

/** Verifies the X-Razorpay-Signature header on webhook requests. rawBody must be the unparsed bytes. */
function verifyWebhookSignature(rawBody, signature) {
  const expected = crypto
    .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET)
    .update(rawBody)
    .digest('hex');
  return safeEqual(expected, signature);
}

module.exports = { createRazorpayOrder, verifyPaymentSignature, verifyWebhookSignature };
