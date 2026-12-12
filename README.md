# FreshFruits – Fresh Fruit E-Commerce

React + TypeScript + Tailwind (Vite) frontend, Express + TypeScript API, Firebase Authentication,
Cloud Firestore (`fresh-fruits-23`, database `(default)`, asia-south1) and Razorpay Standard Checkout.

## Architecture

| Piece | Where | Notes |
| --- | --- | --- |
| Frontend | `src/` → built to `dist/` | Served by Vercel's CDN. SPA routes rewrite to `index.html`. |
| API | `server/app.ts` | One Express app. On Vercel it is the single serverless function `api/index.ts`. |
| Local server | `server.ts` | `npm run dev` (Vite middleware) / `npm start` (serves `dist/`). Not used on Vercel. |
| Data | Cloud Firestore via Firebase Admin SDK | Firestore is the only source of truth. No local/in-memory store. |
| Product images | `public/images/products/<product-id>.jpg` | 800×600, optimised. Credits: `public/images/credits.txt`. |

Vercel routing (`vercel.json`): `/api/(.*)` → `api/index.ts` (Express sees the original path);
everything else except `/assets/*` and `/images/*` → `index.html`. Unknown `/api/*` routes return JSON 404.

### Payment flow

1. `POST /api/payments/create-order` (auth): prices are read from Firestore on the server, amount
   converted to paise, Razorpay order created, `orders/{id}` + `payments/{id}` written. The same cart
   re-submitted by the same customer reuses the unpaid order (idempotency key) instead of duplicating it.
2. Razorpay Checkout opens in the browser with the public key id only.
3. `POST /api/payments/verify` (auth): HMAC-SHA256 signature check with `RAZORPAY_KEY_SECRET`, then the
   payment is fetched from Razorpay and must match order id, currency and exact amount; `authorized`
   payments are captured. The order is marked paid in a Firestore transaction that deducts stock once.
4. `POST /api/payments/webhook`: signature checked over the raw body with `RAZORPAY_WEBHOOK_SECRET`;
   events are de-duplicated in `webhookEvents/{eventId}`; `payment.captured` / `order.paid` /
   `payment.failed` update the same transactional state. A late `payment.failed` never downgrades a paid order.
5. `GET /api/payments/status/:orderId` reconciles with Razorpay if the browser closed before step 3.

There is no simulated payment path. If Razorpay or Firebase credentials are missing, the API returns
JSON `503 SERVER_NOT_CONFIGURED`.

The browser uses Firebase only for sign-in. Catalogue, cart (`GET`/`PUT /api/cart`), profile and
orders all go through the API; the client never reads or writes Firestore directly.

### Cancellations, refunds and stock

- Customers can cancel until packing starts. A paid order is refunded in full automatically.
- Stock goes back once, when an order in Confirmed/Preparing is cancelled or fully refunded.
  Partial refunds and refunds after dispatch do not change stock.
- `refund.processed` / `refund.failed` webhooks finish pending refunds. If Razorpay does not answer
  in time the refund stays Pending (never sent twice) until the webhook or **Check status**.

Uploaded photos live in Firestore (`productImages`) because Firebase Storage needs a billing account.
Shop contact details for the footer and policy pages are in `src/lib/storeInfo.ts`.

### Admin access

Admin = the verified bootstrap email in `server/config.ts` (same as `firestore.rules`) **or** a verified
user with an `admins/{uid}` document. Create those documents in the Firebase console.

### Running the shop (owner guide)

Sign in at `/login` with the admin account (its email must be verified; Google sign-in counts),
then open **Admin** in the navbar or go to `/admin`.

| Task | Where | Notes |
| --- | --- | --- |
| Sales, pending orders, low stock | `/admin` (Overview) | Revenue counts only verified payments, minus refunds. Low stock = 20 or fewer units. |
| Add / edit / delete products, change price or stock | `/admin/products` | Untick **Enabled** to hide a product without deleting it. **Upload photo** resizes and stores a picture. |
| See full delivery address, phone, items | `/admin/orders` → **Details** | |
| Correct a customer's address / phone | `/admin/orders` → **Edit delivery** | Not possible once Delivered, Cancelled or refunded. |
| Move an order along | `/admin/orders` → status dropdown | Confirmed → Preparing → Out for Delivery → Delivered (or Cancelled). Only paid orders can be fulfilled. |
| Refund a payment (full or partial) | `/admin/payments` → **Issue Refund** | Refunds go back through Razorpay. When an admin cancels an order, refund it here too. **Check status** re-checks a pending refund. |
| Coupons | `/admin/coupons` | Percent or rupees off, minimum order, cap, expiry. |
| Where you deliver | `/admin/delivery` | PIN codes or prefixes (`560`). Empty = all India. |
| Remove a review | `/admin/reviews` | |
| Customers | `/admin/customers` | |
| Add another admin | Firebase console → Firestore → create `admins/{their uid}` | Their uid is under Authentication → Users. |

Admin API (all need an admin ID token): `POST/PUT/DELETE /api/admin/products[/:id]`,
`GET /api/admin/overview`, `GET /api/admin/orders`, `PATCH /api/admin/orders/:id/status`,
`PATCH /api/admin/orders/:id/delivery`, `POST /api/payments/:paymentId/refund`.

## Environment variables (Vercel → Settings → Environment Variables → Production)

| Name | Required | Value |
| --- | --- | --- |
| `FIREBASE_SERVICE_ACCOUNT_KEY` | yes | Service-account JSON for `fresh-fruits-23` (raw JSON or base64). Other projects are rejected. |
| `RAZORPAY_KEY_ID` | yes | `rzp_test_…` (Test Mode) |
| `RAZORPAY_KEY_SECRET` | yes | Razorpay key secret |
| `RAZORPAY_WEBHOOK_SECRET` | yes | Secret configured on the Razorpay webhook |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | no | Gmail address and Google app password for order emails |

All are server-only — never prefix them with `VITE_`. See `.env.example`. After deploying, check
`GET /api/health`: it reports which pieces are configured without revealing values.

Razorpay webhook: URL `https://<your-domain>/api/payments/webhook`, events `payment.captured`,
`payment.failed`, `order.paid`, `refund.processed`, `refund.failed`.

Firebase Authentication → Settings → Authorized domains must include your Vercel domain.

## Commands

```bash
npm ci                 # install from package-lock.json
npm run dev            # local dev server (needs .env)
npm run dev:local      # local dev on Firebase emulators, no .env needed (Java 11+)
npm run seed:local     # in a second terminal: test accounts + sample orders for dev:local
npm run typecheck      # tsc --noEmit
npm run build          # production frontend build
npm test               # unit + API tests (emulator suite skips unless emulators run)
npm run test:emulator  # full end-to-end suite on the Firebase Auth + Firestore emulators
                       # (needs firebase-tools: npx firebase-tools …, and Java 11+)
```

## Deploying Firestore rules

`firestore.rules` is not deployed by Vercel. Deploy it with the Firebase CLI:

```bash
npx firebase-tools deploy --only firestore:rules --project fresh-fruits-23
```
