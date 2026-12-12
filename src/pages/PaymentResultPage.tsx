import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { orderService } from '../services/orderService';
import { Order, PaymentRecord, RefundRecord } from '../types';

export const PaymentResultPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const orderId = searchParams.get('orderId') || '';
  const errorParam = searchParams.get('error');
  const dismissedParam = searchParams.get('dismissed') === 'true';
  const recoveredViaWebhook = searchParams.get('recoveredViaWebhook') === 'true';

  const [order, setOrder] = useState<Order | null>(null);
  const [payment, setPayment] = useState<PaymentRecord | undefined>(undefined);
  const [refunds, setRefunds] = useState<RefundRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadStatus = useCallback(async () => {
    if (!orderId) {
      setLoading(false);
      return;
    }
    try {
      const data = await orderService.refreshPaymentStatus(orderId);
      setOrder(data.order);
      setPayment(data.payment);
      setRefunds(data.refunds || []);
    } catch {
      // Fallback
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const handleManualRefresh = async () => {
    if (!orderId) return;
    setRefreshing(true);
    try {
      const data = await orderService.refreshPaymentStatus(orderId);
      setOrder(data.order);
      setPayment(data.payment);
      setRefunds(data.refunds || []);
    } finally {
      setRefreshing(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-20 text-center space-y-3">
        <div className="w-10 h-10 rounded-full border-2 border-[#1B4332] border-t-transparent animate-spin mx-auto" />
        <p className="text-sm font-medium text-stone-600">
          Verifying payment status with FreshFruits server...
        </p>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-[#14281D]">Order Record Not Found</h1>
        <Link
          to="/shop"
          className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#1B4332] text-white text-xs font-semibold"
        >
          Back to Fruit Shop
        </Link>
      </div>
    );
  }

  const isSuccess =
    order.paymentStatus === 'CAPTURED' ||
    order.paymentStatus === 'PARTIALLY_REFUNDED' ||
    order.paymentStatus === 'REFUNDED';
  const isPending =
    order.paymentStatus === 'PENDING' || order.paymentStatus === 'PROCESSING';

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 space-y-8">
      <div className="bg-white rounded-3xl border border-stone-200/90 p-6 sm:p-10 space-y-6">
        {/* Status Banner */}
        {isSuccess ? (
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 pb-6 border-b border-stone-200">
            <div className="w-14 h-14 rounded-2xl bg-[#D8F3DC] text-[#1B4332] flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-[#2D6A4F]">
                Server-Verified Razorpay Transaction
              </span>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#14281D] mt-0.5">
                Order Confirmed! Thank You for Shopping.
              </h1>
              <p className="text-xs text-stone-600 mt-1">
                {recoveredViaWebhook
                  ? 'Your payment was confirmed asynchronously via Razorpay Webhook even after the checkout window disconnected.'
                  : 'HMAC-SHA256 signature and payment capture state verified by the backend.'}
              </p>
            </div>
          </div>
        ) : isPending ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-stone-200">
            <div className="flex items-start gap-4">
              <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                <Clock className="w-8 h-8" />
              </div>
              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-amber-700">
                  Awaiting Payment Confirmation
                </span>
                <h1 className="font-display text-2xl font-bold text-[#14281D] mt-0.5">
                  {dismissedParam ? 'Checkout Modal Closed' : 'Payment Processing'}
                </h1>
                <p className="text-xs text-stone-600 mt-1">
                  Your order <span className="font-mono font-semibold">{order.orderId}</span> is
                  saved as Pending Payment. Inventory has not been deducted yet.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={refreshing}
              className="px-4 py-2.5 rounded-xl border border-stone-300 hover:bg-stone-50 text-xs font-semibold inline-flex items-center gap-1.5 self-start"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh Status</span>
            </button>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 pb-6 border-b border-stone-200">
            <div className="w-14 h-14 rounded-2xl bg-red-100 text-red-700 flex items-center justify-center shrink-0">
              <XCircle className="w-8 h-8" />
            </div>
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-red-600">
                Payment Verification Failed
              </span>
              <h1 className="font-display text-2xl font-bold text-[#14281D] mt-0.5">
                Payment Could Not Be Completed
              </h1>
              <p className="text-xs text-stone-600 mt-1">
                {errorParam ||
                  payment?.failureReason ||
                  'The payment failed or its cryptographic signature was rejected by the server. Stock was not deducted.'}
              </p>
            </div>
          </div>
        )}

        {/* Metadata Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-4 rounded-2xl bg-stone-50 border border-stone-200 text-xs">
          <div>
            <p className="text-stone-500">Order ID</p>
            <p className="font-mono font-bold text-[#14281D] mt-0.5">{order.orderId}</p>
          </div>
          <div>
            <p className="text-stone-500">Razorpay Order ID</p>
            <p className="font-mono font-semibold text-stone-800 mt-0.5 truncate">
              {order.razorpayOrderId}
            </p>
          </div>
          <div>
            <p className="text-stone-500">Payment ID</p>
            <p className="font-mono font-semibold text-stone-800 mt-0.5 truncate">
              {payment?.razorpayPaymentId || '—'}
            </p>
          </div>
          <div>
            <p className="text-stone-500">Order Status</p>
            <p className="font-semibold text-[#1B4332] mt-0.5">{order.orderStatus}</p>
          </div>
        </div>

        {/* Ordered Items */}
        <div className="space-y-3">
          <h2 className="font-display font-semibold text-sm text-[#14281D]">Ordered Items</h2>
          <div className="divide-y divide-stone-100 border border-stone-200 rounded-2xl px-4">
            {order.items.map((item) => (
              <div
                key={item.productId}
                className="py-3 flex items-center justify-between text-xs"
              >
                <div>
                  <span className="font-semibold text-[#14281D]">{item.name}</span>
                  <span className="text-stone-500 ml-2 font-mono">
                    {item.quantity} {item.unit} × ₹{item.unitPrice}
                  </span>
                </div>
                <span className="font-mono font-semibold text-[#14281D] tabular-nums">
                  ₹{item.lineTotal}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Totals & Delivery */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-2">
          <div className="text-xs space-y-1.5 text-stone-600">
            <p className="font-display font-semibold text-sm text-[#14281D]">
              Delivery Destination
            </p>
            <p className="font-medium text-stone-800">{order.customerDetails.fullName}</p>
            <p>{order.deliveryAddress.address}</p>
            <p>
              {order.deliveryAddress.city}, {order.deliveryAddress.state} –{' '}
              <span className="font-mono">{order.deliveryAddress.pinCode}</span>
            </p>
            <p className="font-mono">{order.customerDetails.phone}</p>
          </div>

          <div className="space-y-2 text-xs bg-stone-50 p-4 rounded-2xl border border-stone-200">
            <div className="flex justify-between text-stone-600">
              <span>Subtotal</span>
              <span className="font-mono tabular-nums">₹{order.subtotal}</span>
            </div>
            <div className="flex justify-between text-stone-600">
              <span>Delivery Fee</span>
              <span className="font-mono tabular-nums">₹{order.deliveryFee}</span>
            </div>
            <div className="flex justify-between text-stone-600">
              <span>Discount</span>
              <span className="font-mono text-[#2D6A4F] tabular-nums">-₹{order.discount}</span>
            </div>
            <div className="pt-2 border-t border-stone-200 flex justify-between font-bold text-sm text-[#14281D]">
              <span>Total Amount</span>
              <span className="font-mono tabular-nums">₹{order.totalAmount}</span>
            </div>
          </div>
        </div>

        {refunds.length > 0 && (
          <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs space-y-1">
            <p className="font-semibold text-emerald-950">Refund Processed</p>
            {refunds.map((r) => (
              <p key={r.refundId} className="text-emerald-800 font-mono">
                Refund {r.razorpayRefundId}: ₹{r.amount} ({r.status}) — {r.reason}
              </p>
            ))}
          </div>
        )}

        {/* Action Buttons */}
        <div className="pt-4 border-t border-stone-200 flex flex-wrap items-center justify-between gap-3">
          {!isSuccess && (
            <button
              type="button"
              onClick={() => navigate(`/checkout?retryOrderId=${encodeURIComponent(order.orderId)}`)}
              className="px-6 py-3 rounded-xl bg-[#E76F51] hover:bg-[#d65f41] text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors"
            >
              <AlertTriangle className="w-4 h-4" />
              <span>Retry Payment for Order {order.orderId}</span>
            </button>
          )}

          <div className="flex flex-wrap items-center gap-3 ml-auto">
            <Link
              to={`/account/orders/${order.orderId}`}
              className="px-5 py-3 rounded-xl bg-[#1B4332] hover:bg-[#143325] text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors"
            >
              <span>Track Order Timeline</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              to="/shop"
              className="px-5 py-3 rounded-xl border border-stone-300 hover:bg-stone-50 text-stone-700 text-xs font-semibold transition-colors"
            >
              Continue Shopping
            </Link>
          </div>
        </div>

        <div className="flex items-center gap-2 text-[11px] text-stone-500 pt-2">
          <ShieldCheck className="w-4 h-4 text-[#2D6A4F]" />
          <span>
            Signature Verified: {payment?.signatureVerified ? 'Yes (HMAC-SHA256)' : 'No'} · Payment
            Status: {order.paymentStatus}
          </span>
        </div>
      </div>
    </div>
  );
};
