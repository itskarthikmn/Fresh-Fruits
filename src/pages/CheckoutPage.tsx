import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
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

const CHECKOUT_DRAFT_KEY = 'freshbasket_checkout_draft_v1';

interface CheckoutDraft {
  uid: string;
  fullName: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  stateName: string;
  pinCode: string;
  instructions: string;
  pendingOrderId?: string;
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
    saveProfile,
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
  const [saveToProfile, setSaveToProfile] = useState(true);
  const [prefilledFromAccount, setPrefilledFromAccount] = useState(false);

  const [processing, setProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeOrderSession, setActiveOrderSession] = useState<CreateOrderResponse | null>(null);
  const [sandboxModalOpen, setSandboxModalOpen] = useState(false);
  const submitLockRef = useRef(false);

  // Restore session draft on page refresh during checkout
  useEffect(() => {
    if (!firebaseUser) return;
    try {
      const raw = sessionStorage.getItem(CHECKOUT_DRAFT_KEY);
      if (raw) {
        const draft = JSON.parse(raw) as CheckoutDraft;
        if (draft && draft.uid === firebaseUser.uid) {
          if (draft.fullName) setFullName((p) => p || draft.fullName);
          if (draft.email) setEmail((p) => p || draft.email);
          if (draft.phone) setPhone((p) => p || draft.phone);
          if (draft.address) setAddress((p) => p || draft.address);
          if (draft.city) setCity((p) => p || draft.city);
          if (draft.stateName) setStateName((p) => p || draft.stateName);
          if (draft.pinCode) setPinCode((p) => p || draft.pinCode);
          if (draft.instructions) setInstructions((p) => p || draft.instructions);
        }
      }
    } catch {
      // Ignore sessionStorage errors
    }
  }, [firebaseUser]);

  // Prefill from saved Firestore userProfile whenever available
  useEffect(() => {
    if (userProfile) {
      setFullName((prev) => prev || userProfile.name || '');
      setEmail((prev) => prev || userProfile.email || '');
      setPhone((prev) => prev || userProfile.phone || '');
      setAddress((prev) => prev || userProfile.address || '');
      setCity((prev) => prev || userProfile.city || '');
      setStateName((prev) => prev || userProfile.state || '');
      setPinCode((prev) => prev || userProfile.pinCode || '');

      if (
        userProfile.phone &&
        userProfile.address &&
        userProfile.city &&
        userProfile.state &&
        userProfile.pinCode
      ) {
        setPrefilledFromAccount(true);
      }
    } else if (firebaseUser) {
      setFullName((prev) => prev || firebaseUser.displayName || '');
      setEmail((prev) => prev || firebaseUser.email || '');
    }
  }, [userProfile, firebaseUser]);

  // Save draft to sessionStorage so refreshing during checkout preserves state
  useEffect(() => {
    if (!firebaseUser) return;
    try {
      const draft: CheckoutDraft = {
        uid: firebaseUser.uid,
        fullName,
        email,
        phone,
        address,
        city,
        stateName,
        pinCode,
        instructions,
        pendingOrderId: activeOrderSession?.order.orderId || retryOrderId,
      };
      sessionStorage.setItem(CHECKOUT_DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // Ignore storage errors
    }
  }, [
    firebaseUser,
    fullName,
    email,
    phone,
    address,
    city,
    stateName,
    pinCode,
    instructions,
    activeOrderSession,
    retryOrderId,
  ]);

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
    setErrorMessage(null);
  };

  const validateCustomerInput = (): string | null => {
    const cleanName = fullName.trim();
    const cleanEmail = email.trim();
    const cleanPhone = phone.trim().replace(/[\s\-+]/g, '').replace(/^91/, '');
    const cleanAddr = address.trim();
    const cleanCity = city.trim();
    const cleanState = stateName.trim();
    const cleanPin = pinCode.trim();

    if (cleanName.length < 2) {
      return 'Please enter the recipient’s full name (at least 2 characters).';
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return 'Please enter a valid email address for your order receipt.';
    }
    if (!/^[6-9]\d{9}$/.test(cleanPhone) && !/^\d{10}$/.test(cleanPhone)) {
      return 'Please enter a valid 10-digit mobile number (e.g., 9876543210).';
    }
    if (cleanAddr.length < 5) {
      return 'Please enter a complete street/house delivery address.';
    }
    if (cleanCity.length < 2) {
      return 'Please enter a valid delivery city.';
    }
    if (cleanState.length < 2) {
      return 'Please enter a valid delivery state.';
    }
    if (!/^\d{6}$/.test(cleanPin)) {
      return 'Please enter a valid 6-digit postal PIN code (e.g., 560038).';
    }
    return null;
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
      try {
        sessionStorage.removeItem(CHECKOUT_DRAFT_KEY);
      } catch {
        // Ignore
      }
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
      submitLockRef.current = false;
    }
  };

  const handleCheckoutSubmit = async (e: React.FormEvent, forceSandboxModal = false) => {
    e.preventDefault();
    if (processing || submitLockRef.current) return;

    const validationError = validateCustomerInput();
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    setErrorMessage(null);
    setProcessing(true);
    submitLockRef.current = true;

    const normalizedPhone = phone.trim().replace(/[\s\-+]/g, '').replace(/^91/, '').slice(-10);

    try {
      // Save updated customer contact & delivery address to Firestore users/{uid} so it is prefilled next time
      if (saveToProfile) {
        saveProfile(
          {
            name: fullName.trim(),
            phone: normalizedPhone,
            address: address.trim(),
            city: city.trim(),
            state: stateName.trim(),
            pinCode: pinCode.trim(),
          },
          true
        ).catch(() => {
          // Non-blocking background profile save
        });
      }

      const existingPendingOrderId = activeOrderSession?.order.orderId || retryOrderId;
      const cartSignature = cartSummary.detailedItems
        .map((l) => `${l.product.id}:${l.quantity}`)
        .sort()
        .join('|');
      const idempotencyKey = `${firebaseUser.uid}:${cartSignature}:${cartSummary.totalAmount}`;

      const orderResp = await orderService.createCheckoutOrder({
        items: cartSummary.detailedItems.map((l) => ({
          productId: l.product.id,
          quantity: l.quantity,
          clientUnitPrice: l.product.price,
        })),
        customerDetails: {
          fullName: fullName.trim(),
          email: email.trim(),
          phone: normalizedPhone,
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
        existingOrderId: existingPendingOrderId,
        idempotencyKey,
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
              name: fullName.trim(),
              email: email.trim(),
              contact: normalizedPhone,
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
                submitLockRef.current = false;
                navigate(
                  `/payment/result?orderId=${encodeURIComponent(
                    orderResp.order.orderId
                  )}&dismissed=true`
                );
              },
            },
          };
          const rzp = new window.Razorpay(options);
          rzp.on('payment.failed', (failureResp: any) => {
            setProcessing(false);
            submitLockRef.current = false;
            const reason =
              failureResp?.error?.description ||
              failureResp?.error?.reason ||
              'Payment declined by bank during Razorpay checkout.';
            navigate(
              `/payment/result?orderId=${encodeURIComponent(
                orderResp.order.orderId
              )}&error=${encodeURIComponent(reason)}`
            );
          });
          rzp.open();
          return;
        }
      }

      setSandboxModalOpen(true);
      setProcessing(false);
      submitLockRef.current = false;
    } catch (err: any) {
      setErrorMessage(err.message || 'Unable to initialize checkout order');
      await refreshCatalogue();
      setProcessing(false);
      submitLockRef.current = false;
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
        try {
          sessionStorage.removeItem(CHECKOUT_DRAFT_KEY);
        } catch {
          // Ignore
        }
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

      <form
        onSubmit={(e) => handleCheckoutSubmit(e, false)}
        className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start"
      >
        {/* Customer & Delivery Details */}
        <div className="lg:col-span-7 bg-white rounded-3xl border border-stone-200/90 p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-stone-200">
            <div className="flex items-center gap-2.5">
              <Truck className="w-5 h-5 text-[#1B4332]" />
              <h2 className="font-display text-lg font-bold text-[#14281D]">
                Delivery Contact & Address
              </h2>
            </div>
            {prefilledFromAccount && (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#1B4332] bg-[#D8F3DC]/60 px-2.5 py-1 rounded-lg">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Saved address prefilled from your account</span>
              </span>
            )}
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

            <div className="sm:col-span-2 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-stone-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={saveToProfile}
                  onChange={(e) => setSaveToProfile(e.target.checked)}
                  className="rounded border-stone-300 text-[#1B4332] focus:ring-[#1B4332]"
                />
                <span>
                  Save this contact & delivery address to my account for future orders
                </span>
              </label>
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
            setProcessing(false);
            submitLockRef.current = false;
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
