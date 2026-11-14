import React, { useState } from 'react';
import { CheckCircle2, CreditCard, Lock, ShieldAlert, Smartphone, X } from 'lucide-react';

interface RazorpaySandboxModalProps {
  isOpen: boolean;
  razorpayOrderId: string;
  localOrderId: string;
  amountInPaise: number;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  onSuccess: (response: {
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
  }) => void;
  onDismiss: () => void;
  onSimulateEdgeCase: (
    scenario:
      | 'success'
      | 'failed'
      | 'pending'
      | 'tampered_signature'
      | 'wrong_amount'
      | 'webhook_before_callback'
      | 'browser_disconnect'
  ) => Promise<void>;
}

export const RazorpaySandboxModal: React.FC<RazorpaySandboxModalProps> = ({
  isOpen,
  razorpayOrderId,
  localOrderId,
  amountInPaise,
  customerName,
  customerEmail,
  customerPhone,
  onDismiss,
  onSimulateEdgeCase,
}) => {
  const [selectedMethod, setSelectedMethod] = useState<'upi' | 'card' | 'netbanking'>('upi');
  const [upiId, setUpiId] = useState('success@razorpay');
  const [submitting, setSubmitting] = useState(false);
  const [showDeveloperQA, setShowDeveloperQA] = useState(false);

  if (!isOpen) return null;

  const amountINR = (amountInPaise / 100).toFixed(2);

  const handleTrigger = async (
    scenario:
      | 'success'
      | 'failed'
      | 'pending'
      | 'tampered_signature'
      | 'wrong_amount'
      | 'webhook_before_callback'
      | 'browser_disconnect'
  ) => {
    setSubmitting(true);
    try {
      await onSimulateEdgeCase(scenario);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-stone-200 overflow-hidden">
        <div className="bg-[#1B4332] text-white p-5 flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-display font-bold text-base">FreshBasket</span>
              <span className="text-[11px] text-emerald-200 font-mono">TEST MODE</span>
            </div>
            <p className="text-xs text-stone-200 mt-0.5 font-mono tabular-nums">
              Order: {razorpayOrderId}
            </p>
          </div>
          <div className="text-right flex items-center gap-4">
            <div>
              <p className="text-[11px] text-stone-300">Payable Amount</p>
              <p className="text-lg font-bold font-mono tabular-nums">₹{amountINR}</p>
            </div>
            <button
              type="button"
              onClick={onDismiss}
              disabled={submitting}
              className="p-1.5 rounded-lg hover:bg-white/10 text-stone-200 transition-colors"
              aria-label="Close checkout"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="px-5 py-2.5 bg-stone-100 border-b border-stone-200 text-xs text-stone-600 flex items-center justify-between">
          <span className="truncate">
            {customerName} · {customerPhone}
          </span>
          <span className="font-mono text-[11px] text-stone-500 truncate max-w-[160px]">
            {customerEmail}
          </span>
        </div>

        <div className="p-5 space-y-5">
          <div className="grid grid-cols-3 gap-2 p-1 bg-stone-100 rounded-xl">
            <button
              type="button"
              onClick={() => setSelectedMethod('upi')}
              className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                selectedMethod === 'upi'
                  ? 'bg-white text-[#14281D] shadow-xs'
                  : 'text-stone-600 hover:text-[#14281D]'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>UPI</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedMethod('card')}
              className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                selectedMethod === 'card'
                  ? 'bg-white text-[#14281D] shadow-xs'
                  : 'text-stone-600 hover:text-[#14281D]'
              }`}
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>Card</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedMethod('netbanking')}
              className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                selectedMethod === 'netbanking'
                  ? 'bg-white text-[#14281D] shadow-xs'
                  : 'text-stone-600 hover:text-[#14281D]'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Netbanking</span>
            </button>
          </div>

          {selectedMethod === 'upi' && (
            <div className="space-y-3">
              <label className="block text-xs font-semibold text-stone-700">
                Test Virtual Payment Address (VPA)
              </label>
              <input
                type="text"
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                placeholder="success@razorpay"
                className="w-full px-3.5 py-2.5 text-sm border border-stone-300 rounded-lg focus:outline-none focus:border-[#1B4332] font-mono"
              />
              <p className="text-[11px] text-stone-500">
                Standard Razorpay Test VPA <span className="font-mono">success@razorpay</span>{' '}
                generates an HMAC-SHA256 signed test payment for server verification.
              </p>
            </div>
          )}

          {selectedMethod === 'card' && (
            <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200 text-xs text-stone-600 space-y-1">
              <p className="font-semibold text-stone-800">Razorpay Test Card Pre-Filled</p>
              <p className="font-mono">4111 1111 1111 1111 · Exp 12/29 · CVV ***</p>
              <p className="text-[11px] text-stone-500">
                No real card details, CVV, or UPI PIN are ever stored.
              </p>
            </div>
          )}

          {selectedMethod === 'netbanking' && (
            <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200 text-xs text-stone-600 space-y-1">
              <p className="font-semibold text-stone-800">Razorpay Test Bank Redirect</p>
              <p>HDFC / ICICI / SBI Test Sandbox Bank Selected</p>
            </div>
          )}

          <div className="space-y-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleTrigger('success')}
              className="w-full py-3 px-4 bg-[#1B4332] hover:bg-[#143325] text-white font-semibold text-sm rounded-xl transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {submitting ? 'Verifying with Server...' : `Complete Test Payment · ₹${amountINR}`}
              </span>
            </button>

            <button
              type="button"
              disabled={submitting}
              onClick={() => setShowDeveloperQA((prev) => !prev)}
              className="w-full py-2 text-xs text-stone-500 hover:text-[#14281D] transition-colors flex items-center justify-center gap-1"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>
                {showDeveloperQA
                  ? 'Hide Edge-Case Security Simulator'
                  : 'Test Payment Edge Cases (Failure, Signature Tamper, Webhook)'}
              </span>
            </button>
          </div>

          {showDeveloperQA && (
            <div className="pt-3 border-t border-stone-200 space-y-2">
              <p className="text-[11px] font-semibold text-stone-600">
                Section 15 Edge-Case Verification Suite (Local Order: {localOrderId})
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleTrigger('failed')}
                  className="px-2.5 py-2 text-xs font-medium text-red-800 bg-red-50 hover:bg-red-100 rounded-lg border border-red-200 text-left"
                >
                  2. Simulate Failed Payment
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleTrigger('pending')}
                  className="px-2.5 py-2 text-xs font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 rounded-lg border border-amber-200 text-left"
                >
                  4. Simulate Pending Payment
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleTrigger('tampered_signature')}
                  className="px-2.5 py-2 text-xs font-medium text-stone-800 bg-stone-100 hover:bg-stone-200 rounded-lg border border-stone-300 text-left"
                >
                  5. Invalid HMAC Signature
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleTrigger('wrong_amount')}
                  className="px-2.5 py-2 text-xs font-medium text-stone-800 bg-stone-100 hover:bg-stone-200 rounded-lg border border-stone-300 text-left"
                >
                  6. Incorrect Paid Amount
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleTrigger('webhook_before_callback')}
                  className="px-2.5 py-2 text-xs font-medium text-emerald-900 bg-emerald-50 hover:bg-emerald-100 rounded-lg border border-emerald-200 text-left"
                >
                  10. Webhook Before Callback
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleTrigger('browser_disconnect')}
                  className="px-2.5 py-2 text-xs font-medium text-blue-900 bg-blue-50 hover:bg-blue-100 rounded-lg border border-blue-200 text-left"
                >
                  9. Capture + Disconnect
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3 bg-stone-50 border-t border-stone-200 flex items-center justify-between text-[11px] text-stone-500">
          <span>Secured by Razorpay HMAC-SHA256</span>
          <span>Educational Test Mode Only</span>
        </div>
      </div>
    </div>
  );
};
