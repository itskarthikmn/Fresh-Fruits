import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import type {
  CategoryItem,
  Order,
  OrderStatus,
  PaymentRecord,
  Product,
  RefundRecord,
  UserProfile,
  WebhookEventRecord,
} from '../src/types.ts';
import { requireAdmin, requireAuth, type AuthedRequest } from './auth.ts';
import { ensureCatalogue } from './catalogue.ts';
import { CURRENCY } from './config.ts';
import { loadCoupon } from './coupons.ts';
import { isEmailConfigured, sendOrderEmail } from './email.ts';
import {
  getDb,
  getFirebaseStatus,
  type VerifiedUser,
} from './firebaseAdmin.ts';
import { asyncHandler, HttpError, ID_PATTERN, newId, rateLimit, requireString } from './http.ts';
import {
  assertGatewayPaymentMatchesOrder,
  markOrderPaid,
  checkoutSessionId,
  classifyGatewayLookupError,
  markPaymentFailed,
  reusableGatewayOrderReason,
  settleWithGateway,
  type GatewayOrder,
  type GatewayPayment,
} from './payments.ts';
import { prepareRestock } from './inventory.ts';
import { calculateServerPricing, toPaise } from './pricing.ts';
import {
  getRazorpayClient,
  getRazorpayConfig,
  getRazorpayStatus,
  verifyPaymentSignature,
  verifyWebhookSignature,
} from './razorpay.ts';
import { issueRefund, settleRefundFromWebhook, syncRefund, type GatewayRefund } from './refunds.ts';
import { isDeliverable, loadSettings, PIN_PATTERN } from './settings.ts';
import { shopRoutes } from './shopRoutes.ts';

const PRODUCT_CATEGORIES: Product['category'][] = [
  'Apples',
  'Bananas',
  'Citrus Fruits',
  'Grapes',
  'Berries',
  'Tropical Fruits',
  'Seasonal Fruits',
];

const ORDER_STATUSES: OrderStatus[] = [
  'Pending Payment',
  'Payment Processing',
  'Confirmed',
  'Preparing',
  'Out for Delivery',
  'Delivered',
  'Cancelled',
  'Refund Processing',
  'Refunded',
];

const ALLOWED_STATUS_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  'Pending Payment': ['Cancelled'],
  'Payment Processing': ['Cancelled'],
  Confirmed: ['Preparing', 'Cancelled'],
  Preparing: ['Out for Delivery', 'Cancelled'],
  'Out for Delivery': ['Delivered'],
  Delivered: [],
  Cancelled: [],
  // Only a confirmed Razorpay refund may move an order out of this state.
  'Refund Processing': [],
  Refunded: [],
};

const MAX_CART_LINES = 50;
const MAX_LINE_QUANTITY = 100;
const REUSABLE_PAYMENT_STATES = new Set(['PENDING', 'FAILED']);
/** Max time one request may hold a checkout session (function maxDuration is 30s). */
const CHECKOUT_LEASE_MS = 45_000;

function sanitizeText(value: unknown, max: number): string {
  return String(value ?? '').trim().slice(0, max);
}

function assertOrderAccess(order: Order, user: AuthedRequest['authUser']): void {
  if (!user || (order.customerId !== user.uid && !user.isAdmin)) {
    // 404 rather than 403 so order IDs cannot be probed.
    throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order not found.');
  }
}

async function loadOrder(orderId: string): Promise<Order> {
  if (!ID_PATTERN.test(orderId)) {
    throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order not found.');
  }
  const snap = await getDb().collection('orders').doc(orderId).get();
  if (!snap.exists) {
    throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order not found.');
  }
  return snap.data() as Order;
}

async function loadPaymentForOrder(order: Order): Promise<PaymentRecord | undefined> {
  const db = getDb();
  if (order.paymentRecordId) {
    const snap = await db.collection('payments').doc(order.paymentRecordId).get();
    if (snap.exists) return snap.data() as PaymentRecord;
  }
  const snap = await db
    .collection('payments')
    .where('localOrderId', '==', order.orderId)
    .limit(1)
    .get();
  return snap.empty ? undefined : (snap.docs[0].data() as PaymentRecord);
}

async function loadRefundsForOrder(orderId: string): Promise<RefundRecord[]> {
  const snap = await getDb().collection('refunds').where('localOrderId', '==', orderId).get();
  return snap.docs.map((d) => d.data() as RefundRecord);
}

function byCreatedDesc<T extends { createdAt?: string }>(a: T, b: T): number {
  return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
}

// ---------------------------------------------------------------------------------------------
// Webhook (registered before the JSON parser so the exact raw bytes are available)
// ---------------------------------------------------------------------------------------------

function readRawBody(req: Request): Buffer | null {
  if (Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === 'string') return Buffer.from(req.body, 'utf8');
  return null;
}

const handleRazorpayWebhook = asyncHandler(async (req, res) => {
  const { webhookSecret } = getRazorpayConfig();
  if (!webhookSecret) {
    throw new HttpError(503, 'SERVER_NOT_CONFIGURED', 'RAZORPAY_WEBHOOK_SECRET is not configured.');
  }
  const rawBody = readRawBody(req);
  if (!rawBody || rawBody.length === 0) {
    throw new HttpError(400, 'INVALID_WEBHOOK', 'Webhook body could not be read.');
  }
  const signature = String(req.headers['x-razorpay-signature'] || '');
  if (!signature || !verifyWebhookSignature(rawBody, signature, webhookSecret)) {
    throw new HttpError(400, 'INVALID_SIGNATURE', 'Invalid webhook signature.');
  }

  let event: any;
  try {
    event = JSON.parse(rawBody.toString('utf8'));
  } catch {
    throw new HttpError(400, 'INVALID_WEBHOOK', 'Webhook body is not valid JSON.');
  }

  const headerEventId = String(req.headers['x-razorpay-event-id'] || '');
  const eventId = ID_PATTERN.test(headerEventId)
    ? headerEventId
    : `body_${crypto.createHash('sha256').update(rawBody).digest('hex').slice(0, 40)}`;

  const db = getDb();
  const eventRef = db.collection('webhookEvents').doc(eventId);
  const existing = await eventRef.get();
  if (existing.exists && existing.data()?.status !== 'FAILED_PROCESSING') {
    res.json({ received: true, duplicate: true, event: existing.data() });
    return;
  }

  const eventType = String(event?.event || '');
  const paymentEntity: Partial<GatewayPayment> = event?.payload?.payment?.entity || {};
  const orderEntity = event?.payload?.order?.entity || {};
  const razorpayOrderId = String(paymentEntity.order_id || orderEntity.id || '');
  const razorpayPaymentId = String(paymentEntity.id || '');

  let status: WebhookEventRecord['status'] = 'PROCESSED';
  let summary = `${eventType} for ${razorpayOrderId || 'unknown order'}`;

  const handled = ['payment.captured', 'order.paid', 'payment.failed'];
  const refundEvents = ['refund.created', 'refund.processed', 'refund.failed'];
  if (refundEvents.includes(eventType)) {
    const entity = (event?.payload?.refund?.entity || {}) as GatewayRefund;
    // The event name decides the outcome; the embedded status can lag behind it.
    const outcome = { 'refund.processed': 'processed', 'refund.failed': 'failed' }[eventType] || entity.status;
    try {
      const result = await settleRefundFromWebhook(db, { ...entity, status: String(outcome || 'pending') });
      if (result) {
        summary = `Refund ${result.refund.refundId} (₹${result.refund.amount}) is ${result.refund.status}.`;
      } else {
        status = 'IGNORED_UNKNOWN_ORDER';
        summary = `${eventType} ${String(entity.id || '')}: refund was not created from this admin page.`;
      }
    } catch (err) {
      if (!(err instanceof HttpError) || err.code !== 'REFUND_MISMATCH') throw err;
      status = 'REJECTED_AMOUNT_MISMATCH';
      summary = err.message;
    }
  } else if (!handled.includes(eventType)) {
    status = 'IGNORED_UNHANDLED_EVENT';
  } else {
    const orderSnap = razorpayOrderId
      ? await db.collection('orders').where('razorpayOrderId', '==', razorpayOrderId).limit(1).get()
      : null;
    if (!orderSnap || orderSnap.empty) {
      status = 'IGNORED_UNKNOWN_ORDER';
    } else {
      const order = orderSnap.docs[0].data() as Order;
      if (eventType === 'payment.failed') {
        const result = await markPaymentFailed(
          db,
          order.orderId,
          razorpayPaymentId,
          String(paymentEntity.error_description || 'Razorpay reported payment.failed')
        );
        if (result.ignored) {
          status = 'IGNORED_STALE';
          summary = `Ignored payment.failed: order ${order.orderId} is ${order.paymentStatus}.`;
        } else {
          summary = `Order ${order.orderId} payment attempt failed.`;
        }
      } else {
        try {
          assertGatewayPaymentMatchesOrder(order, {
            id: razorpayPaymentId,
            order_id: razorpayOrderId,
            amount: Number(paymentEntity.amount ?? orderEntity.amount_paid),
            currency: String(paymentEntity.currency || orderEntity.currency || ''),
            status: String(paymentEntity.status || ''),
          });
        } catch (err: any) {
          status = 'REJECTED_AMOUNT_MISMATCH';
          summary = err?.message || 'Payment did not match order.';
        }
        if (status === 'PROCESSED') {
          if (!razorpayPaymentId) {
            status = 'IGNORED_STALE';
            summary = 'order.paid event without a payment entity.';
          } else {
            const result = await markOrderPaid(db, order.orderId, razorpayPaymentId, 'webhook');
            summary = result.alreadyPaid
              ? `Order ${order.orderId} was already paid.`
              : `Order ${order.orderId} confirmed via webhook.`;
          }
        }
      }
    }
  }

  const record: WebhookEventRecord = {
    eventId,
    eventType: eventType.slice(0, 64) || 'unknown',
    razorpayOrderId: razorpayOrderId.slice(0, 128),
    razorpayPaymentId: razorpayPaymentId.slice(0, 128),
    processedAt: new Date().toISOString(),
    status,
    summary: summary.slice(0, 500),
  };
  await eventRef.set(record);
  res.json({ received: true, duplicate: false, event: record });
});

// ---------------------------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------------------------

export const app = express();
app.disable('x-powered-by');
// Vercel's edge sets X-Forwarded-For; trust exactly one proxy hop for req.ip.
app.set('trust proxy', 1);

app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
});

const rawWebhookBody = express.raw({ type: () => true, limit: '1mb' });
app.post('/api/payments/webhook', rawWebhookBody, handleRazorpayWebhook);
app.post('/api/webhooks/razorpay', rawWebhookBody, handleRazorpayWebhook);

app.use(express.json({ limit: '100kb' }));

// --- Health / diagnostics --------------------------------------------------------------------

app.get('/api/health', (_req, res) => {
  const firebase = getFirebaseStatus();
  const razorpay = getRazorpayStatus();
  res.json({
    ok: firebase.firestoreConfigured && razorpay.apiKeysConfigured && razorpay.webhookSecretConfigured,
    firebase: {
      projectId: firebase.projectId,
      databaseId: firebase.databaseId,
      firestoreConfigured: firebase.firestoreConfigured,
      credentialSource: firebase.credentialSource,
      configError: firebase.configError,
    },
    razorpay,
    email: { configured: isEmailConfigured() },
    runtime: { node: process.version, vercel: Boolean(process.env.VERCEL) },
  });
});

app.get(
  '/api/firebase/diagnostics',
  ...requireAdmin,
  asyncHandler(async (_req, res) => {
    const db = getDb();
    const testRef = db.collection('_connection_tests').doc(`diag_${Date.now()}`);
    await testRef.set({ verifiedAt: new Date().toISOString() });
    const readBack = await testRef.get();
    await testRef.delete();
    const [products, categories] = await Promise.all([
      db.collection('products').count().get(),
      db.collection('categories').count().get(),
    ]);
    res.json({
      ...getFirebaseStatus(),
      firestoreWriteAndReadBackSuccess: readBack.exists,
      productsCount: products.data().count,
      categoriesCount: categories.data().count,
    });
  })
);

app.use(shopRoutes);

// --- Auth / profile --------------------------------------------------------------------------

function blankProfile(user: VerifiedUser, role: UserProfile['role'], now: string): UserProfile {
  return {
    uid: user.uid,
    name: user.name.slice(0, 120) || 'Customer',
    email: user.email.slice(0, 160),
    phone: '',
    address: '',
    city: '',
    state: '',
    pinCode: '',
    role,
    createdAt: now,
    updatedAt: now,
  };
}

const handleGetMe = asyncHandler<AuthedRequest>(async (req, res) => {
  const user = req.authUser!;
  const db = getDb();
  const ref = db.collection('users').doc(user.uid);
  const snap = await ref.get();
  const role: UserProfile['role'] = user.isAdmin ? 'admin' : 'customer';
  const now = new Date().toISOString();
  let profile: UserProfile;

  if (!snap.exists) {
    profile = blankProfile(user, role, now);
    try {
      // create() never overwrites: a concurrent PUT /api/auth/profile (sign-up saves the chosen
      // name at the same moment) must win over this blank default.
      await ref.create(profile);
    } catch (err: any) {
      if (err?.code !== 6 /* ALREADY_EXISTS */) throw err;
      profile = (await ref.get()).data() as UserProfile;
    }
  } else {
    profile = snap.data() as UserProfile;
    // The role field is informational; authorization always uses isAdminUser(). Keep it honest
    // (older builds let any user write role "admin").
    if (profile.role !== role) {
      profile = { ...profile, role, updatedAt: now };
      await ref.set({ role, updatedAt: now }, { merge: true });
    }
  }
  res.json({ user: profile, isAdmin: user.isAdmin });
});

const PROFILE_LIMITS = { name: 120, phone: 20, address: 300, city: 80, state: 80, pinCode: 12 };

const handleUpdateProfile = asyncHandler<AuthedRequest>(async (req, res) => {
  const user = req.authUser!;
  const db = getDb();
  const ref = db.collection('users').doc(user.uid);
  const snap = await ref.get();
  const now = new Date().toISOString();
  const role: UserProfile['role'] = user.isAdmin ? 'admin' : 'customer';
  const base: UserProfile = snap.exists ? (snap.data() as UserProfile) : blankProfile(user, role, now);
  const body = req.body || {};

  const updated: UserProfile = { ...base, uid: user.uid, email: base.email || user.email, role, updatedAt: now };
  for (const [field, max] of Object.entries(PROFILE_LIMITS) as Array<[keyof typeof PROFILE_LIMITS, number]>) {
    if (body[field] !== undefined) {
      updated[field] = sanitizeText(body[field], max);
    }
  }
  if (!updated.name) updated.name = base.name || user.name || 'Customer';
  if (updated.pinCode && !/^\d{6}$/.test(updated.pinCode)) {
    throw new HttpError(400, 'INVALID_INPUT', 'PIN code must be 6 digits.');
  }
  if (updated.phone && !/^\d{10}$/.test(updated.phone.replace(/\D/g, '').slice(-10))) {
    throw new HttpError(400, 'INVALID_INPUT', 'Phone number must be a 10-digit mobile number.');
  }
  await ref.set(updated);
  res.json({ user: updated });
});

app.get('/api/auth/me', requireAuth, handleGetMe);
app.get('/api/auth/profile', requireAuth, handleGetMe);
app.put('/api/auth/profile', requireAuth, handleUpdateProfile);
app.post('/api/auth/profile', requireAuth, handleUpdateProfile);

// --- Catalogue -------------------------------------------------------------------------------

app.get(
  '/api/products',
  asyncHandler(async (_req, res) => {
    const db = getDb();
    await ensureCatalogue(db);
    const [productSnap, categorySnap] = await Promise.all([
      db.collection('products').get(),
      db.collection('categories').get(),
    ]);
    res.json({
      products: productSnap.docs.map((d) => d.data() as Product),
      categories: categorySnap.docs.map((d) => d.data() as CategoryItem),
    });
  })
);

app.get(
  '/api/products/:id',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!ID_PATTERN.test(id)) throw new HttpError(404, 'NOT_FOUND', 'Product not found.');
    const db = getDb();
    await ensureCatalogue(db);
    const snap = await db.collection('products').doc(id).get();
    if (!snap.exists) throw new HttpError(404, 'NOT_FOUND', 'Product not found.');
    res.json({ product: snap.data() });
  })
);

function validateImageUrl(value: unknown, fallback: string): string {
  const url = sanitizeText(value, 500);
  if (!url) return fallback;
  if (url.startsWith('/') && !url.startsWith('//')) return url;
  if (url.startsWith('fruit://')) return url;
  if (/^https:\/\/[^\s"'<>]+$/i.test(url)) return url;
  throw new HttpError(400, 'INVALID_INPUT', 'Image URL must be a site path (/images/...) or an https:// URL.');
}

function parseProductFields(body: any, existing?: Product) {
  const fields: Partial<Product> = {};
  const has = (k: string) => body[k] !== undefined;

  if (has('name') || !existing) fields.name = requireString(body.name, 'name', { max: 120 });
  if (has('description') || !existing) {
    fields.description = requireString(body.description, 'description', { max: 1000 });
  }
  if (has('category') || !existing) {
    if (!PRODUCT_CATEGORIES.includes(body.category)) {
      throw new HttpError(400, 'INVALID_INPUT', 'Invalid product category.');
    }
    fields.category = body.category;
  }
  if (has('price') || !existing) {
    const price = Math.round(Number(body.price));
    if (!Number.isFinite(price) || price < 1 || price > 100000) {
      throw new HttpError(400, 'INVALID_INPUT', 'Price must be between ₹1 and ₹100000.');
    }
    fields.price = price;
  }
  if (has('unit') || !existing) fields.unit = requireString(body.unit, 'unit', { max: 32 });
  if (has('stock') || !existing) {
    const stock = Math.round(Number(body.stock ?? 0));
    if (!Number.isFinite(stock) || stock < 0 || stock > 100000) {
      throw new HttpError(400, 'INVALID_INPUT', 'Stock must be between 0 and 100000.');
    }
    fields.stock = stock;
  }
  if (has('origin') || !existing) {
    fields.origin = sanitizeText(body.origin, 120) || existing?.origin || 'India';
  }
  for (const flag of ['featured', 'bestSeller', 'seasonal', 'enabled'] as const) {
    if (has(flag)) fields[flag] = Boolean(body[flag]);
  }
  return fields;
}

app.post(
  '/api/admin/products',
  ...requireAdmin,
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    const fields = parseProductFields(body);
    const slug = String(fields.name)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 80);
    const id = `${slug || 'fruit'}-${crypto.randomBytes(2).toString('hex')}`;
    const now = new Date().toISOString();
    const product: Product = {
      id,
      name: fields.name!,
      category: fields.category!,
      description: fields.description!,
      price: fields.price!,
      unit: fields.unit!,
      stock: fields.stock!,
      imageUrl: validateImageUrl(body.imageUrl, `fruit://${id}`),
      featured: fields.featured ?? false,
      bestSeller: fields.bestSeller ?? false,
      seasonal: fields.seasonal ?? false,
      enabled: fields.enabled ?? true,
      origin: fields.origin!,
      createdAt: now,
      updatedAt: now,
    };
    await getDb().collection('products').doc(id).create(product);
    res.status(201).json({ product });
  })
);

app.put(
  '/api/admin/products/:id',
  ...requireAdmin,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!ID_PATTERN.test(id)) throw new HttpError(404, 'NOT_FOUND', 'Product not found.');
    const db = getDb();
    const ref = db.collection('products').doc(id);
    const body = req.body || {};
    // Transaction: a review or a sale saved at the same moment must not be overwritten.
    const updated = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpError(404, 'NOT_FOUND', 'Product not found.');
      const existing = snap.data() as Product;
      const next: Product = {
        ...existing,
        ...parseProductFields(body, existing),
        imageUrl: body.imageUrl !== undefined ? validateImageUrl(body.imageUrl, existing.imageUrl) : existing.imageUrl,
        id: existing.id,
        createdAt: existing.createdAt,
        updatedAt: new Date().toISOString(),
      };
      tx.set(ref, next);
      return next;
    });
    res.json({ product: updated });
  })
);

app.delete(
  '/api/admin/products/:id',
  ...requireAdmin,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!ID_PATTERN.test(id)) throw new HttpError(404, 'NOT_FOUND', 'Product not found.');
    const ref = getDb().collection('products').doc(id);
    const snap = await ref.get();
    if (!snap.exists) throw new HttpError(404, 'NOT_FOUND', 'Product not found.');
    await ref.delete();
    res.json({ deleted: true, id });
  })
);

// --- Cart & checkout -------------------------------------------------------------------------

interface CartLineInput {
  productId: string;
  quantity: number;
  clientUnitPrice?: number;
}

function parseCartItems(raw: unknown): CartLineInput[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new HttpError(400, 'EMPTY_CART', 'Your cart is empty. Add fresh fruits before checking out.');
  }
  if (raw.length > MAX_CART_LINES) {
    throw new HttpError(400, 'INVALID_INPUT', `A cart can contain at most ${MAX_CART_LINES} products.`);
  }
  const merged = new Map<string, CartLineInput>();
  for (const entry of raw) {
    const productId = String(entry?.productId || '');
    if (!ID_PATTERN.test(productId)) {
      throw new HttpError(400, 'INVALID_INPUT', 'Invalid product in cart.');
    }
    const qty = Math.round(Number(entry?.quantity));
    if (!Number.isFinite(qty) || qty < 1 || qty > MAX_LINE_QUANTITY) {
      throw new HttpError(400, 'INVALID_INPUT', `Quantity must be between 1 and ${MAX_LINE_QUANTITY}.`);
    }
    const prev = merged.get(productId);
    merged.set(productId, {
      productId,
      quantity: (prev?.quantity || 0) + qty,
      clientUnitPrice: entry?.clientUnitPrice !== undefined ? Number(entry.clientUnitPrice) : undefined,
    });
  }
  return [...merged.values()];
}

async function resolveCart(items: CartLineInput[]) {
  const db = getDb();
  await ensureCatalogue(db);
  const snaps = await db.getAll(...items.map((i) => db.collection('products').doc(i.productId)));
  return items.map((item, idx) => ({
    item,
    product: snaps[idx].exists ? (snaps[idx].data() as Product) : null,
  }));
}

app.post(
  '/api/cart/calculate',
  rateLimit(60, 60_000),
  asyncHandler(async (req, res) => {
    const items = parseCartItems(req.body?.items);
    const resolved = await resolveCart(items);
    const stockIssues: string[] = [];
    const lines: Array<{ product: Product; quantity: number }> = [];
    for (const { item, product } of resolved) {
      if (!product || !product.enabled) {
        stockIssues.push(`Product ${item.productId} is currently unavailable.`);
        continue;
      }
      if (product.stock < item.quantity) {
        stockIssues.push(`${product.name} has only ${product.stock} ${product.unit} left in stock.`);
      }
      lines.push({ product, quantity: item.quantity });
    }
    let coupon = null;
    let couponError: string | null = null;
    try {
      coupon = await loadCoupon(getDb(), req.body?.couponCode);
    } catch (err) {
      if (!(err instanceof HttpError) || err.code !== 'COUPON_INVALID') throw err;
      couponError = err.message;
    }
    res.json({
      ...calculateServerPricing(lines, coupon),
      couponError,
      stockIssues,
      canCheckout: lines.length > 0 && stockIssues.length === 0,
    });
  })
);

// Saved cart for signed-in users (carts/{uid}). Only product ids + quantities are stored; prices
// are always re-read from Firestore by /api/cart/calculate and checkout.
function parseStoredCart(raw: unknown): Array<{ productId: string; quantity: number }> {
  if (!Array.isArray(raw)) {
    throw new HttpError(400, 'INVALID_INPUT', 'items must be an array.');
  }
  return raw.length === 0 ? [] : parseCartItems(raw).map(({ productId, quantity }) => ({ productId, quantity }));
}

app.get(
  '/api/cart',
  requireAuth,
  asyncHandler<AuthedRequest>(async (req, res) => {
    const snap = await getDb().collection('carts').doc(req.authUser!.uid).get();
    const data = snap.exists ? snap.data() : null;
    let items: Array<{ productId: string; quantity: number }> = [];
    try {
      items = parseStoredCart(data?.items ?? []);
    } catch {
      items = []; // a malformed legacy document must not break the cart page
    }
    res.json({ items, updatedAt: data?.updatedAt || null });
  })
);

app.put(
  '/api/cart',
  rateLimit(120, 60_000),
  requireAuth,
  asyncHandler<AuthedRequest>(async (req, res) => {
    const uid = req.authUser!.uid;
    const items = parseStoredCart(req.body?.items);
    const updatedAt = new Date().toISOString();
    await getDb().collection('carts').doc(uid).set({ userId: uid, items, updatedAt });
    res.json({ items, updatedAt });
  })
);

function parseCheckoutContact(body: any) {
  const fullName = requireString(body?.customerDetails?.fullName, 'full name', { min: 2, max: 120 });
  const email = requireString(body?.customerDetails?.email, 'email', {
    max: 160,
    pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  });
  const phone = String(body?.customerDetails?.phone || '')
    .replace(/\D/g, '')
    .replace(/^91(?=\d{10}$)/, '');
  if (!/^\d{10}$/.test(phone)) {
    throw new HttpError(400, 'INVALID_INPUT', 'Please enter a valid 10-digit mobile number for delivery updates.');
  }
  const address = requireString(body?.deliveryAddress?.address, 'address', { min: 5, max: 300 });
  const city = requireString(body?.deliveryAddress?.city, 'city', { min: 2, max: 80 });
  const state = requireString(body?.deliveryAddress?.state, 'state', { min: 2, max: 80 });
  const pinCode = String(body?.deliveryAddress?.pinCode || '').trim();
  if (!PIN_PATTERN.test(pinCode)) {
    throw new HttpError(400, 'INVALID_INPUT', 'Please enter a valid 6-digit Indian PIN code.');
  }
  const instructions = sanitizeText(body?.deliveryAddress?.instructions, 250);
  return {
    customerDetails: { fullName, email, phone },
    deliveryAddress: { address, city, state, pinCode, instructions },
  };
}

function sameLineItems(a: Order['items'], b: Order['items']): boolean {
  const key = (items: Order['items']) =>
    items
      .map((l) => `${l.productId}:${l.quantity}:${l.unitPrice}`)
      .sort()
      .join('|');
  return key(a) === key(b);
}

const handleCreateCheckoutOrder = asyncHandler<AuthedRequest>(async (req, res) => {
  const user = req.authUser!;
  const body = req.body || {};
  const db = getDb();
  const { client: razorpay, keyId } = getRazorpayClient();
  const keyMode = getRazorpayStatus().mode; // 'live' | 'test' — safe to log, never the key itself

  const items = parseCartItems(body.items);
  const { customerDetails, deliveryAddress } = parseCheckoutContact(body);
  if (!isDeliverable(await loadSettings(db), deliveryAddress.pinCode)) {
    throw new HttpError(400, 'NOT_DELIVERABLE', `Sorry, we do not deliver to PIN code ${deliveryAddress.pinCode} yet.`);
  }
  // An invalid or expired code stops checkout, so nobody pays more than the total they saw.
  const coupon = await loadCoupon(db, body.couponCode);
  const resolved = await resolveCart(items);

  const lines: Array<{ product: Product; quantity: number }> = [];
  const priceChangedWarnings: string[] = [];
  for (const { item, product } of resolved) {
    if (!product || !product.enabled) {
      throw new HttpError(400, 'PRODUCT_UNAVAILABLE', `A product in your cart (${item.productId}) is no longer available.`);
    }
    if (product.stock < item.quantity) {
      throw new HttpError(
        409,
        'INSUFFICIENT_STOCK',
        `Insufficient stock for ${product.name}. Available: ${product.stock} ${product.unit}, requested: ${item.quantity}.`
      );
    }
    if (item.clientUnitPrice !== undefined && item.clientUnitPrice !== product.price) {
      priceChangedWarnings.push(`${product.name} is now ₹${product.price}/${product.unit}.`);
    }
    lines.push({ product, quantity: item.quantity });
  }

  const pricing = calculateServerPricing(lines, coupon);
  if (
    body.abortOnPriceChange === true &&
    body.clientExpectedSubtotal !== undefined &&
    Number(body.clientExpectedSubtotal) !== pricing.subtotal
  ) {
    throw new HttpError(409, 'PRICE_CHANGED_DURING_CHECKOUT', 'Prices changed. Please review the updated total.', {
      updatedPricing: pricing,
    });
  }

  const amountInPaise = toPaise(pricing.totalAmount);
  const orderItems: Order['items'] = lines.map(({ product, quantity }) => ({
    productId: product.id,
    name: product.name,
    unit: product.unit,
    unitPrice: product.price,
    quantity,
    lineTotal: product.price * quantity,
    imageUrl: product.imageUrl,
  }));
  const now = new Date().toISOString();

  // Idempotency + concurrency. One checkout session per customer + exact cart + amount, keyed on
  // the server (independent of client input). A short lease taken in a Firestore transaction means
  // only one request at a time may create a Razorpay order for that session; concurrent duplicates
  // (double clicks, parallel tabs) get 409 CHECKOUT_IN_PROGRESS instead of a second order.
  const sessionRef = db.collection('checkoutSessions').doc(checkoutSessionId(user.uid, orderItems, amountInPaise));
  const leaseId = crypto.randomBytes(8).toString('hex');

  const session = await db.runTransaction(async (tx) => {
    const snap = await tx.get(sessionRef);
    const data = snap.exists ? (snap.data() as { orderId?: string; leaseId?: string; leaseUntil?: number }) : {};
    if (data.leaseId && Number(data.leaseUntil || 0) > Date.now()) {
      throw new HttpError(
        409,
        'CHECKOUT_IN_PROGRESS',
        'Your payment is already being prepared. Please wait a few seconds and try again.'
      );
    }
    tx.set(
      sessionRef,
      { customerId: user.uid, leaseId, leaseUntil: Date.now() + CHECKOUT_LEASE_MS, updatedAt: now },
      { merge: true }
    );
    return data;
  });

  try {
    const result = await createOrReuseCheckoutOrder(session.orderId);
    res.status(result.status).json(result.body);
  } finally {
    // Release only our own lease (it may have expired and been taken by another request).
    await db
      .runTransaction(async (tx) => {
        const snap = await tx.get(sessionRef);
        if (snap.data()?.leaseId === leaseId) {
          tx.set(sessionRef, { leaseId: FieldValue.delete(), leaseUntil: 0 }, { merge: true });
        }
      })
      .catch((err) => console.warn('[checkout] lease release failed', { message: err?.message }));
  }

  async function createOrReuseCheckoutOrder(sessionOrderId?: string) {
    const candidateIds = new Set<string>();
    const explicitExisting = sanitizeText(body.existingOrderId, 128);
    if (explicitExisting && ID_PATTERN.test(explicitExisting)) candidateIds.add(explicitExisting);
    if (sessionOrderId && ID_PATTERN.test(sessionOrderId)) candidateIds.add(sessionOrderId);

    for (const candidateId of candidateIds) {
      const snap = await db.collection('orders').doc(candidateId).get();
      if (!snap.exists) continue;
      const candidate = snap.data() as Order;
      if (
        candidate.customerId !== user.uid ||
        candidate.orderStatus === 'Cancelled' ||
        !REUSABLE_PAYMENT_STATES.has(candidate.paymentStatus) ||
        !candidate.razorpayOrderId ||
        toPaise(candidate.totalAmount) !== amountInPaise ||
        !sameLineItems(candidate.items, orderItems)
      ) {
        continue;
      }

      // Only reuse a Razorpay order that exists on the CURRENT account/mode and is still payable.
      let gatewayOrder: GatewayOrder | null = null;
      if (candidate.razorpayKeyId === keyId) {
        try {
          gatewayOrder = (await razorpay.orders.fetch(candidate.razorpayOrderId)) as unknown as GatewayOrder;
        } catch (err: any) {
          const kind = classifyGatewayLookupError(err);
          console.warn('[checkout] stored Razorpay order lookup failed', {
            localOrderId: candidate.orderId,
            razorpayOrderId: candidate.razorpayOrderId,
            keyMode,
            classification: kind,
            statusCode: err?.statusCode,
            code: err?.error?.code,
            description: err?.error?.description,
          });
          if (kind === 'auth') {
            throw new HttpError(
              502,
              'PAYMENT_GATEWAY_AUTH_FAILED',
              'Payment gateway rejected the server credentials. Please contact support.',
              { stage: 'verify_existing_order' }
            );
          }
          if (kind === 'unavailable') {
            // State unknown: do not create a second order. The customer can safely retry.
            throw new HttpError(
              503,
              'PAYMENT_GATEWAY_UNAVAILABLE',
              'Razorpay is temporarily unreachable. Please try again in a moment.',
              { stage: 'verify_existing_order' }
            );
          }
          // 'not_found': fall through -> not reusable -> fresh order below.
        }
      }

      const rejectReason = reusableGatewayOrderReason(candidate, keyId, amountInPaise, gatewayOrder);
      if (rejectReason) {
        console.info('[checkout] not reusing stored Razorpay order; creating a new one', {
          localOrderId: candidate.orderId,
          razorpayOrderId: candidate.razorpayOrderId,
          keyMode,
          reason: rejectReason,
        });
        continue;
      }
      console.info('[checkout] reusing Razorpay order', {
        localOrderId: candidate.orderId,
        razorpayOrderId: candidate.razorpayOrderId,
        keyMode,
      });
      const refreshed: Order = { ...candidate, customerDetails, deliveryAddress, updatedAt: now };
      await snap.ref.set({ customerDetails, deliveryAddress, updatedAt: now }, { merge: true });
      await sessionRef.set({ orderId: candidate.orderId, updatedAt: now }, { merge: true });
      return {
        status: 200,
        body: {
          order: refreshed,
          payment: await loadPaymentForOrder(candidate),
          razorpayOrder: { id: candidate.razorpayOrderId, amount: amountInPaise, currency: CURRENCY, keyId },
          priceChangedWarnings,
          reusedExistingOrder: true,
        },
      };
    }

    const orderId = newId('ORD');
    const paymentRecordId = newId('PAY');

    let razorpayOrderId: string;
    try {
      const rzpOrder = await razorpay.orders.create({
        amount: amountInPaise,
        currency: CURRENCY,
        receipt: orderId,
        notes: { localOrderId: orderId, customerId: user.uid },
      });
      razorpayOrderId = String(rzpOrder.id);
      console.info('[checkout] Razorpay order created', {
        localOrderId: orderId,
        razorpayOrderId,
        keyMode,
        amountInPaise,
        status: rzpOrder.status,
      });
    } catch (err: any) {
      const kind = classifyGatewayLookupError(err);
      console.error('[checkout] Razorpay order creation failed', {
        localOrderId: orderId,
        keyMode,
        amountInPaise,
        classification: kind,
        statusCode: err?.statusCode,
        code: err?.error?.code,
        description: err?.error?.description || err?.message,
      });
      if (kind === 'auth') {
        throw new HttpError(
          502,
          'PAYMENT_GATEWAY_AUTH_FAILED',
          'Payment gateway rejected the server credentials. Please contact support.',
          { stage: 'create_order' }
        );
      }
      throw new HttpError(
        502,
        'PAYMENT_GATEWAY_ERROR',
        'Could not start the payment with Razorpay. Please try again.',
        { stage: 'create_order' }
      );
    }

    const order: Order = {
      orderId,
      customerId: user.uid,
      customerDetails,
      deliveryAddress,
      items: orderItems,
      ...pricing,
      ...(coupon && pricing.discount > 0 ? { couponCode: coupon.code } : {}),
      currency: CURRENCY,
      razorpayOrderId,
      razorpayKeyId: keyId,
      paymentStatus: 'PENDING',
      orderStatus: 'Pending Payment',
      paymentRecordId,
      stockDeducted: false,
      createdAt: now,
      updatedAt: now,
    };
    const payment: PaymentRecord = {
      paymentId: paymentRecordId,
      localOrderId: orderId,
      customerId: user.uid,
      razorpayOrderId,
      razorpayPaymentId: '',
      amount: pricing.totalAmount,
      amountInPaise,
      currency: CURRENCY,
      status: 'CREATED',
      signatureVerified: false,
      capturedAt: '',
      createdAt: now,
    };

    const batch = db.batch();
    batch.create(db.collection('orders').doc(orderId), order);
    batch.create(db.collection('payments').doc(paymentRecordId), payment);
    batch.set(sessionRef, { orderId, customerId: user.uid, updatedAt: now }, { merge: true });
    if (body.saveToProfile !== false) {
      batch.set(
        db.collection('users').doc(user.uid),
        {
          uid: user.uid,
          email: user.email,
          name: customerDetails.fullName,
          phone: customerDetails.phone,
          address: deliveryAddress.address,
          city: deliveryAddress.city,
          state: deliveryAddress.state,
          pinCode: deliveryAddress.pinCode,
          role: user.isAdmin ? 'admin' : 'customer',
          updatedAt: now,
        },
        { merge: true }
      );
    }
    await batch.commit();

    return {
      status: 201,
      body: {
        order,
        payment,
        razorpayOrder: { id: razorpayOrderId, amount: amountInPaise, currency: CURRENCY, keyId },
        priceChangedWarnings,
        reusedExistingOrder: false,
      },
    };
  }
});

app.post('/api/payments/create-order', rateLimit(20, 60_000), requireAuth, handleCreateCheckoutOrder);
app.post('/api/orders', rateLimit(20, 60_000), requireAuth, handleCreateCheckoutOrder);

// --- Payment verification --------------------------------------------------------------------

app.post(
  '/api/payments/verify',
  rateLimit(30, 60_000),
  requireAuth,
  asyncHandler<AuthedRequest>(async (req, res) => {
    const body = req.body || {};
    const localOrderId = requireString(body.localOrderId, 'localOrderId', { max: 128, pattern: ID_PATTERN });
    const razorpayOrderId = requireString(body.razorpay_order_id, 'razorpay_order_id', { max: 64 });
    const razorpayPaymentId = requireString(body.razorpay_payment_id, 'razorpay_payment_id', { max: 64 });
    const signature = requireString(body.razorpay_signature, 'razorpay_signature', { max: 128 });

    const db = getDb();
    const { keySecret } = getRazorpayClient();
    const order = await loadOrder(localOrderId);
    assertOrderAccess(order, req.authUser);

    if (order.razorpayOrderId !== razorpayOrderId) {
      throw new HttpError(400, 'ORDER_ID_MISMATCH', 'Razorpay order does not match this order.');
    }

    if (!verifyPaymentSignature(order.razorpayOrderId, razorpayPaymentId, signature, keySecret)) {
      await markPaymentFailed(db, order.orderId, razorpayPaymentId, 'Payment signature verification failed.');
      throw new HttpError(400, 'INVALID_SIGNATURE', 'Payment signature verification failed.');
    }

    if (order.paymentStatus === 'CAPTURED' && order.razorpayPaymentId === razorpayPaymentId) {
      res.json({
        alreadyVerified: true,
        order,
        payment: await loadPaymentForOrder(order),
        message: 'Payment was already verified.',
      });
      return;
    }

    const result = await settleWithGateway(db, order, razorpayPaymentId, 'checkout_callback');
    if (result.state === 'failed') {
      throw new HttpError(400, 'PAYMENT_FAILED', 'Razorpay reports this payment as failed.');
    }
    if (result.state === 'processing') {
      await db
        .collection('orders')
        .doc(order.orderId)
        .set({ paymentStatus: 'PROCESSING', orderStatus: 'Payment Processing', updatedAt: new Date().toISOString() }, { merge: true });
      res.status(202).json({
        alreadyVerified: false,
        order: { ...order, paymentStatus: 'PROCESSING', orderStatus: 'Payment Processing' },
        payment: await loadPaymentForOrder(order),
        message: 'Payment signature verified; awaiting capture confirmation from Razorpay.',
      });
      return;
    }
    res.json({
      alreadyVerified: Boolean(result.alreadyPaid),
      order: result.order,
      payment: result.payment || (await loadPaymentForOrder(result.order)),
      message: 'Payment verified with Razorpay.',
    });
  })
);

/** Asks Razorpay whether an unpaid order has in fact been paid. Never throws. */
async function reconcileWithGateway(db: Firestore, order: Order): Promise<Order> {
  if (
    !['PENDING', 'PROCESSING', 'FAILED'].includes(order.paymentStatus) ||
    !order.razorpayOrderId ||
    !getRazorpayStatus().apiKeysConfigured
  ) {
    return order;
  }
  try {
    const { client } = getRazorpayClient();
    const list = (await client.orders.fetchPayments(order.razorpayOrderId)) as unknown as {
      items?: GatewayPayment[];
    };
    const candidate = (list.items || []).find((p) => p.status === 'captured' || p.status === 'authorized');
    if (candidate) return (await settleWithGateway(db, order, candidate.id, 'status_reconciliation')).order;
  } catch (err: any) {
    console.warn('[payments] reconciliation skipped:', err?.message || err);
  }
  return order;
}

/**
 * Status + reconciliation: if the browser closed before /verify ran and the webhook has not
 * arrived yet, ask Razorpay directly whether the order has a captured payment.
 */
app.get(
  '/api/payments/status/:orderId',
  rateLimit(60, 60_000),
  requireAuth,
  asyncHandler<AuthedRequest>(async (req, res) => {
    const db = getDb();
    let order = await loadOrder(String(req.params.orderId));
    assertOrderAccess(order, req.authUser);

    order = await reconcileWithGateway(db, order);

    res.json({
      order,
      payment: await loadPaymentForOrder(order),
      refunds: await loadRefundsForOrder(order.orderId),
    });
  })
);

// --- Orders ----------------------------------------------------------------------------------

app.get(
  '/api/orders',
  requireAuth,
  asyncHandler<AuthedRequest>(async (req, res) => {
    const snap = await getDb().collection('orders').where('customerId', '==', req.authUser!.uid).get();
    res.json({ orders: snap.docs.map((d) => d.data() as Order).sort(byCreatedDesc) });
  })
);

app.get(
  '/api/orders/:id',
  requireAuth,
  asyncHandler<AuthedRequest>(async (req, res) => {
    const order = await loadOrder(String(req.params.id));
    assertOrderAccess(order, req.authUser);
    res.json({
      order,
      payment: await loadPaymentForOrder(order),
      refunds: await loadRefundsForOrder(order.orderId),
    });
  })
);

/**
 * Customer cancellation. Unpaid orders are simply cancelled; a paid order can be cancelled until
 * packing starts, which refunds it in full and puts the stock back.
 */
app.post(
  '/api/orders/:id/cancel',
  rateLimit(10, 60_000),
  requireAuth,
  asyncHandler<AuthedRequest>(async (req, res) => {
    const db = getDb();
    let order = await loadOrder(String(req.params.id));
    if (order.customerId !== req.authUser!.uid) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order not found.');
    // The customer may have paid seconds ago in another tab.
    order = await reconcileWithGateway(db, order);

    if (['CAPTURED', 'PARTIALLY_REFUNDED'].includes(order.paymentStatus)) {
      const payment = await loadPaymentForOrder(order);
      if (!payment) throw new HttpError(409, 'CANNOT_CANCEL', 'Payment record not found. Please contact support.');
      const result = await issueRefund(db, {
        paymentId: payment.paymentId,
        reason: 'Cancelled by customer',
        onlyIfOrderStatus: ['Confirmed'],
        cancelledBy: 'customer',
      });
      res.json({ order: result.order, refund: result.refund });
      return;
    }

    const ref = db.collection('orders').doc(order.orderId);
    const cancelled = await db.runTransaction(async (tx) => {
      const current = (await tx.get(ref)).data() as Order;
      if (current.orderStatus !== 'Pending Payment' || !['PENDING', 'FAILED'].includes(current.paymentStatus)) {
        throw new HttpError(409, 'CANNOT_CANCEL', `This order is "${current.orderStatus}" and can no longer be cancelled.`);
      }
      const now = new Date().toISOString();
      const next: Order = { ...current, orderStatus: 'Cancelled', cancelledBy: 'customer', cancelledAt: now, updatedAt: now };
      tx.set(ref, next);
      return next;
    });
    sendOrderEmail('cancelled', cancelled);
    res.json({ order: cancelled });
  })
);

// --- Admin -----------------------------------------------------------------------------------

app.get(
  '/api/admin/orders',
  ...requireAdmin,
  asyncHandler(async (_req, res) => {
    const snap = await getDb().collection('orders').orderBy('createdAt', 'desc').limit(500).get();
    res.json({ orders: snap.docs.map((d) => d.data() as Order) });
  })
);

app.get(
  '/api/admin/overview',
  ...requireAdmin,
  asyncHandler(async (_req, res) => {
    const db = getDb();
    await ensureCatalogue(db);
    const [ordersSnap, paymentsSnap, productsSnap, usersSnap, refundsSnap, webhooksSnap] =
      await Promise.all([
        db.collection('orders').orderBy('createdAt', 'desc').limit(500).get(),
        db.collection('payments').orderBy('createdAt', 'desc').limit(500).get(),
        db.collection('products').get(),
        db.collection('users').limit(1000).get(),
        db.collection('refunds').orderBy('createdAt', 'desc').limit(500).get(),
        db.collection('webhookEvents').orderBy('processedAt', 'desc').limit(100).get(),
      ]);
    const orders = ordersSnap.docs.map((d) => d.data() as Order);
    const payments = paymentsSnap.docs.map((d) => d.data() as PaymentRecord);
    const products = productsSnap.docs.map((d) => d.data() as Product);
    const customers = usersSnap.docs.map((d) => d.data() as UserProfile).sort(byCreatedDesc);
    const refunds = refundsSnap.docs.map((d) => d.data() as RefundRecord);
    const webhookEvents = webhooksSnap.docs.map((d) => d.data() as WebhookEventRecord);

    const verified = payments.filter(
      (p) => p.signatureVerified && ['CAPTURED', 'PARTIALLY_REFUNDED', 'REFUNDED', 'REFUND_PROCESSING'].includes(p.status)
    );
    const totalRefundedAmount = refunds
      .filter((r) => r.status === 'PROCESSED')
      .reduce((sum, r) => sum + r.amount, 0);
    const grossVerifiedRevenue = verified.reduce((sum, p) => sum + p.amount, 0);
    const lowStockProducts = products.filter((p) => p.stock <= 20);
    const openStatuses: OrderStatus[] = ['Confirmed', 'Preparing', 'Out for Delivery'];

    res.json({
      stats: {
        totalOrders: orders.length,
        totalRevenue: Math.max(0, grossVerifiedRevenue - totalRefundedAmount),
        grossVerifiedRevenue,
        totalRefundedAmount,
        pendingOrders: orders.filter((o) => openStatuses.includes(o.orderStatus)).length,
        totalCustomers: customers.length,
        lowStockCount: lowStockProducts.length,
      },
      lowStockProducts,
      orders,
      payments,
      refunds,
      webhookEvents,
      customers,
    });
  })
);

app.patch(
  '/api/admin/orders/:id/status',
  ...requireAdmin,
  asyncHandler(async (req, res) => {
    const nextStatus = req.body?.orderStatus as OrderStatus;
    if (!ORDER_STATUSES.includes(nextStatus)) {
      throw new HttpError(400, 'INVALID_INPUT', 'A valid orderStatus is required.');
    }
    const db = getDb();
    const { order, changed } = await db.runTransaction(async (tx) => {
      const ref = db.collection('orders').doc(String(req.params.id));
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order not found.');
      const current = snap.data() as Order;
      if (current.orderStatus === nextStatus) return { order: current, changed: false };

      const fulfilment: OrderStatus[] = ['Preparing', 'Out for Delivery', 'Delivered'];
      if (fulfilment.includes(nextStatus) && !['CAPTURED', 'PARTIALLY_REFUNDED'].includes(current.paymentStatus)) {
        throw new HttpError(400, 'PAYMENT_NOT_CAPTURED', `Cannot move to "${nextStatus}": payment is ${current.paymentStatus}.`);
      }
      const allowed = ALLOWED_STATUS_TRANSITIONS[current.orderStatus] || [];
      if (!allowed.includes(nextStatus)) {
        throw new HttpError(
          400,
          'INVALID_TRANSITION',
          `Cannot change "${current.orderStatus}" to "${nextStatus}". Allowed: ${allowed.join(', ') || 'none'}.` +
            (nextStatus === 'Refund Processing' || nextStatus === 'Refunded' ? ' Use Issue Refund instead.' : '')
        );
      }
      const now = new Date().toISOString();
      const restock = nextStatus === 'Cancelled' ? await prepareRestock(db, tx, current, current.orderStatus) : null;
      const updated: Order = {
        ...current,
        orderStatus: nextStatus,
        updatedAt: now,
        ...(restock ? { stockRestored: true } : {}),
        ...(nextStatus === 'Cancelled' ? { cancelledBy: 'admin' as const, cancelledAt: now } : {}),
      };
      restock?.(now);
      tx.set(ref, updated);
      return { order: updated, changed: true };
    });
    if (changed) {
      if (nextStatus === 'Out for Delivery') sendOrderEmail('out_for_delivery', order);
      if (nextStatus === 'Delivered') sendOrderEmail('delivered', order);
      if (nextStatus === 'Cancelled') sendOrderEmail('cancelled', order);
    }
    res.json({ order });
  })
);

/** Orders whose delivery is finished or abandoned; their delivery details are a historical record. */
const DELIVERY_LOCKED_STATUSES: OrderStatus[] = ['Delivered', 'Cancelled', 'Refund Processing', 'Refunded'];

app.patch(
  '/api/admin/orders/:id/delivery',
  ...requireAdmin,
  asyncHandler<AuthedRequest>(async (req, res) => {
    const orderId = String(req.params.id);
    if (!ID_PATTERN.test(orderId)) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order not found.');
    // Same validation as checkout: name, email, 10-digit phone, address, city, state, 6-digit PIN.
    const { customerDetails, deliveryAddress } = parseCheckoutContact(req.body);
    const db = getDb();
    const order = await db.runTransaction(async (tx) => {
      const ref = db.collection('orders').doc(orderId);
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order not found.');
      const current = snap.data() as Order;
      if (DELIVERY_LOCKED_STATUSES.includes(current.orderStatus)) {
        throw new HttpError(
          400,
          'DELIVERY_LOCKED',
          `Delivery details cannot be changed once an order is "${current.orderStatus}".`
        );
      }
      const now = new Date().toISOString();
      const updated: Order = {
        ...current,
        customerDetails,
        deliveryAddress,
        deliveryUpdatedAt: now,
        deliveryUpdatedBy: req.authUser!.email,
        updatedAt: now,
      };
      tx.set(ref, updated);
      return updated;
    });
    res.json({ order });
  })
);

app.post(
  '/api/payments/:paymentId/refund',
  rateLimit(15, 60_000),
  ...requireAdmin,
  asyncHandler(async (req, res) => {
    const paymentDocId = String(req.params.paymentId);
    if (!ID_PATTERN.test(paymentDocId)) throw new HttpError(404, 'NOT_FOUND', 'Payment record not found.');
    const result = await issueRefund(getDb(), {
      paymentId: paymentDocId,
      reason: sanitizeText(req.body?.reason, 250) || 'Customer requested refund',
      amount: req.body?.amount,
    });
    res.status(201).json(result);
  })
);

app.post(
  '/api/admin/refunds/:id/sync',
  rateLimit(30, 60_000),
  ...requireAdmin,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!ID_PATTERN.test(id)) throw new HttpError(404, 'NOT_FOUND', 'Refund not found.');
    res.json(await syncRefund(getDb(), id));
  })
);

// --- Fallbacks -------------------------------------------------------------------------------

// Every unmatched /api/* request gets JSON, never the SPA's index.html or a text/plain page.
app.all('/api/*', (req, res) => {
  res.status(404).json({ error: `API endpoint not found: ${req.method} ${req.path}`, code: 'API_NOT_FOUND' });
});

app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message, code: err.code, ...(err.extra || {}) });
    return;
  }
  // body-parser errors (malformed JSON, payload too large) carry a status and an expose flag.
  if (err?.type && err?.status && err?.expose) {
    res.status(err.status).json({ error: 'Invalid request body.', code: String(err.type).toUpperCase() });
    return;
  }
  console.error(`[api] ${req.method} ${req.path} failed:`, err?.stack || err);
  res.status(500).json({ error: 'Internal server error. Please try again.', code: 'INTERNAL_ERROR' });
});

export default app;
