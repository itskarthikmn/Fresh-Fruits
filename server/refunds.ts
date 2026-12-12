import type { Firestore } from 'firebase-admin/firestore';
import type { Order, OrderStatus, PaymentRecord, RefundRecord } from '../src/types.ts';
import { sendOrderEmail } from './email.ts';
import { HttpError, newId } from './http.ts';
import { prepareRestock } from './inventory.ts';
import { toPaise } from './pricing.ts';
import { getRazorpayClient } from './razorpay.ts';

/** Subset of a Razorpay refund entity (from the API or a refund.* webhook). */
export interface GatewayRefund {
  id: string;
  payment_id: string;
  amount: number;
  status: string; // pending | processed | failed
  notes?: Record<string, string> | unknown[];
}

const isAccepted = (r: RefundRecord) => r.razorpayRefundId !== 'pending' && r.razorpayRefundId !== 'failed';

function paymentStatusFor(refunded: number, amount: number): 'CAPTURED' | 'PARTIALLY_REFUNDED' | 'REFUNDED' {
  if (refunded <= 0) return 'CAPTURED';
  return refunded >= amount ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
}

/**
 * Records what Razorpay says about one of our refunds. Idempotent and order-independent: the API
 * response, refund.* webhooks and a manual re-check can all call it, in any order, repeatedly.
 * Pass `null` when Razorpay never accepted the refund.
 */
export async function settleRefund(
  db: Firestore,
  refundId: string,
  gateway: Pick<GatewayRefund, 'id' | 'status'> | null
): Promise<{ refund: RefundRecord; payment: PaymentRecord; order: Order }> {
  const refundRef = db.collection('refunds').doc(refundId);
  const result = await db.runTransaction(async (tx) => {
    const refundSnap = await tx.get(refundRef);
    if (!refundSnap.exists) throw new HttpError(404, 'NOT_FOUND', 'Refund not found.');
    const refund = refundSnap.data() as RefundRecord;
    const paymentRef = db.collection('payments').doc(refund.paymentId);
    const orderRef = db.collection('orders').doc(refund.localOrderId);
    const [paymentSnap, orderSnap] = await tx.getAll(paymentRef, orderRef);
    if (!paymentSnap.exists || !orderSnap.exists) {
      throw new HttpError(404, 'NOT_FOUND', 'The payment or order for this refund no longer exists.');
    }
    const payment = paymentSnap.data() as PaymentRecord;
    const order = orderSnap.data() as Order;
    const unchanged = { refund, payment, order, newlyAccepted: false };

    const failed = !gateway || gateway.status === 'failed';
    // Final states never change (a late "pending"/"processed" event must not undo them).
    if (refund.status === 'FAILED' || (refund.status === 'PROCESSED' && !failed)) return unchanged;

    const now = new Date().toISOString();
    const accepted = isAccepted(refund);
    const refundedBefore = Number(payment.refundedAmount || 0);
    const previousStatus = refund.previousOrderStatus || 'Confirmed';

    if (!failed) {
      const nextRefund: RefundRecord = {
        ...refund,
        razorpayRefundId: gateway!.id,
        status: gateway!.status === 'processed' ? 'PROCESSED' : 'PENDING',
        updatedAt: now,
      };
      if (accepted) {
        tx.set(refundRef, nextRefund);
        return { ...unchanged, refund: nextRefund };
      }
      const refundedAmount = refundedBefore + refund.amount;
      const status = paymentStatusFor(refundedAmount, payment.amount);
      const full = status === 'REFUNDED';
      const restock = full ? await prepareRestock(db, tx, order, previousStatus) : null;

      const nextPayment: PaymentRecord = { ...payment, status, refundedAmount };
      const nextOrder: Order = {
        ...order,
        paymentStatus: status,
        orderStatus: full ? 'Refunded' : previousStatus,
        updatedAt: now,
        ...(restock ? { stockRestored: true } : {}),
        ...(refund.cancelledBy ? { cancelledBy: refund.cancelledBy, cancelledAt: now } : {}),
      };
      restock?.(now);
      tx.set(refundRef, nextRefund);
      tx.set(paymentRef, nextPayment);
      tx.set(orderRef, nextOrder);
      return { refund: nextRefund, payment: nextPayment, order: nextOrder, newlyAccepted: true };
    }

    // Failed: give the money back to the payment's refundable balance.
    const refundedAmount = accepted ? Math.max(0, refundedBefore - refund.amount) : refundedBefore;
    const status = paymentStatusFor(refundedAmount, payment.amount);
    const nextRefund: RefundRecord = {
      ...refund,
      razorpayRefundId: accepted ? refund.razorpayRefundId : 'failed',
      status: 'FAILED',
      updatedAt: now,
    };
    const nextPayment: PaymentRecord = { ...payment, status, refundedAmount };
    let orderStatus: OrderStatus = order.orderStatus;
    if (orderStatus === 'Refunded' || orderStatus === 'Refund Processing') {
      // Stock already went back on sale -> the order cannot resume; it stays cancelled, refund due.
      orderStatus = order.stockRestored || order.cancelledAt ? 'Cancelled' : previousStatus;
    }
    const nextOrder: Order = { ...order, paymentStatus: status, orderStatus, updatedAt: now };
    tx.set(refundRef, nextRefund);
    tx.set(paymentRef, nextPayment);
    tx.set(orderRef, nextOrder);
    return { refund: nextRefund, payment: nextPayment, order: nextOrder, newlyAccepted: false };
  });

  const { newlyAccepted, ...rest } = result;
  if (newlyAccepted) sendOrderEmail('refunded', rest.order, { refundAmount: rest.refund.amount });
  return rest;
}

/** Looks for a refund we asked for but whose API response we never received. */
async function findOnGateway(refund: RefundRecord, razorpayPaymentId: string): Promise<GatewayRefund | null> {
  const { client } = getRazorpayClient();
  const list = (await client.payments.fetchMultipleRefund(razorpayPaymentId, { count: 100 })) as unknown as {
    items?: GatewayRefund[];
  };
  return (
    (list.items || []).find(
      (r) => !Array.isArray(r.notes) && r.notes?.localRefundId === refund.refundId
    ) || null
  );
}

export interface IssueRefundOptions {
  paymentId: string;
  reason: string;
  /** Rupees; omit to refund the full remaining balance. */
  amount?: number;
  /** Customer cancellation: the order must still be in one of these states. */
  onlyIfOrderStatus?: OrderStatus[];
  cancelledBy?: 'customer';
}

export async function issueRefund(db: Firestore, options: IssueRefundOptions) {
  const { client } = getRazorpayClient();
  const paymentRef = db.collection('payments').doc(options.paymentId);

  // Step 1: reserve the refund inside a transaction (prevents concurrent duplicate refunds).
  const { payment, refund } = await db.runTransaction(async (tx) => {
    const paySnap = await tx.get(paymentRef);
    if (!paySnap.exists) throw new HttpError(404, 'NOT_FOUND', 'Payment record not found.');
    const payment = paySnap.data() as PaymentRecord;
    if (!payment.signatureVerified || !payment.razorpayPaymentId) {
      throw new HttpError(400, 'NOT_REFUNDABLE', 'Only verified, captured payments can be refunded.');
    }
    if (payment.status !== 'CAPTURED' && payment.status !== 'PARTIALLY_REFUNDED') {
      throw new HttpError(400, 'NOT_REFUNDABLE', `Payment is ${payment.status} and cannot be refunded.`);
    }
    const orderRef = db.collection('orders').doc(payment.localOrderId);
    const orderSnap = await tx.get(orderRef);
    if (!orderSnap.exists) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Associated order not found.');
    const previousOrderStatus = (orderSnap.data() as Order).orderStatus;
    if (options.onlyIfOrderStatus && !options.onlyIfOrderStatus.includes(previousOrderStatus)) {
      throw new HttpError(409, 'CANNOT_CANCEL', `This order is already "${previousOrderStatus}" and can no longer be cancelled.`);
    }

    const remaining = payment.amount - Number(payment.refundedAmount || 0);
    const requested = options.amount !== undefined ? Math.round(Number(options.amount)) : remaining;
    if (!Number.isFinite(requested) || requested <= 0 || requested > remaining) {
      throw new HttpError(400, 'INVALID_INPUT', `Invalid refund amount. Maximum refundable balance is ₹${remaining}.`);
    }
    const now = new Date().toISOString();
    const refund: RefundRecord = {
      refundId: newId('RFND'),
      paymentId: payment.paymentId,
      localOrderId: payment.localOrderId,
      razorpayRefundId: 'pending',
      amount: requested,
      reason: options.reason,
      status: 'PENDING',
      createdAt: now,
      previousOrderStatus,
      ...(options.cancelledBy ? { cancelledBy: options.cancelledBy } : {}),
    };
    tx.update(paymentRef, { status: 'REFUND_PROCESSING' });
    tx.update(orderRef, { paymentStatus: 'REFUND_PROCESSING', orderStatus: 'Refund Processing', updatedAt: now });
    tx.create(db.collection('refunds').doc(refund.refundId), refund);
    return { payment, refund };
  });

  // Step 2: call Razorpay outside the transaction, then record the outcome.
  let gateway: GatewayRefund;
  try {
    gateway = (await client.payments.refund(payment.razorpayPaymentId, {
      amount: toPaise(refund.amount),
      notes: { reason: refund.reason, localOrderId: refund.localOrderId, localRefundId: refund.refundId },
    })) as unknown as GatewayRefund;
  } catch (err: any) {
    const status = Number(err?.statusCode || 0);
    if (status < 400 || status >= 500) {
      // Timeout / network / 5xx: the refund may exist. Leave it pending instead of guessing, so
      // the customer cannot be refunded twice. The webhook or "Check status" resolves it.
      console.error('[refunds] outcome unknown', { refundId: refund.refundId, message: err?.message });
      throw new HttpError(
        502,
        'REFUND_STATUS_UNKNOWN',
        'Razorpay did not confirm the refund in time. It is marked Pending and will be re-checked; do not refund again.'
      );
    }
    await settleRefund(db, refund.refundId, null);
    throw new HttpError(502, 'REFUND_FAILED', err?.error?.description || 'Razorpay refused the refund.');
  }
  const result = await settleRefund(db, refund.refundId, gateway);
  if (result.refund.status === 'FAILED') {
    throw new HttpError(502, 'REFUND_FAILED', 'Razorpay reports this refund as failed.');
  }
  return result;
}

/** Asks Razorpay for the current state of a pending refund (admin "Check status"). */
export async function syncRefund(db: Firestore, refundId: string) {
  const snap = await db.collection('refunds').doc(refundId).get();
  if (!snap.exists) throw new HttpError(404, 'NOT_FOUND', 'Refund not found.');
  const refund = snap.data() as RefundRecord;
  const { client } = getRazorpayClient();
  let gateway: GatewayRefund | null;
  try {
    if (isAccepted(refund)) {
      gateway = (await client.refunds.fetch(refund.razorpayRefundId)) as unknown as GatewayRefund;
    } else {
      const paySnap = await db.collection('payments').doc(refund.paymentId).get();
      gateway = await findOnGateway(refund, String(paySnap.data()?.razorpayPaymentId || ''));
    }
  } catch (err: any) {
    throw new HttpError(502, 'PAYMENT_GATEWAY_ERROR', err?.error?.description || 'Could not reach Razorpay. Please try again.');
  }
  // No trace on Razorpay: only give up once the original request cannot still be in flight.
  if (!gateway && Date.now() - Date.parse(refund.createdAt) < 2 * 60_000) {
    throw new HttpError(409, 'REFUND_IN_PROGRESS', 'This refund was just requested. Check again in two minutes.');
  }
  return settleRefund(db, refundId, gateway);
}

/** Applies a refund.* webhook. Returns null if the refund was not created by this shop's admin. */
export async function settleRefundFromWebhook(db: Firestore, entity: GatewayRefund) {
  const refunds = db.collection('refunds');
  const localId = !Array.isArray(entity.notes) ? String(entity.notes?.localRefundId || '') : '';
  let refund: RefundRecord | undefined;
  if (/^[A-Za-z0-9_-]{1,128}$/.test(localId)) {
    refund = (await refunds.doc(localId).get()).data() as RefundRecord | undefined;
  }
  if (!refund && entity.id) {
    const snap = await refunds.where('razorpayRefundId', '==', entity.id).limit(1).get();
    refund = snap.docs[0]?.data() as RefundRecord | undefined;
  }
  if (!refund) return null;
  const payment = (await db.collection('payments').doc(refund.paymentId).get()).data() as PaymentRecord | undefined;
  if (payment?.razorpayPaymentId !== entity.payment_id || Number(entity.amount) !== toPaise(refund.amount)) {
    throw new HttpError(400, 'REFUND_MISMATCH', 'Refund does not match the recorded payment or amount.');
  }
  return settleRefund(db, refund.refundId, entity);
}
