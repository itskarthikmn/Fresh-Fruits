import crypto from 'crypto';
import type { DocumentReference, Firestore, Transaction } from 'firebase-admin/firestore';
import type { Order, PaymentRecord, Product } from '../src/types.ts';
import { CURRENCY } from './config.ts';
import { sendOrderEmail } from './email.ts';
import { HttpError } from './http.ts';
import { toPaise } from './pricing.ts';
import { getRazorpayClient } from './razorpay.ts';

export type PaymentSource = 'checkout_callback' | 'webhook' | 'status_reconciliation';

/** Subset of a Razorpay payment entity we rely on (from the API or a webhook payload). */
export interface GatewayPayment {
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  status: string;
  error_description?: string | null;
}

async function findPaymentRef(
  db: Firestore,
  tx: Transaction,
  order: Order
): Promise<DocumentReference | null> {
  if (order.paymentRecordId) {
    return db.collection('payments').doc(order.paymentRecordId);
  }
  // Orders written by older builds have no paymentRecordId link.
  const snap = await tx.get(
    db.collection('payments').where('localOrderId', '==', order.orderId).limit(1)
  );
  return snap.empty ? null : snap.docs[0].ref;
}

/** Subset of a Razorpay order entity (GET /v1/orders/:id). */
export interface GatewayOrder {
  id: string;
  amount: number;
  currency: string;
  status: string;
}

/**
 * Decides whether a stored, unpaid local order may hand its existing Razorpay order id to Checkout.
 * Reuse is only safe when the id was created by the SAME key (same account and mode) and Razorpay
 * confirms that order still exists unpaid for the same amount. Anything else — orders created with
 * Test keys or by the removed sandbox, or missing on this account — must get a fresh Razorpay order,
 * otherwise Checkout fails with "The id provided does not exist".
 */
export function reusableGatewayOrderReason(
  candidate: Pick<Order, 'razorpayOrderId' | 'razorpayKeyId'>,
  currentKeyId: string,
  expectedPaise: number,
  gatewayOrder: GatewayOrder | null
): string | null {
  if (!candidate.razorpayOrderId) return 'no_razorpay_order_id';
  if (!candidate.razorpayKeyId) return 'created_by_unknown_key';
  if (candidate.razorpayKeyId !== currentKeyId) return 'created_by_different_key';
  if (!gatewayOrder) return 'not_found_on_gateway';
  if (gatewayOrder.id !== candidate.razorpayOrderId) return 'gateway_id_mismatch';
  if (gatewayOrder.status === 'paid') return 'gateway_order_already_paid';
  if (gatewayOrder.status !== 'created' && gatewayOrder.status !== 'attempted') {
    return `gateway_status_${gatewayOrder.status}`;
  }
  if (Number(gatewayOrder.amount) !== expectedPaise) return 'gateway_amount_mismatch';
  if (gatewayOrder.currency !== CURRENCY) return 'gateway_currency_mismatch';
  return null; // reusable
}

/** Firestore id of the checkout session for one customer + exact cart + amount (server-derived). */
export function checkoutSessionId(
  customerUid: string,
  items: Array<Pick<Order['items'][number], 'productId' | 'quantity' | 'unitPrice'>>,
  amountInPaise: number
): string {
  const cartSignature = items
    .map((l) => `${l.productId}:${l.quantity}:${l.unitPrice}`)
    .sort()
    .join('|');
  return crypto.createHash('sha256').update(`${customerUid}|${cartSignature}|${amountInPaise}`).digest('hex');
}

/**
 * Classifies a failed Razorpay order lookup (GET /v1/orders/:id):
 *  - 'not_found':   Razorpay answered 400/404 for this id (e.g. "The id provided does not exist").
 *                   The stored id is unusable on this account -> safe to create a fresh order.
 *  - 'auth':        401/403 -> credentials problem. Creating another order would fail too; report it.
 *  - 'unavailable': network error, timeout, 429 or 5xx -> state unknown. Do NOT create another
 *                   order (the stored one may still be valid); fail and let the customer retry.
 */
export function classifyGatewayLookupError(err: any): 'not_found' | 'auth' | 'unavailable' {
  const status = Number(err?.statusCode ?? err?.status ?? 0);
  if (status === 400 || status === 404) return 'not_found';
  if (status === 401 || status === 403) return 'auth';
  return 'unavailable';
}

/** Throws unless a gateway payment really belongs to this order, in INR, for the exact amount. */
export function assertGatewayPaymentMatchesOrder(order: Order, payment: GatewayPayment): void {
  if (payment.order_id !== order.razorpayOrderId) {
    throw new HttpError(400, 'ORDER_ID_MISMATCH', 'Payment does not belong to this order.');
  }
  if (payment.currency !== CURRENCY) {
    throw new HttpError(400, 'CURRENCY_MISMATCH', 'Unexpected payment currency.');
  }
  const expected = toPaise(order.totalAmount);
  if (Number(payment.amount) !== expected) {
    throw new HttpError(
      400,
      'AMOUNT_MISMATCH',
      `Payment amount mismatch: expected ${expected} paise, gateway reported ${payment.amount} paise.`
    );
  }
}

/**
 * Atomically marks an order paid. Idempotent: safe to call from the checkout callback, the
 * webhook and status reconciliation in any order or any number of times. Stock is deducted
 * exactly once (guarded by order.stockDeducted inside the transaction).
 *
 * Callers MUST have verified the payment with Razorpay (captured, matching order and amount).
 */
export async function markOrderPaid(
  db: Firestore,
  orderId: string,
  razorpayPaymentId: string,
  source: PaymentSource
): Promise<{ order: Order; payment: PaymentRecord | null; alreadyPaid: boolean }> {
  const result = await db.runTransaction(async (tx) => {
    const orderRef = db.collection('orders').doc(orderId);
    const orderSnap = await tx.get(orderRef);
    if (!orderSnap.exists) {
      throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order not found.');
    }
    const order = orderSnap.data() as Order;
    const paymentRef = await findPaymentRef(db, tx, order);
    const paymentSnap = paymentRef ? await tx.get(paymentRef) : null;
    const payment = paymentSnap?.exists ? (paymentSnap.data() as PaymentRecord) : null;

    const settled = ['CAPTURED', 'REFUND_PROCESSING', 'PARTIALLY_REFUNDED', 'REFUNDED'];
    if (settled.includes(order.paymentStatus)) {
      if (order.razorpayPaymentId && order.razorpayPaymentId !== razorpayPaymentId) {
        console.warn(
          `[payments] order ${orderId} already paid by ${order.razorpayPaymentId}; ` +
            `second payment ${razorpayPaymentId} reported via ${source} needs manual refund review`
        );
      }
      return { order, payment, alreadyPaid: true };
    }

    // Reads first (Firestore transactions require all reads before writes).
    const productRefs = order.items.map((line) => db.collection('products').doc(line.productId));
    // A payment that arrives after the order was cancelled must not take stock; it needs a refund.
    const cancelled = order.orderStatus === 'Cancelled';
    const deductStock = !order.stockDeducted && !cancelled;
    const productSnaps = deductStock && productRefs.length > 0 ? await tx.getAll(...productRefs) : [];
    const stockDeductions: Record<string, number> = {};

    const now = new Date().toISOString();
    if (deductStock) {
      productSnaps.forEach((snap, idx) => {
        if (!snap.exists) return;
        const product = snap.data() as Product;
        const qty = order.items[idx].quantity;
        if (product.stock < qty) {
          // The customer has already paid; never reject a captured payment. Flag for the admin.
          console.warn(
            `[payments] stock for ${product.id} is ${product.stock} but paid order ${orderId} needs ${qty}`
          );
        }
        const taken = Math.min(qty, Math.max(0, product.stock));
        stockDeductions[product.id] = taken;
        tx.update(snap.ref, { stock: product.stock - taken, updatedAt: now });
      });
    }

    const updatedOrder: Order = {
      ...order,
      paymentStatus: 'CAPTURED',
      orderStatus:
        order.orderStatus === 'Pending Payment' || order.orderStatus === 'Payment Processing'
          ? 'Confirmed'
          : order.orderStatus,
      razorpayPaymentId,
      paidAt: now,
      stockDeducted: order.stockDeducted || deductStock,
      ...(deductStock ? { stockDeductions } : {}),
      updatedAt: now,
    };
    tx.set(orderRef, updatedOrder);

    let updatedPayment: PaymentRecord | null = null;
    if (paymentRef && payment) {
      updatedPayment = {
        ...payment,
        razorpayPaymentId,
        status: 'CAPTURED',
        signatureVerified: true,
        capturedAt: payment.capturedAt || now,
      };
      delete updatedPayment.failureReason;
      tx.set(paymentRef, updatedPayment);
    }

    return { order: updatedOrder, payment: updatedPayment, alreadyPaid: false };
  });
  // Logged after commit: the transaction body may run several times under contention.
  if (!result.alreadyPaid) {
    console.log(`[payments] order ${orderId} marked paid (${razorpayPaymentId}) via ${source}`);
    if (result.order.orderStatus === 'Cancelled') {
      console.warn(`[payments] order ${orderId} was paid after it was cancelled; refund it from the admin page`);
    } else {
      sendOrderEmail('confirmed', result.order);
    }
  }
  return result;
}

/** Records a failed attempt. Never downgrades an order that is already paid. */
export async function markPaymentFailed(
  db: Firestore,
  orderId: string,
  razorpayPaymentId: string,
  reason: string
): Promise<{ order: Order | null; ignored: boolean }> {
  return db.runTransaction(async (tx) => {
    const orderRef = db.collection('orders').doc(orderId);
    const orderSnap = await tx.get(orderRef);
    if (!orderSnap.exists) return { order: null, ignored: true };
    const order = orderSnap.data() as Order;
    if (order.paymentStatus !== 'PENDING' && order.paymentStatus !== 'PROCESSING' && order.paymentStatus !== 'FAILED') {
      return { order, ignored: true };
    }
    const paymentRef = await findPaymentRef(db, tx, order);
    const now = new Date().toISOString();
    const updatedOrder: Order = {
      ...order,
      paymentStatus: 'FAILED',
      orderStatus: order.orderStatus === 'Cancelled' ? 'Cancelled' : 'Pending Payment',
      updatedAt: now,
    };
    tx.set(orderRef, updatedOrder);
    if (paymentRef) {
      tx.set(
        paymentRef,
        {
          razorpayPaymentId: razorpayPaymentId || '',
          status: 'FAILED',
          signatureVerified: false,
          failureReason: reason.slice(0, 300),
        },
        { merge: true }
      );
    }
    return { order: updatedOrder, ignored: false };
  });
}

/**
 * Independently confirms a payment with Razorpay and settles the order:
 *  - captured  -> mark paid
 *  - authorized -> capture for the exact order amount, then mark paid
 *  - failed    -> record failure
 *  - otherwise -> leave as processing
 */
export async function settleWithGateway(
  db: Firestore,
  order: Order,
  razorpayPaymentId: string,
  source: PaymentSource
): Promise<{ order: Order; payment: PaymentRecord | null; state: 'paid' | 'failed' | 'processing'; alreadyPaid?: boolean }> {
  const { client } = getRazorpayClient();
  let gatewayPayment: GatewayPayment;
  try {
    gatewayPayment = (await client.payments.fetch(razorpayPaymentId)) as unknown as GatewayPayment;
  } catch (err: any) {
    if (err?.statusCode === 400 || err?.statusCode === 404) {
      throw new HttpError(400, 'PAYMENT_NOT_FOUND', 'Razorpay has no record of this payment.');
    }
    throw new HttpError(502, 'PAYMENT_GATEWAY_ERROR', 'Could not confirm the payment with Razorpay. Please retry shortly.');
  }
  assertGatewayPaymentMatchesOrder(order, gatewayPayment);

  if (gatewayPayment.status === 'authorized') {
    gatewayPayment = (await client.payments.capture(
      razorpayPaymentId,
      toPaise(order.totalAmount),
      CURRENCY
    )) as unknown as GatewayPayment;
  }

  if (gatewayPayment.status === 'captured') {
    const result = await markOrderPaid(db, order.orderId, razorpayPaymentId, source);
    return { ...result, state: 'paid' };
  }

  if (gatewayPayment.status === 'failed') {
    const failed = await markPaymentFailed(
      db,
      order.orderId,
      razorpayPaymentId,
      gatewayPayment.error_description || 'Payment failed at Razorpay.'
    );
    return { order: failed.order || order, payment: null, state: 'failed' };
  }

  return { order, payment: null, state: 'processing' };
}
