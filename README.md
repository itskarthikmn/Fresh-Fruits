# FreshBasket – Full-Stack Fruit E-Commerce Platform

**Tagline:** *"Freshness Delivered to Your Doorstep."*

FreshBasket is a full-stack fruit e-commerce platform built with React, TypeScript, Tailwind CSS, Express.js, Firebase Authentication, Cloud Firestore, and Razorpay Standard Checkout (Test Mode).

---

## 1. Architecture Overview

- **Frontend (`/src`)**:
  - React 19 + TypeScript + React Router (`/` Home, `/shop`, `/category/:category`, `/product/:id`, `/cart`, `/checkout`, `/payment/result`, `/account`, `/account/orders`, `/account/orders/:id`, `/login`, `/register`, and `/admin/*` routes).
  - Persistent cart synchronization across `localStorage` (guest) and Cloud Firestore (`carts/{userId}`).
- **Backend (`/server.ts`)**:
  - Express.js REST API + Razorpay Node.js SDK + cryptographic HMAC-SHA256 payment & webhook verification.
  - Concurrency-safe inventory reservation & deduction mutex so stock is deducted **only once** upon verified payment capture.
- **Database & Security (`/firestore.rules`, `/firebase-blueprint.json`)**:
  - Cloud Firestore collections: `users`, `products`, `categories`, `carts`, `orders`, `payments`, `refunds`, and `webhookEvents`.
  - Strict Firestore security rules enforcing owner-only customer access and server/admin-only payment status mutations.

---

## 2. Environment Variables (`.env.example`)

Configure the following server-side variables in your environment:

```env
GEMINI_API_KEY="MY_GEMINI_API_KEY"
APP_URL="MY_APP_URL"
RAZORPAY_KEY_ID="rzp_test_YOUR_KEY_ID"
RAZORPAY_KEY_SECRET="YOUR_RAZORPAY_TEST_KEY_SECRET"
RAZORPAY_WEBHOOK_SECRET="YOUR_RAZORPAY_WEBHOOK_SECRET"
```

*Note: If `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` are not yet set in the environment, the backend automatically activates its built-in cryptographic HMAC-SHA256 Razorpay Test Mode Sandbox Engine so every checkout, signature verification, webhook, and refund flow works out of the box.*

---

## 3. Razorpay Test Mode Payment & Webhook Workflow

1. **Authoritative Order Creation (`POST /api/payments/create-order`)**:
   - Reads live fruit prices and stock from the backend/Firestore catalogue.
   - Calculates subtotal, delivery fee (₹40 below ₹500, FREE ₹500+), promo discounts (`FRESH10`, `WELCOME50`), and converts INR to paise (`amount * 100`).
   - Creates a Razorpay order and stores a `Pending Payment` local order.
2. **Signature Verification (`POST /api/payments/verify`)**:
   - Computes `HMAC_SHA256(razorpay_order_id + "|" + razorpay_payment_id, RAZORPAY_KEY_SECRET)` using `crypto.timingSafeEqual`.
   - Verifies captured payment status and exact amount in paise before marking the order `Confirmed` and deducting inventory.
3. **Webhook Handling (`POST /api/webhooks/razorpay`)**:
   - Verifies `X-Razorpay-Signature` against the raw request body using `RAZORPAY_WEBHOOK_SECRET`.
   - Deduplicates repeated webhook deliveries via `webhookEvents/{eventId}`.
4. **Refund Management (`POST /api/payments/:paymentId/refund`)**:
   - Admin-protected endpoint supporting full and partial refunds and automatic stock restoration on full refund.
