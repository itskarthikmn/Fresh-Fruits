import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Heart,
  Lock,
  LogOut,
  MapPin,
  Package,
  Shield,
  User as UserIcon,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { orderService } from '../services/orderService';
import { shopService } from '../services/shopService';
import { Order, OrderStatus, PaymentRecord, RefundRecord } from '../types';

export const AccountPage: React.FC = () => {
  const {
    firebaseUser,
    userProfile,
    isAdmin,
    saveProfile,
    logoutUser,
  } = useStore();
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [pinCode, setPinCode] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (userProfile) {
      setName(userProfile.name || '');
      setPhone(userProfile.phone || '');
      setAddress(userProfile.address || '');
      setCity(userProfile.city || '');
      setStateName(userProfile.state || '');
      setPinCode(userProfile.pinCode || '');
    }
  }, [userProfile]);

  if (!firebaseUser) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center space-y-4">
        <Lock className="w-10 h-10 text-[#1B4332] mx-auto" />
        <h1 className="font-display text-2xl font-bold text-[#14281D]">Customer Account</h1>
        <p className="text-sm text-stone-600">Please sign in to manage your profile and orders.</p>
        <Link
          to="/login?redirect=/account"
          className="inline-block px-6 py-3 rounded-xl bg-[#1B4332] text-white text-xs font-semibold"
        >
          Sign In
        </Link>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await saveProfile({
        name,
        phone,
        address,
        city,
        state: stateName,
        pinCode,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-stone-200 pb-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#2D6A4F]">
            Customer Profile & Saved Address
          </p>
          <h1 className="font-display text-3xl font-bold text-[#14281D] mt-1">
            {userProfile?.name || firebaseUser.displayName || 'My Account'}
          </h1>
          <p className="text-xs text-stone-500 font-mono mt-0.5">{firebaseUser.email}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link
            to="/account/orders"
            className="px-4 py-2.5 rounded-xl bg-[#1B4332] text-white text-xs font-semibold inline-flex items-center gap-2"
          >
            <Package className="w-4 h-4" />
            <span>My Orders</span>
          </Link>
          <Link
            to="/account/wishlist"
            className="px-4 py-2.5 rounded-xl border border-stone-300 hover:bg-stone-100 text-xs font-semibold text-stone-700 inline-flex items-center gap-2"
          >
            <Heart className="w-4 h-4" />
            <span>Wishlist</span>
          </Link>
          {isAdmin && (
            <Link
              to="/admin"
              className="px-4 py-2.5 rounded-xl bg-stone-900 text-white text-xs font-semibold inline-flex items-center gap-2"
            >
              <Shield className="w-4 h-4 text-[#D8F3DC]" />
              <span>Admin Console</span>
            </Link>
          )}
          <button
            type="button"
            onClick={async () => {
              await logoutUser();
              navigate('/');
            }}
            className="px-4 py-2.5 rounded-xl border border-stone-300 hover:bg-stone-100 text-xs font-semibold text-stone-700 inline-flex items-center gap-1.5"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-8 bg-white rounded-3xl border border-stone-200/90 p-6 sm:p-8 space-y-6"
        >
          <div className="flex items-center gap-2 pb-4 border-b border-stone-200">
            <UserIcon className="w-5 h-5 text-[#1B4332]" />
            <h2 className="font-display text-lg font-bold text-[#14281D]">
              Saved Delivery Details
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1.5">Full Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-stone-300 rounded-xl focus:outline-none focus:border-[#1B4332]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                Phone Number
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="9876543210"
                className="w-full px-3.5 py-2.5 text-sm border border-stone-300 rounded-xl focus:outline-none focus:border-[#1B4332] font-mono"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                Saved Delivery Address
              </label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Apartment, Street, Area"
                className="w-full px-3.5 py-2.5 text-sm border border-stone-300 rounded-xl focus:outline-none focus:border-[#1B4332]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1.5">City</label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Bengaluru"
                className="w-full px-3.5 py-2.5 text-sm border border-stone-300 rounded-xl focus:outline-none focus:border-[#1B4332]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1.5">State</label>
              <input
                type="text"
                value={stateName}
                onChange={(e) => setStateName(e.target.value)}
                placeholder="Karnataka"
                className="w-full px-3.5 py-2.5 text-sm border border-stone-300 rounded-xl focus:outline-none focus:border-[#1B4332]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1.5">PIN Code</label>
              <input
                type="text"
                value={pinCode}
                onChange={(e) => setPinCode(e.target.value)}
                placeholder="560038"
                className="w-full px-3.5 py-2.5 text-sm border border-stone-300 rounded-xl focus:outline-none focus:border-[#1B4332] font-mono"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="px-6 py-3 rounded-xl bg-[#1B4332] hover:bg-[#143325] text-white font-semibold text-xs transition-colors"
          >
            {saving ? 'Saving Profile...' : 'Save Delivery Profile'}
          </button>
        </form>

        <div className="lg:col-span-4 space-y-4">
          <div className="bg-white rounded-3xl border border-stone-200/90 p-6 space-y-4">
            <h3 className="font-display font-bold text-base text-[#14281D]">
              Role & Access Control
            </h3>
            <p className="text-xs text-stone-600 leading-relaxed">
              Current role:{' '}
              <span className="font-mono font-bold uppercase text-[#1B4332]">
                {isAdmin ? 'ADMIN' : 'CUSTOMER'}
              </span>
            </p>
            <p className="text-xs text-stone-500 leading-relaxed">
              Administrator access is granted by the store owner and verified on the server for
              every admin request.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export const AccountOrdersPage: React.FC = () => {
  const { firebaseUser } = useStore();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!firebaseUser) {
      setLoading(false);
      return;
    }
    orderService
      .fetchMyOrders()
      .then(setOrders)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [firebaseUser]);

  if (!firebaseUser) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center space-y-4">
        <Lock className="w-10 h-10 text-[#1B4332] mx-auto" />
        <h1 className="font-display text-2xl font-bold text-[#14281D]">Sign In to View Orders</h1>
        <Link
          to="/login?redirect=/account/orders"
          className="inline-block px-6 py-3 rounded-xl bg-[#1B4332] text-white text-xs font-semibold"
        >
          Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="flex items-center justify-between border-b border-stone-200 pb-5">
        <div>
          <Link
            to="/account"
            className="text-xs font-semibold text-[#1B4332] hover:underline inline-flex items-center gap-1 mb-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Account</span>
          </Link>
          <h1 className="font-display text-3xl font-bold text-[#14281D]">Order History</h1>
        </div>
      </div>

      {loading ? (
        <div className="space-y-4">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="h-28 rounded-2xl bg-stone-200/60 animate-pulse" />
          ))}
        </div>
      ) : orders.length === 0 ? (
        <div className="bg-white rounded-3xl border border-stone-200 p-12 text-center max-w-lg mx-auto space-y-4">
          <Package className="w-10 h-10 text-stone-400 mx-auto" />
          <h2 className="font-display text-xl font-bold text-[#14281D]">No Orders Yet</h2>
          <p className="text-xs text-stone-600">
            Once you place a fruit order, you can track its packing and delivery progress here.
          </p>
          <Link
            to="/shop"
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#1B4332] text-white text-xs font-semibold"
          >
            <span>Start Shopping</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => (
            <div
              key={order.orderId}
              className="bg-white rounded-2xl border border-stone-200/90 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-mono font-bold text-sm text-[#14281D]">
                    {order.orderId}
                  </span>
                  <span className="text-xs text-stone-400">·</span>
                  <span className="text-xs text-stone-500">
                    {new Date(order.createdAt).toLocaleString()}
                  </span>
                </div>
                <p className="text-xs text-stone-600">
                  {order.items.map((i) => `${i.name} (${i.quantity} ${i.unit})`).join(', ')}
                </p>
                <div className="flex flex-wrap items-center gap-4 pt-1 text-xs">
                  <span className="font-semibold text-[#1B4332]">
                    Order Status: {order.orderStatus}
                  </span>
                  <span className="text-stone-500 font-mono">
                    Payment: {order.paymentStatus}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between md:justify-end gap-5 border-t md:border-t-0 pt-3 md:pt-0 border-stone-100">
                <div className="text-right">
                  <p className="text-[11px] text-stone-500">Total</p>
                  <p className="font-mono font-bold text-base text-[#14281D] tabular-nums">
                    ₹{order.totalAmount}
                  </p>
                </div>
                <Link
                  to={`/account/orders/${order.orderId}`}
                  className="px-4 py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-[#14281D] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                >
                  <span>Track Order</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

const TIMELINE_STEPS: OrderStatus[] = [
  'Pending Payment',
  'Confirmed',
  'Preparing',
  'Out for Delivery',
  'Delivered',
];

export const OrderDetailsPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const [order, setOrder] = useState<Order | null>(null);
  const [payment, setPayment] = useState<PaymentRecord | undefined>(undefined);
  const [refunds, setRefunds] = useState<RefundRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [cancelling, setCancelling] = useState(false);
  const { firebaseUser, authReady, refreshCatalogue, showToast } = useStore();

  useEffect(() => {
    // Wait for sign-in to be restored, so opening an order link from an email works.
    if (!id || !authReady) return;
    orderService
      .fetchOrderDetails(id)
      .then((data) => {
        setOrder(data.order);
        setPayment(data.payment);
        setRefunds(data.refunds || []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [id, authReady, firebaseUser]);

  const handleCancel = async () => {
    if (!order) return;
    const paid = order.paymentStatus === 'CAPTURED' || order.paymentStatus === 'PARTIALLY_REFUNDED';
    const question = paid
      ? 'Cancel this order? The amount you paid will be refunded to your original payment method.'
      : 'Cancel this order?';
    if (!window.confirm(question)) return;
    setCancelling(true);
    try {
      const result = await shopService.cancelOrder(order.orderId);
      showToast(
        result.refund ? `Order cancelled. ₹${result.refund.amount} is being refunded.` : 'Order cancelled.',
        'success'
      );
      refreshCatalogue();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
    // Show the real state either way (it may have changed while the page was open).
    try {
      const data = await orderService.fetchOrderDetails(order.orderId);
      setOrder(data.order);
      setPayment(data.payment);
      setRefunds(data.refunds || []);
    } catch {
      // keep what is on screen
    }
    setCancelling(false);
  };

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-16 text-center">
        <p className="text-sm text-stone-600">Loading order details...</p>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-[#14281D]">Order Not Found</h1>
        <Link
          to="/account/orders"
          className="inline-block px-5 py-2.5 rounded-xl bg-[#1B4332] text-white text-xs font-semibold"
        >
          Back to Orders
        </Link>
      </div>
    );
  }

  const currentStepIdx = TIMELINE_STEPS.indexOf(order.orderStatus);

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <Link
            to="/account/orders"
            className="text-xs font-semibold text-[#1B4332] hover:underline inline-flex items-center gap-1 mb-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Order History</span>
          </Link>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#14281D] font-mono">
            Order {order.orderId}
          </h1>
          <p className="text-xs text-stone-500 mt-0.5">
            Placed on {new Date(order.createdAt).toLocaleString()}
          </p>
        </div>

        <div className="flex flex-wrap gap-3 self-start">
          {order.orderStatus === 'Pending Payment' && (
            <Link
              to={`/checkout?retryOrderId=${encodeURIComponent(order.orderId)}`}
              className="px-5 py-2.5 rounded-xl bg-[#E76F51] text-white text-xs font-semibold"
            >
              Complete / Retry Payment
            </Link>
          )}
          {order.customerId === firebaseUser?.uid &&
            ['Pending Payment', 'Confirmed'].includes(order.orderStatus) && (
              <button
                type="button"
                disabled={cancelling}
                onClick={handleCancel}
                className="px-5 py-2.5 rounded-xl border border-stone-300 hover:bg-stone-100 text-stone-700 text-xs font-semibold disabled:opacity-50"
              >
                {cancelling ? 'Cancelling...' : 'Cancel Order'}
              </button>
            )}
        </div>
      </div>

      {/* Visual Order Progress Timeline (Section 8) */}
      <div className="bg-white rounded-3xl border border-stone-200/90 p-6 sm:p-8 space-y-6">
        <div className="flex items-center justify-between">
          <h2 className="font-display font-bold text-base text-[#14281D]">
            Order Fulfillment Progress
          </h2>
          <span className="text-xs font-semibold text-[#1B4332]">{order.orderStatus}</span>
        </div>

        {order.orderStatus === 'Cancelled' ||
        order.orderStatus === 'Refund Processing' ||
        order.orderStatus === 'Refunded' ? (
          <div className="p-4 rounded-2xl bg-stone-100 border border-stone-200 text-xs text-stone-700 font-medium">
            Current Order Status: <span className="font-bold">{order.orderStatus}</span> · Payment
            Status: <span className="font-mono">{order.paymentStatus}</span>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-4">
            {TIMELINE_STEPS.map((step, index) => {
              const isCompleted = currentStepIdx >= index;
              const isCurrent = currentStepIdx === index;
              return (
                <div
                  key={step}
                  className={`p-3.5 rounded-2xl border transition-colors ${
                    isCurrent
                      ? 'border-[#1B4332] bg-[#D8F3DC]/40'
                      : isCompleted
                      ? 'border-emerald-200 bg-emerald-50/30'
                      : 'border-stone-200 bg-stone-50 opacity-60'
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-mono text-stone-500">0{index + 1}</span>
                    {isCompleted ? (
                      <CheckCircle2 className="w-4 h-4 text-[#1B4332]" />
                    ) : (
                      <Clock className="w-4 h-4 text-stone-400" />
                    )}
                  </div>
                  <p className="font-display font-semibold text-xs text-[#14281D]">{step}</p>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Items & Payment Details */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
        <div className="md:col-span-7 bg-white rounded-3xl border border-stone-200/90 p-6 space-y-4">
          <h3 className="font-display font-bold text-base text-[#14281D]">Items in Basket</h3>
          <div className="divide-y divide-stone-100">
            {order.items.map((item) => (
              <div
                key={item.productId}
                className="py-3 flex items-center justify-between text-xs"
              >
                <div>
                  <p className="font-semibold text-[#14281D]">{item.name}</p>
                  <p className="text-stone-500 font-mono">
                    {item.quantity} {item.unit} × ₹{item.unitPrice}
                  </p>
                </div>
                <span className="font-mono font-bold text-[#14281D] tabular-nums">
                  ₹{item.lineTotal}
                </span>
              </div>
            ))}
          </div>

          <div className="pt-3 border-t border-stone-200 space-y-1.5 text-xs">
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
              <span>Total Paid</span>
              <span className="font-mono tabular-nums">₹{order.totalAmount}</span>
            </div>
          </div>
        </div>

        <div className="md:col-span-5 space-y-6">
          <div className="bg-white rounded-3xl border border-stone-200/90 p-6 space-y-3 text-xs">
            <div className="flex items-center gap-2 font-display font-bold text-sm text-[#14281D]">
              <MapPin className="w-4 h-4 text-[#1B4332]" />
              <span>Delivery Address</span>
            </div>
            <p className="font-semibold text-stone-800">{order.customerDetails.fullName}</p>
            <p className="text-stone-600">{order.deliveryAddress.address}</p>
            <p className="text-stone-600">
              {order.deliveryAddress.city}, {order.deliveryAddress.state} –{' '}
              <span className="font-mono">{order.deliveryAddress.pinCode}</span>
            </p>
            <p className="text-stone-500 font-mono">{order.customerDetails.phone}</p>
          </div>

          <div className="bg-white rounded-3xl border border-stone-200/90 p-6 space-y-2.5 text-xs">
            <h3 className="font-display font-bold text-sm text-[#14281D]">
              Razorpay Payment Metadata
            </h3>
            <div className="flex justify-between">
              <span className="text-stone-500">Payment Status</span>
              <span className="font-mono font-semibold text-[#14281D]">{order.paymentStatus}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-stone-500">Razorpay Order ID</span>
              <span className="font-mono text-stone-700">{order.razorpayOrderId}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-stone-500">Payment ID</span>
              <span className="font-mono text-stone-700">
                {payment?.razorpayPaymentId || '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-stone-500">Signature Verified</span>
              <span className="font-mono text-[#2D6A4F]">
                {payment?.signatureVerified ? 'Verified' : 'Pending'}
              </span>
            </div>
            {refunds.length > 0 && (
              <div className="pt-2 border-t border-stone-200 space-y-1">
                <p className="font-semibold text-[#14281D]">Refund History</p>
                {refunds.map((r) => (
                  <p key={r.refundId} className="font-mono text-[11px] text-stone-600">
                    ₹{r.amount}: {{ PENDING: 'in progress', PROCESSED: 'completed', FAILED: 'failed' }[r.status]}
                  </p>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
