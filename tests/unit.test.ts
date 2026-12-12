import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { isLegacyImageUrl } from '../server/catalogue.ts';
import { buildOrderEmail } from '../server/email.ts';
import { assertGatewayPaymentMatchesOrder } from '../server/payments.ts';
import { calculateServerPricing, toPaise } from '../server/pricing.ts';
import { verifyPaymentSignature, verifyWebhookSignature } from '../server/razorpay.ts';
import { HERO_BANNER_IMAGE, SEED_PRODUCTS } from '../src/data/seedProducts.ts';
import { couponDiscount } from '../src/lib/coupons.ts';
import type { Coupon, Order } from '../src/types.ts';

const SECRET = 'unit_test_key_secret';
const FRESH10: Coupon = { code: 'FRESH10', type: 'percent', value: 10, minSubtotal: 300, maxDiscount: 0, active: true, expiresAt: '' };
const ORCHARD50: Coupon = { code: 'ORCHARD50', type: 'flat', value: 50, minSubtotal: 500, maxDiscount: 0, active: true, expiresAt: '' };

test('payment signature: valid HMAC-SHA256(order|payment) is accepted', () => {
  const sig = crypto.createHmac('sha256', SECRET).update('order_ABC|pay_XYZ').digest('hex');
  assert.equal(verifyPaymentSignature('order_ABC', 'pay_XYZ', sig, SECRET), true);
});

test('payment signature: tampered, swapped, truncated, non-hex and empty-secret are rejected', () => {
  const sig = crypto.createHmac('sha256', SECRET).update('order_ABC|pay_XYZ').digest('hex');
  assert.equal(verifyPaymentSignature('order_ABC', 'pay_OTHER', sig, SECRET), false);
  assert.equal(verifyPaymentSignature('order_OTHER', 'pay_XYZ', sig, SECRET), false);
  assert.equal(verifyPaymentSignature('order_ABC', 'pay_XYZ', sig.slice(0, 40), SECRET), false);
  assert.equal(verifyPaymentSignature('order_ABC', 'pay_XYZ', 'z'.repeat(64), SECRET), false);
  assert.equal(verifyPaymentSignature('order_ABC', 'pay_XYZ', sig, 'wrong_secret'), false);
  assert.equal(verifyPaymentSignature('order_ABC', 'pay_XYZ', sig, ''), false);
});

test('webhook signature is computed over the exact raw bytes', () => {
  const raw = Buffer.from('{"event":"payment.captured","x":1}');
  const sig = crypto.createHmac('sha256', 'whsec').update(raw).digest('hex');
  assert.equal(verifyWebhookSignature(raw, sig, 'whsec'), true);
  // Re-serialised JSON (different whitespace) must not verify.
  const reserialised = Buffer.from(JSON.stringify(JSON.parse(raw.toString()), null, 1));
  assert.equal(verifyWebhookSignature(reserialised, sig, 'whsec'), false);
  assert.equal(verifyWebhookSignature(raw, sig, ''), false);
});

test('server pricing: free delivery, coupons and paise conversion', () => {
  const apple = { ...SEED_PRODUCTS[0], price: 180 };
  assert.deepEqual(calculateServerPricing([{ product: apple, quantity: 1 }]), {
    subtotal: 180, deliveryFee: 0, discount: 0, totalAmount: 180,
  });
  assert.deepEqual(calculateServerPricing([{ product: apple, quantity: 2 }], FRESH10), {
    subtotal: 360, deliveryFee: 0, discount: 36, totalAmount: 324,
  });
  assert.deepEqual(calculateServerPricing([{ product: apple, quantity: 3 }], ORCHARD50), {
    subtotal: 540, deliveryFee: 0, discount: 50, totalAmount: 490,
  });
  // Nothing purchasable -> ₹0, never the ₹1 Razorpay minimum.
  assert.deepEqual(calculateServerPricing([]), {
    subtotal: 0, deliveryFee: 0, discount: 0, totalAmount: 0,
  });
  assert.deepEqual(calculateServerPricing([], FRESH10), {
    subtotal: 0, deliveryFee: 0, discount: 0, totalAmount: 0,
  });
  assert.equal(toPaise(354), 35400);
});

test('coupon discount: minimum order, cap, and never more than the subtotal', () => {
  assert.equal(couponDiscount(FRESH10, 299), 0);
  assert.equal(couponDiscount(FRESH10, 300), 30);
  assert.equal(couponDiscount({ ...FRESH10, maxDiscount: 40 }, 1000), 40);
  assert.equal(couponDiscount({ ...ORCHARD50, minSubtotal: 0 }, 20), 20);
  assert.equal(couponDiscount(null, 1000), 0);
});

test('order email: customer input is escaped in HTML', () => {
  const order = {
    orderId: 'ORD-1', items: [], discount: 0, totalAmount: 100, paymentStatus: 'CAPTURED',
    customerDetails: { fullName: '<img src=x onerror=alert(1)>', email: 'a@example.com', phone: '' },
    deliveryAddress: { address: '<b>1</b>', city: 'C', state: 'S', pinCode: '560001' },
  } as unknown as Order;
  const mail = buildOrderEmail('confirmed', order);
  assert.equal(mail.to, 'a@example.com');
  assert.ok(!mail.html.includes('<img'));
  assert.ok(!mail.html.includes('<b>1</b>'));
});

test('gateway payment must match order id, currency and exact amount', () => {
  const order = { razorpayOrderId: 'order_1', totalAmount: 210 } as Order;
  const ok = { id: 'pay_1', order_id: 'order_1', amount: 21000, currency: 'INR', status: 'captured' };
  assert.doesNotThrow(() => assertGatewayPaymentMatchesOrder(order, ok));
  assert.throws(() => assertGatewayPaymentMatchesOrder(order, { ...ok, amount: 20999 }), /amount mismatch/i);
  assert.throws(() => assertGatewayPaymentMatchesOrder(order, { ...ok, order_id: 'order_2' }), /does not belong/);
  assert.throws(() => assertGatewayPaymentMatchesOrder(order, { ...ok, currency: 'USD' }), /currency/i);
});

test('all 12 products have distinct images that exist in public/', () => {
  assert.equal(SEED_PRODUCTS.length, 12);
  const urls = SEED_PRODUCTS.map((p) => p.imageUrl);
  assert.equal(new Set(urls).size, 12, 'image URLs must be unique per product');
  for (const p of SEED_PRODUCTS) {
    assert.equal(p.imageUrl, `/images/products/${p.id}.jpg`);
    const file = path.join(process.cwd(), 'public', p.imageUrl);
    assert.ok(fs.existsSync(file), `missing ${file}`);
    assert.ok(fs.statSync(file).size < 200 * 1024, `${p.imageUrl} should be optimised (<200KB)`);
  }
  assert.ok(fs.existsSync(path.join(process.cwd(), 'public', HERO_BANNER_IMAGE)));
});

test('legacy image references are detected for migration', () => {
  assert.equal(isLegacyImageUrl('/src/assets/images/product_kashmir_apples_1.jpg'), true);
  assert.equal(isLegacyImageUrl('fruit://kiwi'), true);
  assert.equal(isLegacyImageUrl(''), true);
  assert.equal(isLegacyImageUrl('/images/products/kiwi.jpg'), false);
});

test('stored Razorpay order is reused only when same key and still payable on the gateway', async () => {
  const { reusableGatewayOrderReason } = await import('../server/payments.ts');
  const live = 'rzp_live_ABC123';
  const gw = { id: 'order_L1', amount: 21000, currency: 'INR', status: 'created' };
  const stored = { razorpayOrderId: 'order_L1', razorpayKeyId: live };
  assert.equal(reusableGatewayOrderReason(stored, live, 21000, gw), null);
  assert.equal(reusableGatewayOrderReason(stored, live, 21000, { ...gw, status: 'attempted' }), null);
  // Orders from before key tracking (Test mode / removed sandbox) are never reused.
  assert.equal(reusableGatewayOrderReason({ razorpayOrderId: 'order_T1' }, live, 21000, null), 'created_by_unknown_key');
  assert.equal(reusableGatewayOrderReason({ razorpayOrderId: 'order_test_ab12' }, live, 21000, gw), 'created_by_unknown_key');
  assert.equal(reusableGatewayOrderReason({ ...stored, razorpayKeyId: 'rzp_test_XYZ' }, live, 21000, gw), 'created_by_different_key');
  assert.equal(reusableGatewayOrderReason(stored, live, 21000, null), 'not_found_on_gateway');
  assert.equal(reusableGatewayOrderReason(stored, live, 21000, { ...gw, status: 'paid' }), 'gateway_order_already_paid');
  assert.equal(reusableGatewayOrderReason(stored, live, 22000, gw), 'gateway_amount_mismatch');
  assert.equal(reusableGatewayOrderReason(stored, live, 21000, { ...gw, id: 'order_X' }), 'gateway_id_mismatch');
});

test('Razorpay lookup errors: only 400/404 allow a fresh order; auth/network/5xx fail safely', async () => {
  const { classifyGatewayLookupError } = await import('../server/payments.ts');
  const rz = (statusCode: number) => ({ statusCode, error: { code: 'X', description: 'y' } });
  assert.equal(classifyGatewayLookupError(rz(400)), 'not_found');
  assert.equal(classifyGatewayLookupError(rz(404)), 'not_found');
  assert.equal(classifyGatewayLookupError(rz(401)), 'auth');
  assert.equal(classifyGatewayLookupError(rz(403)), 'auth');
  assert.equal(classifyGatewayLookupError(rz(429)), 'unavailable');
  assert.equal(classifyGatewayLookupError(rz(500)), 'unavailable');
  assert.equal(classifyGatewayLookupError(rz(503)), 'unavailable');
  assert.equal(classifyGatewayLookupError(Object.assign(new Error('fetch failed'), { code: 'ECONNRESET' })), 'unavailable');
  assert.equal(classifyGatewayLookupError(undefined), 'unavailable');
});
