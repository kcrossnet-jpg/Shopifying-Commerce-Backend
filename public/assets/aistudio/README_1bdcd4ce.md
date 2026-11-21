# Shop Backend

Backend for the website: product catalog, inventory, orders, customers, admin
login, and Razorpay payments. Node.js + Express 5 + PostgreSQL.

## Setup

1. Install PostgreSQL 14+ and create a database.
2. Copy `.env.example` to `.env` and fill in the values.
3. Install and set up:

   ```bash
   npm install
   npm run migrate                                  # creates the tables
   npm run create-admin -- you@example.com "StrongPass1" "Your Name"
   npm run dev                                      # or: npm start
   ```

4. In the Razorpay dashboard, add a webhook pointing to
   `https://YOUR-DOMAIN/api/webhooks/razorpay`, subscribe to `payment.captured`,
   and set the same secret as `RAZORPAY_WEBHOOK_SECRET`.

Money is stored in paise (integers). `34900` means ₹349.00.

## API

Public (no login):

| Method | Path | Notes |
|---|---|---|
| GET | `/api/catalog/categories` | |
| GET | `/api/catalog/products?category=&q=&page=&limit=` | Active products only, with `in_stock` |
| GET | `/api/catalog/products/:slug` | |
| POST | `/api/auth/customers/register` | `{email, password, name, phone?}` → `{token}` |
| POST | `/api/auth/customers/login` | `{email, password}` → `{token}` |

Customer (`Authorization: Bearer <customer token>`):

| Method | Path | Notes |
|---|---|---|
| POST | `/api/orders` | `{items:[{productId, quantity}], shippingAddress}`. Reserves stock, creates the Razorpay order, returns `razorpayOrderId`, `amountPaise`, `keyId` |
| POST | `/api/orders/verify-payment` | Called by the site after Razorpay Checkout succeeds |
| GET | `/api/orders` | Own order history |
| GET | `/api/orders/:orderNumber` | Own order with items |

Admin (`POST /api/auth/admin/login` first, then `Authorization: Bearer <admin token>`):

| Method | Path | Notes |
|---|---|---|
| GET / POST | `/api/admin/products` | Create also sets opening stock and reorder level |
| PATCH | `/api/admin/products/:id` | Partial update |
| DELETE | `/api/admin/products/:id` | Soft delete (hides from the site, keeps history) |
| GET / POST | `/api/admin/categories` | |
| GET | `/api/admin/inventory?lowStock=true` | |
| POST | `/api/admin/inventory/:productId/adjust` | `{change, reason}`, e.g. `{"change": 20, "reason": "restock"}` |
| PATCH | `/api/admin/inventory/:productId` | `{reorderLevel}` |
| GET | `/api/admin/inventory/:productId/movements` | Stock history |
| GET | `/api/admin/orders?status=&page=` | |
| GET | `/api/admin/orders/:id` | Items and payments |
| PATCH | `/api/admin/orders/:id/status` | `{status: "shipped" \| "delivered" \| "cancelled"}` |
| GET | `/api/admin/customers?q=` | |
| GET | `/api/admin/customers/:id` | With order history |

Webhook: `POST /api/webhooks/razorpay` (verified with `X-Razorpay-Signature`).

## Order lifecycle

```
pending_payment → paid → shipped → delivered
        ↓           ↓
    cancelled   cancelled
```

- Stock is reserved when the order is placed. If payment is never completed, the
  stock stays reserved until an admin cancels the order. There is no automatic expiry yet.
- Cancelling restores stock. If the order was paid, the response includes
  `refundRequired: true`. Refunds are not automatic; issue them in the Razorpay dashboard.
- Payment confirmation is idempotent. The webhook and the browser verification
  can both arrive, and each payment is recorded once.

## Notes for the website

- Send `Authorization: Bearer <token>` on customer and admin requests.
- Set `CORS_ORIGINS` to your site's origin(s).
- Use `keyId` and `razorpayOrderId` from `POST /api/orders` to open Razorpay Checkout.
  Send the three `razorpay_*` fields it returns to `/api/orders/verify-payment`.
