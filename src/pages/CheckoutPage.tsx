import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Lock,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Truck,
} from 'lucide-react';
import { RazorpaySandboxModal } from '../components/RazorpaySandboxModal';
import { useStore } from '../context/StoreContext';
import { orderService } from '../services/orderService';
import { CreateOrderResponse } from '../types';

declare global {
  interface Window {
    Razorpay?: any;
  }
}

async function loadRazorpayCheckoutScript(): Promise<boolean> {
  if (window.Razorpay) return true;
  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export const CheckoutPage: React.FC = () => {
  const {
    firebaseUser,
    userProfile,
    cartSummary,
    couponCode,
    clearCart,
    refreshCatalogue,
    showToast,
  } = useStore();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const retryOrderId = searchParams.get('retryOrderId') || undefined;

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [pinCode, setPinCode] = useState('');
  const [instructions, setInstructions] = useState('');

  const [processing, setProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeOrderSession, setActiveOrderSession] = useState<CreateOrderResponse | null>(null);
  const [sandboxModalOpen, setSandboxModalOpen] = useState(false);

  useEffect(() => {
    if (userProfile) {
      setFullName((prev) => prev || userProfile.name || '');
      setEmail((prev) => prev || userProfile.email || '');
      setPhone((prev) => prev || userProfile.phone || '');
      setAddress((prev) => prev || userProfile.address || '');
      setCity((prev) => prev || userProfile.city || '');
      setStateName((prev) => prev || userProfile.state || '');
      setPinCode((prev) => prev || userProfile.pinCode || '');
    } else if (firebaseUser) {
      setFullName((prev) => prev || firebaseUser.displayName || '');
      setEmail((prev) => prev || firebaseUser.email || '');
    }
  }, [userProfile, firebaseUser]);

  if (!firebaseUser) {
    return (
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="max-w-md mx-auto bg-white rounded-3xl border border-stone-200 p-8 text-center space-y-5">
          <Lock className="w-10 h-10 text-[#1B4332] mx-auto" />
          <h1 className="font-display text-2xl font-bold text-[#14281D]">
            Sign In to Complete Checkout
          </h1>
          <p className="text-sm text-stone-600">
            Please sign in or create a FreshBasket customer account so we can save your order
            history and verify your Razorpay payment.
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
            <Link
              to="/login?redirect=/checkout"
              className="px-6 py-3 rounded-xl bg-[#1B4332] text-white text-xs font-semibold"
            >
              Sign In
            </Link>
            <Link
              to="/register?redirect=/checkout"
              className="px-6 py-3 rounded-xl border border-stone-300 text-stone-700 text-xs font-semibold"
            >
              Create Account
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (cartSummary.detailedItems.length === 0 && !activeOrderSession) {
    return (
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-16 text-center space-y-4">
        <ShoppingBag className="w-10 h-10 text-stone-400 mx-auto" />
        <h1 className="font-display text-2xl font-bold text-[#14281D]">
          Your Basket is Empty
        </h1>
        <Link
          to="/shop"
          className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#1B4332] text-white text-xs font-semibold"
        >
          Return to Fruit Catalogue
        </Link>
      </div>
    );
  }

  const fillSampleAddress = () => {
    setFullName(userProfile?.name || firebaseUser.displayName || 'Aarav Sharma');
    setEmail(userProfile?.email || firebaseUser.email || 'aarav.sharma@example.com');
    setPhone('9876543210');
    setAddress('Flat 402, Green Valley Apartments, Indiranagar 100 Feet Road');
    setCity('Bengaluru');
    setStateName('Karnataka');
    setPinCode('560038');
    setInstructions('Leave basket with security guard if unanswered.');
  };

  const handleVerifyAndRedirect = async (
    localOrderId: string,
    razorpay_order_id: string,
    razorpay_payment_id: string,
    razorpay_signature: string
  ) => {
    setProcessing(true);
    try {
      await orderService.verifyRazorpayPayment({
        localOrderId,
        razorpay_order_id,
        razorpay_payment_id,
        razorpay_signature,
      });
      clearCart();
      await refreshCatalogue();
      navigate(`/payment/result?orderId=${encodeURIComponent(localOrderId)}`);
    } catch (err: any) {
      await refreshCatalogue();
      navigate(
        `/payment/result?orderId=${encodeURIComponent(localOrderId)}&error=${encodeURIComponent(
          err.message || 'Payment verification failed'
        )}`
      );
    } finally {
      setProcessing(false);
    }
  };

  const handleCheckoutSubmit = async (e: React.FormEvent, forceSandboxModal = false) => {
    e.preventDefault();
    if (processing) return;
    setErrorMessage(null);
    setProcessing(true);

    try {
      const orderResp = await orderService.createCheckoutOrder({
        items: cartSummary.detailedItems.map((l) => ({
          productId: l.product.id,
          quantity: l.quantity,
          clientUnitPrice: l.product.price,
        })),
        customerDetails: {
          fullName: fullName.trim(),
          email: email.trim(),
          phone: phone.trim(),
        },
        deliveryAddress: {
          address: address.trim(),
          city: city.trim(),
          state: stateName.trim(),
          pinCode: pinCode.trim(),
          instructions: instructions.trim(),
        },
        couponCode,
        clientExpectedSubtotal: cartSummary.subtotal,
        existingOrderId: retryOrderId,
      });

      setActiveOrderSession(orderResp);

      if (orderResp.priceChangedWarnings && orderResp.priceChangedWarnings.length > 0) {
        showToast(
          'Catalogue prices were updated on the server. Using authoritative server total.',
          'info'
        );
      }

      if (
        !forceSandboxModal &&
        orderResp.razorpayOrder.mode === 'razorpay_live_test_sdk' &&
        orderResp.razorpayOrder.keyId
      ) {
        const sdkLoaded = await loadRazorpayCheckoutScript();
        if (sdkLoaded && window.Razorpay) {
          const options = {
            key: orderResp.razorpayOrder.keyId,
            amount: orderResp.razorpayOrder.amount,
            currency: orderResp.razorpayOrder.currency,
            name: 'FreshBasket',
            description: `Fresh Fruit Order ${orderResp.order.orderId}`,
            order_id: orderResp.razorpayOrder.id,
            prefill: {
              name: fullName,
              email,
              contact: phone,
            },
            theme: {
              color: '#1B4332',
            },
            handler: async (response: {
              razorpay_payment_id: string;
              razorpay_order_id: string;
              razorpay_signature: string;
            }) => {
              await handleVerifyAndRedirect(
                orderResp.order.orderId,
                response.razorpay_order_id,
                response.razorpay_payment_id,
                response.razorpay_signature
              );
            },
            modal: {
              ondismiss: () => {
                setProcessing(false);
                navigate(
                  `/payment/result?orderId=${encodeURIComponent(
                    orderResp.order.orderId
                  )}&dismissed=true`
                );
              },
            },
          };
          const rzp = new window.Razorpay(options);
          rzp.open();
          return;
        }
      }

      setSandboxModalOpen(true);
    } catch (err: any) {
      setErrorMessage(err.message || 'Unable to initialize checkout order');
      await refreshCatalogue();
    } finally {
      setProcessing(false);
    }
  };

  const handleSandboxScenario = async (
    scenario:
      | 'success'
      | 'failed'
      | 'pending'
      | 'tampered_signature'
      | 'wrong_amount'
      | 'webhook_before_callback'
      | 'browser_disconnect'
  ) => {
    if (!activeOrderSession) return;
    const localOrderId = activeOrderSession.order.orderId;
    const razorpayOrderId = activeOrderSession.razorpayOrder.id;

    try {
      if (scenario === 'webhook_before_callback') {
        const authResult = await orderService.sandboxAuthorizeTestPayment({
          razorpayOrderId,
          localOrderId,
          simulateScenario: 'success',
        });
        await orderService.simulateWebhook({
          eventType: 'payment.captured',
          razorpayOrderId,
          razorpayPaymentId: authResult.razorpay_payment_id,
        });
        setSandboxModalOpen(false);
        await handleVerifyAndRedirect(
          localOrderId,
          authResult.razorpay_order_id,
          authResult.razorpay_payment_id,
          authResult.razorpay_signature || ''
        );
        return;
      }

      if (scenario === 'browser_disconnect') {
        const authResult = await orderService.sandboxAuthorizeTestPayment({
          razorpayOrderId,
          localOrderId,
          simulateScenario: 'success',
        });
        await orderService.simulateWebhook({
          eventType: 'payment.captured',
          razorpayOrderId,
          razorpayPaymentId: authResult.razorpay_payment_id,
        });
        setSandboxModalOpen(false);
        clearCart();
        await refreshCatalogue();
        navigate(
          `/payment/result?orderId=${encodeURIComponent(localOrderId)}&recoveredViaWebhook=true`
        );
        return;
      }

      const authResult = await orderService.sandboxAuthorizeTestPayment({
        razorpayOrderId,
        localOrderId,
        simulateScenario: scenario,
      });

      setSandboxModalOpen(false);

      if (scenario === 'failed' || scenario === 'pending') {
        navigate(`/payment/result?orderId=${encodeURIComponent(localOrderId)}`);
        return;
      }

      await handleVerifyAndRedirect(
        localOrderId,
        authResult.razorpay_order_id,
        authResult.razorpay_payment_id,
        authResult.razorpay_signature || ''
      );
    } catch (err: any) {
      setErrorMessage(err.message || 'Payment simulation error');
      setSandboxModalOpen(false);
    }
  };

  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="border-b border-stone-200 pb-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#2D6A4F]">
            Step 2 of 2 · Server-Verified Pricing & Payment
          </p>
          <h1 className="font-display text-3xl font-bold text-[#14281D] mt-1">Secure Checkout</h1>
        </div>
        <button
          type="button"
          onClick={fillSampleAddress}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1B4332] hover:text-[#2D6A4F]"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Auto-Fill Sample Delivery Details</span>
        </button>
      </div>

      {errorMessage && (
        <div className="p-4 rounded-2xl bg-red-50 border border-red-200 flex items-start gap-3 text-red-900">
          <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          <div className="text-xs space-y-1">
            <p className="font-semibold">Checkout Validation Notice</p>
            <p>{errorMessage}</p>
          </div>
        </div>
      )}

      <form onSubmit={(e) => handleCheckoutSubmit(e, false)} className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Customer & Delivery Details */}
        <div className="lg:col-span-7 bg-white rounded-3xl border border-stone-200/90 p-6 sm:p-8 space-y-6">
          <div className="flex items-center gap-2.5 pb-4 border-b border-stone-200">
            <Truck className="w-5 h-5 text-[#1B4332]" />
            <h2 className="font-display text-lg font-bold text-[#14281D]">
              Delivery Contact & Address
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                Full Name *
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Enter recipient's full name"
                className="w-full px-3.5 py-2.5 text-sm border border-stone-300 rounded-xl focus:outline-none focus:border-[#1B4332]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                Email Address *
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="w-full px-3.5 py-2.5 text-sm border border-stone-300 rounded-xl focus:outline-none focus:border-[#1B4332]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                Phone Number (10-digit Indian mobile) *
              </label>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="9876543210"
                className="w-full px-3.5 py-2.5 text-sm border border-stone-300 rounded-xl focus:outline-none focus:border-[#1B4332] font-mono"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                Street / House / Apartment Delivery Address *
              </label>
              <input
                type="text"
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="House No., Building, Street, Locality"
                className="w-full px-3.5 py-2.5 text-sm border border-stone-300 rounded-xl focus:outline-none focus:border-[#1B4332]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1.5">City *</label>
              <input
                type="text"
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Bengaluru"
                className="w-full px-3.5 py-2.5 text-sm border border-stone-300 rounded-xl focus:outline-none focus:border-[#1B4332]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1.5">State *</label>
              <input
                type="text"
                required
                value={stateName}
                onChange={(e) => setStateName(e.target.value)}
                placeholder="Karnataka"
                className="w-full px-3.5 py-2.5 text-sm border border-stone-300 rounded-xl focus:outline-none focus:border-[#1B4332]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                PIN Code (6 digits) *
              </label>
              <input
                type="text"
                required
                pattern="[0-9]{6}"
                value={pinCode}
                onChange={(e) => setPinCode(e.target.value)}
                placeholder="560038"
                className="w-full px-3.5 py-2.5 text-sm border border-stone-300 rounded-xl focus:outline-none focus:border-[#1B4332] font-mono"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                Delivery Instructions (Optional)
              </label>
              <textarea
                rows={2}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="Gate code, preferred delivery slot, or handling instructions..."
                className="w-full px-3.5 py-2.5 text-sm border border-stone-300 rounded-xl focus:outline-none focus:border-[#1B4332]"
              />
            </div>
          </div>
        </div>

        {/* Order Summary & Razorpay Action */}
        <div className="lg:col-span-5 bg-white rounded-3xl border border-stone-200/90 p-6 sm:p-8 space-y-6 sticky top-24">
          <h2 className="font-display text-lg font-bold text-[#14281D]">Order Summary</h2>

          <div className="divide-y divide-stone-100 max-h-64 overflow-y-auto pr-1">
            {cartSummary.detailedItems.map(({ product, quantity, lineTotal }) => (
              <div key={product.id} className="py-3 flex items-center justify-between text-xs">
                <div>
                  <p className="font-semibold text-[#14281D]">{product.name}</p>
                  <p className="text-stone-500 font-mono tabular-nums">
                    {quantity} {product.unit} × ₹{product.price}
                  </p>
                </div>
                <span className="font-mono font-semibold text-[#14281D] tabular-nums">
                  ₹{lineTotal}
                </span>
              </div>
            ))}
          </div>

          <div className="space-y-2.5 pt-4 border-t border-stone-200 text-sm">
            <div className="flex justify-between text-stone-600">
              <span>Subtotal</span>
              <span className="font-mono font-semibold text-[#14281D] tabular-nums">
                ₹{cartSummary.subtotal}
              </span>
            </div>
            <div className="flex justify-between text-stone-600">
              <span>Delivery</span>
              <span className="font-mono font-semibold text-[#14281D] tabular-nums">
                ₹{cartSummary.deliveryFee}
              </span>
            </div>
            <div className="flex justify-between text-stone-600">
              <span>Discount</span>
              <span className="font-mono font-semibold text-[#2D6A4F] tabular-nums">
                ₹{cartSummary.discount}
              </span>
            </div>
            <div className="pt-3 border-t border-stone-200 flex justify-between items-baseline">
              <span className="font-display font-bold text-base text-[#14281D]">Total</span>
              <span className="font-mono font-bold text-2xl text-[#14281D] tabular-nums">
                ₹{cartSummary.totalAmount}
              </span>
            </div>
          </div>

          <div className="space-y-3">
            <button
              type="submit"
              disabled={processing || !cartSummary.canCheckout}
              className="w-full py-4 px-6 rounded-xl bg-[#1B4332] hover:bg-[#143325] text-white font-semibold text-base flex items-center justify-center gap-2 transition-colors shadow-xs disabled:opacity-50"
            >
              <Lock className="w-4 h-4" />
              <span>
                {processing ? 'Creating Razorpay Order...' : `Pay ₹${cartSummary.totalAmount}`}
              </span>
            </button>

            <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 text-[11px] text-stone-600 flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-[#2D6A4F] shrink-0 mt-0.5" />
              <span>
                Final payment amount is computed and verified on the server in paise (
                <span className="font-mono font-semibold">
                  {cartSummary.totalAmount * 100} paise
                </span>
                ) via Razorpay Orders API and HMAC-SHA256 signature verification.
              </span>
            </div>
          </div>
        </div>
      </form>

      {activeOrderSession && (
        <RazorpaySandboxModal
          isOpen={sandboxModalOpen}
          razorpayOrderId={activeOrderSession.razorpayOrder.id}
          localOrderId={activeOrderSession.order.orderId}
          amountInPaise={activeOrderSession.razorpayOrder.amount}
          customerName={fullName}
          customerEmail={email}
          customerPhone={phone}
          onSuccess={(resp) =>
            handleVerifyAndRedirect(
              activeOrderSession.order.orderId,
              resp.razorpay_order_id,
              resp.razorpay_payment_id,
              resp.razorpay_signature
            )
          }
          onDismiss={() => {
            setSandboxModalOpen(false);
            navigate(
              `/payment/result?orderId=${encodeURIComponent(
                activeOrderSession.order.orderId
              )}&dismissed=true`
            );
          }}
          onSimulateEdgeCase={handleSandboxScenario}
        />
      )}
    </div>
  );
};
