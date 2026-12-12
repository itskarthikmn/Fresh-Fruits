// Coupons, delivery area, product images, reviews and wishlist.
import crypto from 'crypto';
import express, { Router } from 'express';
import { FieldValue } from 'firebase-admin/firestore';
import type { Coupon, Order, Product, Review } from '../src/types.ts';
import { requireAdmin, requireAuth, type AuthedRequest } from './auth.ts';
import { COUPON_CODE_PATTERN, ensureCoupons, loadCoupon, parseCoupon } from './coupons.ts';
import { getDb } from './firebaseAdmin.ts';
import { asyncHandler, HttpError, ID_PATTERN, rateLimit } from './http.ts';
import { isDeliverable, loadSettings, parseSettings, PIN_PATTERN } from './settings.ts';

export const shopRoutes = Router();

function idParam(value: unknown, what: string): string {
  const id = String(value);
  if (!ID_PATTERN.test(id)) throw new HttpError(404, 'NOT_FOUND', `${what} not found.`);
  return id;
}

// --- Coupons ---------------------------------------------------------------------------------

shopRoutes.post(
  '/api/coupons/validate',
  rateLimit(20, 60_000),
  asyncHandler(async (req, res) => {
    const coupon = await loadCoupon(getDb(), req.body?.code);
    if (!coupon) throw new HttpError(400, 'INVALID_INPUT', 'Enter a coupon code.');
    res.json({ coupon });
  })
);

shopRoutes.get(
  '/api/admin/coupons',
  ...requireAdmin,
  asyncHandler(async (_req, res) => {
    const db = getDb();
    await ensureCoupons(db);
    const snap = await db.collection('coupons').get();
    res.json({ coupons: snap.docs.map((d) => d.data() as Coupon) });
  })
);

/** Creates or replaces the coupon with this code. */
shopRoutes.put(
  '/api/admin/coupons/:code',
  ...requireAdmin,
  asyncHandler(async (req, res) => {
    const coupon = parseCoupon({ ...req.body, code: req.params.code });
    const db = getDb();
    await ensureCoupons(db);
    await db.collection('coupons').doc(coupon.code).set(coupon);
    res.json({ coupon });
  })
);

shopRoutes.delete(
  '/api/admin/coupons/:code',
  ...requireAdmin,
  asyncHandler(async (req, res) => {
    const code = String(req.params.code).toUpperCase();
    if (!COUPON_CODE_PATTERN.test(code)) throw new HttpError(404, 'NOT_FOUND', 'Coupon not found.');
    const db = getDb();
    await ensureCoupons(db);
    await db.collection('coupons').doc(code).delete();
    res.json({ deleted: true, code });
  })
);

// --- Delivery area ---------------------------------------------------------------------------

shopRoutes.get(
  '/api/delivery/check',
  rateLimit(60, 60_000),
  asyncHandler(async (req, res) => {
    const pinCode = String(req.query.pinCode || '').trim();
    if (!PIN_PATTERN.test(pinCode)) {
      throw new HttpError(400, 'INVALID_INPUT', 'Please enter a valid 6-digit Indian PIN code.');
    }
    res.json({ pinCode, deliverable: isDeliverable(await loadSettings(getDb()), pinCode) });
  })
);

shopRoutes.get(
  '/api/admin/settings',
  ...requireAdmin,
  asyncHandler(async (_req, res) => {
    res.json({ settings: await loadSettings(getDb()) });
  })
);

shopRoutes.put(
  '/api/admin/settings',
  ...requireAdmin,
  asyncHandler(async (req, res) => {
    const settings = parseSettings(req.body);
    await getDb().collection('settings').doc('store').set({ ...settings, updatedAt: new Date().toISOString() });
    res.json({ settings });
  })
);

// --- Product images --------------------------------------------------------------------------
// Stored in Firestore because Firebase Storage needs a billing account. The admin page resizes
// photos to 800x600 first; a Firestore document can hold at most 1 MiB.

const MAX_IMAGE_BYTES = 700 * 1024;

/** Detects the type from the file's own bytes; the browser-supplied type is not trusted. */
export function sniffImageType(data: Buffer): string | null {
  if (data.length < 12) return null;
  if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

shopRoutes.post(
  '/api/admin/images',
  ...requireAdmin,
  express.raw({ type: 'image/*', limit: MAX_IMAGE_BYTES }),
  asyncHandler(async (req, res) => {
    const data = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const contentType = sniffImageType(data);
    if (!contentType) throw new HttpError(400, 'INVALID_IMAGE', 'Please upload a JPEG, PNG or WebP image.');
    const id = crypto.randomBytes(12).toString('hex');
    await getDb()
      .collection('productImages')
      .doc(id)
      .create({ contentType, data, createdAt: new Date().toISOString() });
    res.status(201).json({ imageUrl: `/api/images/${id}` });
  })
);

shopRoutes.get(
  '/api/images/:id',
  asyncHandler(async (req, res) => {
    const snap = await getDb().collection('productImages').doc(idParam(req.params.id, 'Image')).get();
    if (!snap.exists) throw new HttpError(404, 'NOT_FOUND', 'Image not found.');
    const image = snap.data() as { contentType: string; data: Buffer };
    // Ids are random and images never change, so browsers and Vercel's CDN may keep them.
    res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');
    res.setHeader('Content-Type', image.contentType);
    res.end(Buffer.from(image.data));
  })
);

// --- Reviews ---------------------------------------------------------------------------------
// One review per customer and product, only after that product was delivered to them.

type StoredReview = Review & { customerId: string };

const reviewIdFor = (productId: string, uid: string) =>
  crypto.createHash('sha256').update(`${productId}|${uid}`).digest('hex').slice(0, 40);

function publicReview({ customerId: _hidden, ...review }: StoredReview): Review {
  return review;
}

async function hasReceived(uid: string, productId: string): Promise<boolean> {
  const snap = await getDb().collection('orders').where('customerId', '==', uid).get();
  return snap.docs
    .map((d) => d.data() as Order)
    .some((o) => o.orderStatus === 'Delivered' && o.items.some((i) => i.productId === productId));
}

shopRoutes.get(
  '/api/products/:id/reviews',
  asyncHandler(async (req, res) => {
    const productId = idParam(req.params.id, 'Product');
    const snap = await getDb().collection('reviews').where('productId', '==', productId).limit(200).get();
    const reviews = snap.docs
      .map((d) => publicReview(d.data() as StoredReview))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json({ reviews });
  })
);

shopRoutes.get(
  '/api/products/:id/reviews/mine',
  requireAuth,
  asyncHandler<AuthedRequest>(async (req, res) => {
    const productId = idParam(req.params.id, 'Product');
    const uid = req.authUser!.uid;
    const [snap, canReview] = await Promise.all([
      getDb().collection('reviews').doc(reviewIdFor(productId, uid)).get(),
      hasReceived(uid, productId),
    ]);
    res.json({ canReview, review: snap.exists ? publicReview(snap.data() as StoredReview) : null });
  })
);

shopRoutes.put(
  '/api/products/:id/reviews/mine',
  rateLimit(20, 60_000),
  requireAuth,
  asyncHandler<AuthedRequest>(async (req, res) => {
    const productId = idParam(req.params.id, 'Product');
    const user = req.authUser!;
    const rating = Number(req.body?.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      throw new HttpError(400, 'INVALID_INPUT', 'Please choose a rating from 1 to 5 stars.');
    }
    const comment = String(req.body?.comment ?? '').trim().slice(0, 1000);
    if (!(await hasReceived(user.uid, productId))) {
      throw new HttpError(403, 'NOT_PURCHASED', 'You can review a fruit after it has been delivered to you.');
    }

    const db = getDb();
    const profile = (await db.collection('users').doc(user.uid).get()).data();
    // First name only: reviews are public.
    const customerName = String(profile?.name || user.name).trim().split(/\s+/)[0].slice(0, 40) || 'Customer';
    const reviewRef = db.collection('reviews').doc(reviewIdFor(productId, user.uid));
    const productRef = db.collection('products').doc(productId);
    const review = await db.runTransaction(async (tx) => {
      const [reviewSnap, productSnap] = await tx.getAll(reviewRef, productRef);
      if (!productSnap.exists) throw new HttpError(404, 'NOT_FOUND', 'Product not found.');
      const previous = reviewSnap.exists ? (reviewSnap.data() as StoredReview) : null;
      const now = new Date().toISOString();
      const next: StoredReview = {
        reviewId: reviewRef.id,
        productId,
        customerId: user.uid,
        customerName,
        rating,
        comment,
        createdAt: previous?.createdAt || now,
        updatedAt: now,
      };
      const product = productSnap.data() as Product;
      tx.set(reviewRef, next);
      tx.update(productRef, {
        ratingCount: (product.ratingCount || 0) + (previous ? 0 : 1),
        ratingSum: (product.ratingSum || 0) + rating - (previous?.rating || 0),
      });
      return next;
    });
    res.json({ review: publicReview(review) });
  })
);

shopRoutes.get(
  '/api/admin/reviews',
  ...requireAdmin,
  asyncHandler(async (_req, res) => {
    const snap = await getDb().collection('reviews').orderBy('createdAt', 'desc').limit(200).get();
    res.json({ reviews: snap.docs.map((d) => publicReview(d.data() as StoredReview)) });
  })
);

shopRoutes.delete(
  '/api/admin/reviews/:id',
  ...requireAdmin,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const reviewRef = db.collection('reviews').doc(idParam(req.params.id, 'Review'));
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(reviewRef);
      if (!snap.exists) throw new HttpError(404, 'NOT_FOUND', 'Review not found.');
      const review = snap.data() as StoredReview;
      const productSnap = await tx.get(db.collection('products').doc(review.productId));
      tx.delete(reviewRef);
      if (productSnap.exists) {
        const product = productSnap.data() as Product;
        tx.update(productSnap.ref, {
          ratingCount: Math.max(0, (product.ratingCount || 0) - 1),
          ratingSum: Math.max(0, (product.ratingSum || 0) - review.rating),
        });
      }
    });
    res.json({ deleted: true });
  })
);

// --- Wishlist --------------------------------------------------------------------------------

shopRoutes.get(
  '/api/wishlist',
  requireAuth,
  asyncHandler<AuthedRequest>(async (req, res) => {
    const snap = await getDb().collection('wishlists').doc(req.authUser!.uid).get();
    res.json({ productIds: snap.data()?.productIds || [] });
  })
);

shopRoutes.put(
  '/api/wishlist/:productId',
  rateLimit(120, 60_000),
  requireAuth,
  asyncHandler<AuthedRequest>(async (req, res) => {
    const productId = idParam(req.params.productId, 'Product');
    const db = getDb();
    if (!(await db.collection('products').doc(productId).get()).exists) {
      throw new HttpError(404, 'NOT_FOUND', 'Product not found.');
    }
    await db
      .collection('wishlists')
      .doc(req.authUser!.uid)
      .set({ productIds: FieldValue.arrayUnion(productId) }, { merge: true });
    res.json({ productId, saved: true });
  })
);

shopRoutes.delete(
  '/api/wishlist/:productId',
  rateLimit(120, 60_000),
  requireAuth,
  asyncHandler<AuthedRequest>(async (req, res) => {
    const productId = idParam(req.params.productId, 'Product');
    await getDb()
      .collection('wishlists')
      .doc(req.authUser!.uid)
      .set({ productIds: FieldValue.arrayRemove(productId) }, { merge: true });
    res.json({ productId, saved: false });
  })
);
